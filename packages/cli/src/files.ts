import { createReadStream, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/** One line of JSONTransport or FileTransport */
export type LogLine = {
  level: string
  msg: string
  time: string
  context?: Record<string, unknown>
  error?: { name?: string; message?: string; stack?: string }
}

/** The .ndjson files of a directory, the oldest first: their names are dates. */
export function expandPaths(paths: string[]): string[] {
  return paths.flatMap((path) => {
    if (path === '-' || !statSync(path).isDirectory()) return [path]
    const files = readdirSync(path).filter((file) => file.endsWith('.ndjson'))
    return files.sort().map((file) => join(path, file))
  })
}

/** Undefined for a line of something else, such as a framework that writes to the same output */
export function parseLine(line: string): LogLine | undefined {
  if (!line.startsWith('{')) return undefined
  try {
    const entry = JSON.parse(line)
    return typeof entry.level === 'string' && typeof entry.msg === 'string' ? entry : undefined
  } catch {
    return undefined
  }
}

export async function* readLines(path: string): AsyncGenerator<string> {
  const input = path === '-' ? process.stdin : createReadStream(path)
  // Fails here instead of as an unhandled event when the file cannot be read
  const failed = new Promise<never>((_, reject) => input.once('error', reject))
  failed.catch(() => {})
  const lines = createInterface({ input, crlfDelay: Infinity })[Symbol.asyncIterator]()
  while (true) {
    const { value, done } = await Promise.race([lines.next(), failed])
    if (done) return
    yield value
  }
}
