import { type HTTPTransportOptions, type LogEntry, LogLevelEnum, safeStringify } from 'emit-io-core'

/** The delivery options of HTTPTransport: batches, retries, limits... */
export type DeliveryOptions = Omit<HTTPTransportOptions, 'url' | 'headers' | 'serializer'>

const LEVELS: Record<number, string> = {
  [LogLevelEnum.DEBUG]: 'debug',
  [LogLevelEnum.INFO]: 'info',
  [LogLevelEnum.WARN]: 'warn',
  [LogLevelEnum.ERROR]: 'error',
  [LogLevelEnum.FATAL]: 'fatal',
}

/** The level in the spelling that every service here recognizes */
export const levelName = (entry: LogEntry): string => LEVELS[entry.level]

/** One JSON value per entry. An entry that cannot be serialized does not cost the whole batch. */
export function serializeEach(entries: LogEntry[], toRow: (entry: LogEntry) => unknown): string[] {
  return entries.map((entry) => {
    try {
      return safeStringify(toRow(entry))
    } catch {
      const { name, message, stack } = entry.error ?? {}
      const error = entry.error && ({ name, message, stack } as Error)
      return safeStringify(toRow({ ...entry, context: { unserializable: true }, error }))
    }
  })
}

/**
 * Like `serializeEach`, for a `toRow` of the user, which may also fail for the entry without its
 * context. Those entries are reported and left out. Throws when no entry is left, because then
 * there is nothing to send.
 */
export function serializeRows(
  entries: LogEntry[],
  toRow: (entry: LogEntry) => unknown,
  onError?: HTTPTransportOptions['onError'],
): string[] {
  const rows: string[] = []
  const failures: Array<{ error: Error; entry: LogEntry }> = []
  for (const entry of entries) {
    try {
      rows.push(...serializeEach([entry], toRow))
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause))
      failures.push({ error, entry })
    }
  }
  // HTTPTransport reports the whole batch
  if (rows.length === 0 && failures.length > 0) throw failures[0].error
  for (const { error, entry } of failures) {
    console.error('[emit-io-destinations] dropped an entry, toRow failed:', error)
    onError?.(error, [entry])
  }
  return rows
}

export const trimSlash = (url: string): string => (url.endsWith('/') ? url.slice(0, -1) : url)

/** `btoa` alone throws on characters above U+00FF, and Buffer does not exist on every runtime. */
export function basicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  return `Basic ${btoa(String.fromCharCode(...bytes))}`
}
