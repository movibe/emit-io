import { getErrorDetails } from './error.js'
import { shallowCopy } from './plugins/redact.js'
import type { LogEntry } from './types.js'

/**
 * True when plain JSON.stringify is safe and lossless, which is the common case and much faster
 * than using a replacer. The depth limit also stops at circular references.
 */
function isPlainJson(value: unknown, depth: number): boolean {
  if (typeof value !== 'object' || value === null) return typeof value !== 'bigint'
  if (value instanceof Date) return true
  if (depth === 0 || value instanceof Error) return false
  if (Array.isArray(value)) return value.every((item) => isPlainJson(item, depth - 1))
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return false
  for (const key of Object.keys(value)) {
    if (!isPlainJson((value as Record<string, unknown>)[key], depth - 1)) return false
  }
  return true
}

/**
 * JSON.stringify for log data: Error becomes { name, message, stack, cause } plus
 * the details of createError(), BigInt becomes a
 * string and circular references become "[Circular]". It still throws when the value itself does
 * (a throwing getter or toJSON).
 */
export function safeStringify(value: unknown): string {
  if (isPlainJson(value, 6)) return JSON.stringify(value)

  // Objects currently being serialized. `output` differs from `source` for errors, and is what
  // JSON.stringify passes as `this` for the children.
  const ancestors: Array<{ source: object; output: object }> = []

  return JSON.stringify(value, function (this: Record<string, unknown>, key, converted) {
    // Read the original: an error with its own toJSON (e.g. Axios) would expose request headers.
    const original = this[key]
    const current = original instanceof Error ? original : converted
    if (typeof current === 'bigint') return current.toString()
    if (typeof current !== 'object' || current === null) return current

    while (ancestors.length > 0 && ancestors[ancestors.length - 1].output !== this) ancestors.pop()
    if (ancestors.some((a) => a.source === current)) return '[Circular]'

    const output =
      current instanceof Error
        ? {
            name: current.name,
            message: current.message,
            ...getErrorDetails(current),
            stack: current.stack,
            cause: current.cause,
          }
        : current
    ancestors.push({ source: current, output })
    return output
  })
}

function snapshot(value: unknown, ancestors: object[]): unknown {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value
  if (value instanceof Date) return new Date(value)
  if (ancestors.includes(value)) return '[Circular]'
  ancestors.push(value)
  const copy = snapshotObject(value, ancestors)
  ancestors.pop()
  return copy
}

function snapshotObject(value: object, ancestors: object[]): unknown {
  if (Array.isArray(value)) return value.map((item) => snapshot(item, ancestors))
  if (value instanceof Error) {
    // Its other fields may lead to sockets and whole requests, and are not serialized
    const copy = shallowCopy(value)
    copy.cause = snapshot(value.cause, ancestors)
    return copy
  }
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    const json = (value as { toJSON(): unknown }).toJSON()
    if (json !== value) return snapshot(json, ancestors)
  }
  const keys = Object.keys(value)
  // Such as a Map: a serializer may know what to do with it
  if (keys.length === 0) return value
  const copy = shallowCopy(value)
  for (const key of keys) if (key in copy) copy[key] = snapshot(copy[key], ancestors)
  return copy
}

/**
 * The entry as it is now, for transports that serialize it later: the caller may change its objects
 * in the meantime, after they were masked.
 */
export function snapshotEntry(entry: LogEntry): LogEntry {
  try {
    return {
      ...entry,
      context: snapshot(entry.context, []) as LogEntry['context'],
      error: snapshot(entry.error, []) as LogEntry['error'],
    }
  } catch {
    // A throwing getter or toJSON: the serializers have an answer to that
    return entry
  }
}
