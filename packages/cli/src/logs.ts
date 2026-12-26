import { type FileHandle, open } from 'node:fs/promises'
import { inspect, stripVTControlCharacters, styleText } from 'node:util'
import { expandPaths, type LogLine, parseLine, readLines } from './files.js'

export type LogsOptions = {
  levels: string[]
  since?: number
  where: ReadonlyArray<readonly [key: string, value: string]>
  grep?: string
  last?: number
  follow?: boolean
  format: (line: string, entry: LogLine) => string
}

const UNITS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

/** A time in milliseconds. NaN when it cannot be understood. */
export function parseSince(since: string, now = Date.now()): number {
  const [, amount, unit] = /^(\d+)([smhd])$/.exec(since) ?? []
  return unit ? now - Number(amount) * UNITS[unit] : Date.parse(since)
}

/** `a.b` is the key "a.b" or the key "b" of "a": both are used in contexts. */
function getValue(source: unknown, path: string): unknown {
  if (typeof source !== 'object' || source === null) return undefined
  if (Object.hasOwn(source, path)) return (source as Record<string, unknown>)[path]
  const dot = path.indexOf('.')
  if (dot === -1) return undefined
  return getValue((source as Record<string, unknown>)[path.slice(0, dot)], path.slice(dot + 1))
}

function matches(line: string, entry: LogLine, options: LogsOptions): boolean {
  const { levels, since, where, grep } = options
  return (
    levels.includes(entry.level) &&
    (since === undefined || Date.parse(entry.time) >= since) &&
    where.every(([key, value]) =>
      // `requestId`, and also the fields of the line itself: `msg`, `level`, `error.name`
      [entry.context, entry].some((source) => {
        const found = getValue(source, key)
        return found !== undefined && String(found) === value
      }),
    ) &&
    (grep === undefined || line.includes(grep))
  )
}

const COLORS = { DEBUG: 'gray', INFO: 'cyan', WARN: 'yellow', ERROR: 'red', FATAL: 'red' } as const

/** Log data may hold text from users: escape sequences in it must not reach the terminal. */
const clean = (text: string) => stripVTControlCharacters(text).replace(/[\r\n]+/g, ' ')

export function formatLine({ level, msg, time, context = {}, error }: LogLine): string {
  const color = COLORS[level as keyof typeof COLORS] ?? 'white'
  const fields = Object.entries(context).map(([key, value]) => {
    const text =
      typeof value === 'string' ? value : inspect(value, { breakLength: Infinity, depth: 4 })
    return `${styleText('gray', `${clean(key)}=`)}${clean(text)}`
  })
  const parts = [
    styleText('gray', clean(String(time).replace('T', ' ').replace('Z', ''))),
    styleText(color, clean(level).padEnd(5)),
    clean(msg),
    ...fields,
  ]
  const stack = error?.stack ?? (error && `${error.name}: ${error.message}`)
  const trace = stack && `\n${stack.split('\n').map(clean).join('\n')}`
  return parts.join(' ') + (trace ? styleText('gray', trace) : '')
}

const POLL_MS = 300
const CHUNK_BYTES = 1 << 20

/** FileTransport deletes old files, and may do it between two reads. */
async function openIfExists(path: string): Promise<FileHandle | undefined> {
  try {
    return await open(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** Prints the newest file and what is added to it, then the file of the next day. Never returns. */
async function follow(paths: string[], print: (line: string) => void, onCaughtUp: () => void) {
  const chunk = Buffer.alloc(CHUNK_BYTES)
  let current = expandPaths(paths).at(-1)
  let offset = 0
  let rest = Buffer.alloc(0)
  while (true) {
    // Before reading, so that the last lines of a file are read before moving on
    const newest = expandPaths(paths).at(-1)
    let bytesRead = 0
    if (current !== undefined) {
      const file = await openIfExists(current)
      if (file) {
        if ((await file.stat()).size < offset) offset = 0 // Truncated
        bytesRead = (await file.read(chunk, 0, CHUNK_BYTES, offset)).bytesRead
        await file.close()
        offset += bytesRead
      }
      // Whole lines only, and as bytes: a read may end inside a character
      const data = Buffer.concat([rest, chunk.subarray(0, bytesRead)])
      const end = data.lastIndexOf('\n') + 1
      rest = data.subarray(end)
      for (const line of data.subarray(0, end).toString().split('\n')) print(line)
    }
    if (bytesRead === CHUNK_BYTES) continue
    onCaughtUp()
    if (newest === current) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    } else {
      current = newest
      offset = 0
      rest = Buffer.alloc(0)
    }
  }
}

export async function printLogs(paths: string[], options: LogsOptions): Promise<void> {
  const files = expandPaths(paths)
  const isFollowing = options.follow && !files.includes('-')
  let last: string[] | undefined = options.last === undefined ? undefined : []
  const print = (line: string) => {
    const entry = parseLine(line)
    if (!entry || !matches(line, entry, options)) return
    const text = options.format(line, entry)
    if (!last) {
      console.log(text)
      return
    }
    last.push(text)
    if (last.length > options.last!) last.shift()
  }
  const printLast = () => {
    for (const text of last ?? []) console.log(text)
    last = undefined
  }
  for (const file of isFollowing ? files.slice(0, -1) : files) {
    for await (const line of readLines(file)) print(line)
  }
  if (isFollowing) await follow(paths, print, printLast)
  printLast()
}
