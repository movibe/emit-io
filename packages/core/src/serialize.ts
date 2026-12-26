import { getErrorDetails } from './error.js'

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
