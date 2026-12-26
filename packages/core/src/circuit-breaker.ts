import { guard } from './guard.js'
import type { AnalyticsProvider } from './types.js'

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN'

export type CircuitBreakerOptions = {
  failureThreshold?: number
  cooldownMs?: number
  onStateChange?: (state: CircuitState, providerName: string) => void
}

/** A trial call that has not settled after this long is given up, so it cannot block forever. */
const MIN_TRIAL_TIMEOUT_MS = 30_000

/**
 * Wraps a provider so that, after `failureThreshold` consecutive failures (throws or rejected
 * promises), its calls are skipped for `cooldownMs`. Then a single trial call decides whether the
 * circuit closes again.
 */
export function circuitBreaker<P extends AnalyticsProvider<any, any>>(
  provider: P,
  opts?: CircuitBreakerOptions,
): P {
  const threshold = opts?.failureThreshold ?? 5
  const cooldown = opts?.cooldownMs ?? 30000
  const trialTimeout = Math.max(cooldown, MIN_TRIAL_TIMEOUT_MS)
  const onChange = opts?.onStateChange

  let state: CircuitState = 'CLOSED'
  let failures = 0
  /** When the circuit opened or, in HALF_OPEN, when the trial call started */
  let since = 0
  /** Bumped on every transition, to ignore async calls that settle after the state moved on */
  let epoch = 0

  function transition(next: CircuitState): void {
    if (state === next) return
    state = next
    epoch += 1
    guard('[circuitBreaker] onStateChange error:', () => onChange?.(next, provider.name))
  }

  function admit(): boolean {
    if (state === 'CLOSED') return true
    if (Date.now() - since < (state === 'OPEN' ? cooldown : trialTimeout)) return false
    since = Date.now()
    transition('HALF_OPEN')
    return true
  }

  function onSuccess(startedIn: number): void {
    if (startedIn !== epoch) return
    failures = 0
    transition('CLOSED')
  }

  function onFailure(startedIn: number): void {
    if (startedIn !== epoch) return
    failures += 1
    if (state === 'HALF_OPEN' || failures >= threshold) {
      since = Date.now()
      transition('OPEN')
    }
  }

  function wrap(fn: (...args: any[]) => any): (...args: any[]) => any {
    return (...args) => {
      if (!admit()) return undefined
      const startedIn = epoch
      let result: any
      try {
        result = fn.apply(provider, args)
      } catch (err) {
        onFailure(startedIn)
        throw err
      }
      if (typeof result?.then === 'function') {
        result.then(
          () => onSuccess(startedIn),
          () => onFailure(startedIn),
        )
      } else {
        onSuccess(startedIn)
      }
      return result
    }
  }

  return new Proxy(provider, {
    get(target, prop) {
      const val = (target as any)[prop]
      if (typeof val !== 'function') return val
      // Not a delivery: resources are released whatever the state is
      if (prop === 'close') return val.bind(target)
      return wrap(val.bind(target))
    },
  })
}
