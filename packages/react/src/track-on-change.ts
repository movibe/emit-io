import { useEffect, useRef } from 'react'

/**
 * Compares two payloads by content. Functions always match, because an inline callback is a new
 * function on every render. Values that cannot be compared count as different.
 */
export function sameContent(a: unknown, b: unknown): boolean {
  try {
    return compare(a, b, new Map())
  } catch {
    // A throwing getter, toJSON or Proxy trap must not break the render
    return false
  }
}

function compare(a: unknown, b: unknown, visited: Map<object, object>): boolean {
  if (Object.is(a, b)) return true
  if (typeof a === 'function' && typeof b === 'function') return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false

  const prototype = Object.getPrototypeOf(a)
  if (prototype !== Object.getPrototypeOf(b)) return false

  if (visited.get(a) === b) return true
  visited.set(a, b)

  if (a instanceof Error) return a.message === (b as Error).message && a.name === (b as Error).name
  if (a instanceof Map || a instanceof Set) {
    return compare([...a], [...(b as Map<unknown, unknown> | Set<unknown>)], visited)
  }

  // Date, URL and most value classes keep their state private and expose it through toJSON
  const { toJSON } = a as { toJSON?: unknown }
  if (typeof toJSON === 'function') {
    return compare(toJSON.call(a), (b as { toJSON(): unknown }).toJSON(), visited)
  }

  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  // No visible state to compare, as in a Promise or a class with private fields
  const isPlain = prototype === null || prototype === Object.prototype || Array.isArray(a)
  if (keys.length === 0 && !isPlain) return false

  return keys.every(
    (key) =>
      key in b &&
      compare((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], visited),
  )
}

/**
 * Runs `track` after mount, then only when `deps` change by identity or `payload` by content, so an
 * inline object literal does not send again on every render. `track` always comes from the render
 * that triggered it.
 */
export function useTrackOnChange(track: () => void, deps: readonly unknown[], payload: unknown) {
  const previous = useRef<{ deps: readonly unknown[]; payload: unknown } | null>(null)

  // No dependency array: the comparison below replaces it
  useEffect(() => {
    const last = previous.current
    previous.current = { deps, payload }
    const unchanged =
      last !== null &&
      deps.every((dep, i) => Object.is(dep, last.deps[i])) &&
      sameContent(payload, last.payload)
    if (!unchanged) track()
  })
}
