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

export const trimSlash = (url: string): string => (url.endsWith('/') ? url.slice(0, -1) : url)

/** `btoa` alone throws on characters above U+00FF, and Buffer does not exist on every runtime. */
export function basicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  return `Basic ${btoa(String.fromCharCode(...bytes))}`
}
