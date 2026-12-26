import type { Plugin } from '../types.js'

export type RedactOptions = {
  /** Dot-separated paths; `*` matches every key or array item, e.g. `users.*.password` */
  paths: string[]
  censor?: string
  remove?: boolean
  /**
   * Also redact analytics payloads: event properties, screen params, captureError extra and
   * logFeature properties (default true). Paths are relative to the payload.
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
 * Traits passed to setUser are NOT redacted: they are identity data sent on purpose. Leave out whatever a provider must not receive.
 * The text of messages and error stacks is not redacted either.
 */
export function redact(opts: RedactOptions): Plugin {
  const censor = opts.censor ?? '[REDACTED]'
  const remove = opts.remove ?? false
  const paths = opts.paths.map((p) => p.split('.'))

  const plugin: Plugin = (entry) => {
    const redactValue = (value: any) => applyPaths(value, paths, 0, censor, remove)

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
  // `err` is what callers name it, `error` what it is called in the output
  const errPaths = paths.map((path) => (path[0] === 'error' ? ['err', ...path.slice(1)] : path))
  const { err } = applyPaths({ err: error }, errPaths, 0, censor, remove)
  if (err instanceof Error) return err
  // The path is the error itself. Providers still need one.
  const replacement = new Error(censor)
  replacement.stack = undefined
  return replacement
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
 * Applies the rest of every path (from `depth` on) in one pass, so that array indexes always mean
 * the original positions. Copy-on-write: returns `value` itself when no path matches, and only the
 * affected branches are copied.
 */
function applyPaths(
  value: any,
  paths: string[][],
  depth: number,
  censor: string,
  remove: boolean,
): any {
  if (value == null || typeof value !== 'object') return value
  let obj = value
  if (typeof value.toJSON === 'function' && !(value instanceof Error || value instanceof Date)) {
    // Work on what will be serialized, and pass that on: the object itself has the fields it hides
    try {
      obj = value.toJSON()
    } catch {
      return censor
    }
    if (obj == null || typeof obj !== 'object') return obj
  }

  /** The paths that go on below each key, none when the key itself is redacted */
  const matches = new Map<string, string[][]>()
  for (const path of paths) {
    const segment = path[depth]
    const isLast = depth === path.length - 1
    const keys = segment === '*' ? Object.keys(obj) : hasKey(obj, segment) ? [segment] : []
    for (const key of keys) {
      const below = matches.get(key)
      if (isLast) matches.set(key, [])
      else if (!below) matches.set(key, [path])
      else if (below.length > 0) below.push(path)
    }
  }
  if (matches.size === 0) return obj

  const copy = shallowCopy(obj)
  for (const [key, below] of matches) {
    if (below.length > 0) copy[key] = applyPaths(copy[key], below, depth + 1, censor, remove)
    else if (!remove) copy[key] = censor
    else if (!Array.isArray(copy)) delete copy[key]
  }
  if (!remove || !Array.isArray(copy)) return copy
  return copy.filter((_, index) => matches.get(String(index))?.length !== 0)
}
