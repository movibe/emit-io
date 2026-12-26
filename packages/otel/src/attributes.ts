import type { Attributes } from '@opentelemetry/api'
import type { LogAttributes } from '@opentelemetry/api-logs'
import type { EmitError } from 'emit-io-core'

/**
 * Copies a value keeping only what every OTel exporter can encode: Error becomes
 * { name, message, stack, cause }, BigInt a string and circular references "[Circular]".
 */
function normalize(value: unknown, key: string, ancestors: object[]): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return value
  if (ancestors.includes(value)) return '[Circular]'

  const path = [...ancestors, value]
  if (Array.isArray(value)) {
    return value.map((item, index) => normalize(item, String(index), path) ?? null)
  }

  let source = value as Record<string, unknown>
  if (value instanceof Error) {
    // Before toJSON: an error with its own (e.g. Axios) would expose request headers.
    const { name, message, stack, cause } = value as Error & { cause?: unknown }
    source = { name, message, stack, cause }
  } else if (typeof source.toJSON === 'function') {
    return normalize(source.toJSON(key), key, path)
  }

  const result: Record<string, unknown> = {}
  for (const name of Object.keys(source)) {
    const item = normalize(source[name], name, path)
    if (item !== undefined) result[name] = item
  }
  return result
}

function toAttributes(
  source: Record<string, unknown> | undefined,
  isSupported: (value: object) => boolean,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(source ?? {})) {
    let value: unknown
    try {
      value = normalize(raw, key, [])
    } catch {
      // A throwing getter or toJSON must not cost the rest of the record
      value = '[Unserializable]'
    }
    if (value == null) continue
    result[key] = typeof value === 'object' && !isSupported(value) ? JSON.stringify(value) : value
  }
  return result
}

/** Span attributes: objects and arrays become JSON strings. */
export function toSpanAttributes(source?: Record<string, unknown>): Attributes {
  return toAttributes(source, () => false) as Attributes
}

/**
 * Log attributes: nested objects are kept. Empty objects and arrays that are not of a single
 * primitive type become JSON strings, because the 0.x logs SDKs drop them.
 */
export function toLogAttributes(source?: Record<string, unknown>): LogAttributes {
  return toAttributes(source, (value) => {
    if (!Array.isArray(value)) return Object.keys(value).length > 0
    const type = typeof value[0]
    return type !== 'object' && value.every((item) => typeof item === type)
  }) as LogAttributes
}

/**
 * Attributes of an exception, as named by the OTel semantic conventions, plus the details of
 * `createError()`.
 */
export function exceptionAttributes(err: Error): Record<string, unknown> {
  const details = err as Partial<EmitError>
  return {
    'error.code': details.code,
    'error.why': details.why,
    'error.fix': details.fix,
    'error.link': details.link,
    'exception.type': err.name,
    'exception.message': err.message,
    'exception.stacktrace': err.stack,
  }
}
