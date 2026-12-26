import { shallowCopy, toSerialized } from '../copy.js'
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
    const { context, error } = entry
    if (!context && !error) return entry
    return {
      ...entry,
      context: context && applyPaths(context, 'context', paths, 0, censor, remove),
      error: error && redactError(error, paths, censor, remove),
    }
  }
  plugin.events = opts.events ?? true
  return plugin
}

function redactError(error: Error, paths: string[][], censor: string, remove: boolean): Error {
  // `err` is what callers name it, `error` what it is called in the output
  const errPaths = paths.map((path) => (path[0] === 'error' ? ['err', ...path.slice(1)] : path))
  const chain = [error]
  let { cause } = error
  while (cause instanceof Error && !chain.includes(cause)) {
    chain.push(cause)
    cause = cause.cause
  }
  if (typeof cause === 'object' && cause !== null && !(cause instanceof Error)) {
    // In the same pass as the others, so that array indexes mean the original positions
    const toCause = ['err', ...chain.map(() => 'cause')]
    errPaths.push(...paths.map((path) => [...toCause, ...path]))
  }
  const { err } = applyPaths({ err: error }, '', errPaths, 0, censor, remove)
  if (err instanceof Error) return err
  // The path is the error itself. Providers still need one.
  const replacement = new Error(censor)
  replacement.stack = undefined
  return replacement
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
  key: string,
  paths: string[][],
  depth: number,
  censor: string,
  remove: boolean,
): any {
  if (value == null || typeof value !== 'object') return value
  let obj: any
  try {
    // Pass on what will be serialized: the object itself has the fields that its toJSON() hides
    obj = toSerialized(value, key)
  } catch {
    return censor
  }
  if (obj == null || typeof obj !== 'object') return obj

  /** The paths that go on below each key, none when the key itself is redacted */
  const matches = new Map<string, string[][]>()
  for (const path of paths) {
    const segment = path[depth]
    const isLast = depth === path.length - 1
    const keys = segment === '*' ? Object.keys(obj) : hasKey(obj, segment) ? [segment] : []
    for (const name of keys) {
      const below = matches.get(name)
      if (isLast) matches.set(name, [])
      else if (!below) matches.set(name, [path])
      else if (below.length > 0) below.push(path)
    }
  }
  let copy: any
  for (const [name, below] of matches) {
    const isLast = below.length === 0
    const redacted = isLast ? censor : applyPaths(obj[name], name, below, depth + 1, censor, remove)
    if (!isLast && redacted === obj[name]) continue
    copy ??= shallowCopy(obj)
    if (!isLast || !remove) copy[name] = redacted
    else if (!Array.isArray(copy)) delete copy[name]
  }
  if (!copy) return obj
  if (!remove || !Array.isArray(copy)) return copy
  return copy.filter((_, index) => matches.get(String(index))?.length !== 0)
}
