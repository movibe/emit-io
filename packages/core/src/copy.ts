import { ERROR_DETAILS } from './error.js'

/**
 * What JSON.stringify writes for `value` below `key`: a toJSON() may hide fields on purpose, and
 * may answer by key. Dates and errors are returned as they are: serializers treat them on their own.
 */
export function toSerialized(value: object, key: string): unknown {
  if (value instanceof Date || value instanceof Error) return value
  const { toJSON } = value as { toJSON?: unknown }
  return typeof toJSON === 'function' ? toJSON.call(value, key) : value
}

export function shallowCopy(obj: any): any {
  if (Array.isArray(obj)) return obj.slice()
  if (!(obj instanceof Error)) {
    const copy = { ...obj }
    // Its own toJSON would bring the original values back
    if (typeof copy.toJSON === 'function') delete copy.toJSON
    return copy
  }
  // Spreading an error would lose its type and its non-enumerable message and stack
  const copy = Object.create(Object.getPrototypeOf(obj))
  const enumerable = Object.keys(obj)
  // An inherited getter may only work on the original, such as `code` of a DOMException
  const details = ERROR_DETAILS.filter((key) => key in obj)
  for (const key of new Set(['name', 'message', 'stack', 'cause', ...details, ...enumerable])) {
    Object.defineProperty(copy, key, {
      value: (obj as any)[key],
      enumerable: enumerable.includes(key),
      writable: true,
      configurable: true,
    })
  }
  return copy
}
