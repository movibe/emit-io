import type { Plugin } from '../types.js'

export type RedactOptions = {
  /** Dot-separated paths; `*` matches every key or array item, e.g. `users.*.password` */
  paths: string[]
  censor?: string
  remove?: boolean
  /**
   * Also redact analytics payloads: event properties, screen params, captureError extra and
   * log/logFeature/network/checkout properties (default true). Paths are relative to the payload.
   */
  events?: boolean
}

/**
 * Censors (or removes) the given paths of the entry context and of analytics payloads.
 * Caller objects are never mutated.
 *
 * The error of an entry is reached through `err` or `error`, e.g. `err.config.headers` or
 * `err.cause.token`. When something other than an Error is its cause, the paths also apply to that
 * value directly, as if it were the context.
 *
 * Traits passed to setUser/identify, setUserId, setUserProperty and setUserProperties are NOT
 * redacted: they are identity data sent on purpose. Leave out whatever a provider must not receive.
 * The text of messages and error stacks is not redacted either.
 */
export function redact(opts: RedactOptions): Plugin {
  const censor = opts.censor ?? '[REDACTED]'
  const remove = opts.remove ?? false
  const paths = opts.paths.map((p) => p.split('.'))

  const plugin: Plugin = (entry) => {
    // Copy-on-write: only the objects on a redact path are cloned, making this
    // O(depth * path_count) instead of O(total_keys).
    const redactValue = (value: any) =>
      paths.reduce((v, segments) => applyPathCow(v, segments, 0, censor, remove), value)

    const { context, error } = entry
    if (!context && !error) return entry
    return {
      ...entry,
      context: context && redactValue(context),
      error: error && redactCause(redactError(error, paths, censor, remove), redactValue),
    }
  }
  plugin.events = opts.events ?? true
  return plugin
}

function redactError(error: Error, paths: string[][], censor: string, remove: boolean): Error {
  let current = error
  for (const segments of paths) {
    // `err` is what callers name it, `error` what it is called in the output
    const key = segments[0] === 'error' ? 'error' : 'err'
    const result = applyPathCow({ [key]: current }, segments, 0, censor, remove)[key]
    if (!(result instanceof Error)) {
      // The path is the error itself. Providers still need one.
      const replacement = new Error(censor)
      replacement.stack = undefined
      return replacement
    }
    current = result
  }
  return current
}

/** Applies `redactValue` to the value at the end of the cause chain, unless that is an Error. */
function redactCause(error: Error, redactValue: (value: unknown) => unknown): Error {
  const chain = [error]
  let { cause } = error
  while (cause instanceof Error) {
    if (chain.includes(cause)) return error
    chain.push(cause)
    cause = cause.cause
  }
  const redacted = redactValue(cause)
  if (redacted === cause) return error
  return chain.reduceRight<unknown>((inner, link) => {
    const copy = shallowCopy(link)
    copy.cause = inner
    return copy
  }, redacted) as Error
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
  for (const key of new Set(['name', 'message', 'stack', 'cause', ...enumerable])) {
    Object.defineProperty(copy, key, {
      value: (obj as any)[key],
      enumerable: enumerable.includes(key),
      writable: true,
      configurable: true,
    })
  }
  return copy
}

function hasKey(obj: object, key: string): boolean {
  // For an array only its items count, not `length` or methods
  return Array.isArray(obj) ? Object.prototype.propertyIsEnumerable.call(obj, key) : key in obj
}

/**
 * Applies copy-on-write along `segments` starting at index `i`. Returns a new object with only
 * the affected branch copied; sibling subtrees are shared with the original.
 */
function applyPathCow(
  value: any,
  segments: string[],
  i: number,
  censor: string,
  remove: boolean,
): any {
  if (value == null || typeof value !== 'object') return value
  let obj = value
  if (typeof value.toJSON === 'function' && !(value instanceof Error)) {
    // Work on what will be serialized: a copy without toJSON would expose the fields it hides
    try {
      obj = value.toJSON()
    } catch {
      return censor
    }
    if (obj == null || typeof obj !== 'object') return value
  }
  const seg = segments[i]
  const keys = seg === '*' ? Object.keys(obj) : hasKey(obj, seg) ? [seg] : []
  if (keys.length === 0) return value

  const copy = shallowCopy(obj)
  const isLast = i === segments.length - 1
  // Backwards, so that removing an array item does not shift the ones still to visit
  for (const key of keys.reverse()) {
    if (!isLast) copy[key] = applyPathCow(copy[key], segments, i + 1, censor, remove)
    else if (!remove) copy[key] = censor
    else if (Array.isArray(copy)) copy.splice(Number(key), 1)
    else delete copy[key]
  }
  return copy
}
