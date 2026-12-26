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

/** The newest file, unless it is missing: it may be deleted, or renamed before a new one is made. */
async function openNewest(paths: string[]): Promise<FileHandle | undefined> {
  try {
    const newest = expandPaths(paths).at(-1)
    return newest === undefined ? undefined : await open(newest)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function isSameFile(a: FileHandle, b: FileHandle): Promise<boolean> {
  const [first, second] = await Promise.all([a.stat({ bigint: true }), b.stat({ bigint: true })])
  return first.ino === second.ino && first.dev === second.dev
}

/** Prints the lines of a file that were not read yet, each time it is called. */
function createTail(file: FileHandle, print: (line: string) => void) {
  const chunk = Buffer.alloc(CHUNK_BYTES)
  let offset = 0
  let rest = Buffer.alloc(0)
  return async () => {
    if ((await file.stat()).size < offset) {
      // Truncated
      offset = 0
      rest = Buffer.alloc(0)
    }
    let bytesRead: number
    do {
      bytesRead = (await file.read(chunk, 0, CHUNK_BYTES, offset)).bytesRead
      offset += bytesRead
      // Whole lines only, and as bytes: a read may end inside a character
      const data = Buffer.concat([rest, chunk.subarray(0, bytesRead)])
      const end = data.lastIndexOf('\n') + 1
      rest = data.subarray(end)
      for (const line of data.subarray(0, end).toString().split('\n')) print(line)
    } while (bytesRead === CHUNK_BYTES)
  }
}

/**
 * Prints the newest file and what is added to it, then the file of the next day or the one that
 * takes its place. Never returns.
 */
async function follow(paths: string[], print: (line: string) => void, onCaughtUp: () => void) {
  let current: FileHandle | undefined
  let readNewLines = async () => {}
  while (true) {
    // Before reading, so that the last lines of a file are read before moving on. It stays open:
    // it can be read after it was renamed, and no other file gets its number.
    const newest = await openNewest(paths)
    await readNewLines()
    if (newest && !(current && (await isSameFile(current, newest)))) {
      await current?.close()
      current = newest
      readNewLines = createTail(newest, print)
      continue
    }
    await newest?.close()
    onCaughtUp()
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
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
