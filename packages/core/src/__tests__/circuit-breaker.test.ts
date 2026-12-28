import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { circuitBreaker } from '../circuit-breaker.js'
import type { AnalyticsProvider } from '../types.js'

function makeProvider(overrides?: Partial<AnalyticsProvider>): AnalyticsProvider {
  return {
    name: 'test-provider',
    enabled: true,
    init: vi.fn(),
    event: vi.fn(),
    identify: vi.fn(),
    screen: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    reset: vi.fn(),
    ...overrides,
  }
}

describe('circuitBreaker', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  test('preserves name and enabled from original provider', () => {
    const provider = makeProvider({ name: 'my-provider', enabled: false })
    const wrapped = circuitBreaker(provider)
    expect(wrapped.name).toBe('my-provider')
    expect(wrapped.enabled).toBe(false)
  })

  test('5 consecutive errors open the circuit and call onStateChange', () => {
    const provider = makeProvider({
      event: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
    })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, { failureThreshold: 5, onStateChange })

    for (let i = 0; i < 4; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }
    expect(onStateChange).not.toHaveBeenCalled()

    expect(() => wrapped.event?.('app_open')).toThrow('fail')
    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'test-provider')
  })

  test('OPEN state blocks subsequent calls', () => {
    const provider = makeProvider({
      event: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
    })
    const wrapped = circuitBreaker(provider, { failureThreshold: 3 })

    for (let i = 0; i < 3; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }

    // now OPEN — calls should be blocked (no throw, returns undefined)
    const result = wrapped.event?.('app_open')
    expect(result).toBeUndefined()
    // provider.event should still have been called only 3 times
    expect(provider.event).toHaveBeenCalledTimes(3)
  })

  test('after cooldownMs transitions to HALF_OPEN', () => {
    const eventFn = vi.fn().mockImplementation(() => {
      throw new Error('fail')
    })
    const provider = makeProvider({ event: eventFn })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, {
      failureThreshold: 3,
      cooldownMs: 5000,
      onStateChange,
    })

    for (let i = 0; i < 3; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }
    expect(onStateChange).toHaveBeenLastCalledWith('OPEN', 'test-provider')
    onStateChange.mockClear()

    vi.advanceTimersByTime(5000)

    // Switch to success so the HALF_OPEN probe call passes
    eventFn.mockImplementation(() => undefined)

    // This call should trigger the HALF_OPEN -> CLOSED transition
    wrapped.event?.('app_open')
    expect(onStateChange).toHaveBeenCalledWith('HALF_OPEN', 'test-provider')
    expect(onStateChange).toHaveBeenCalledWith('CLOSED', 'test-provider')
  })

  test('HALF_OPEN: success transitions back to CLOSED', () => {
    const eventFn = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('fail')
      }) // 1
      .mockImplementationOnce(() => {
        throw new Error('fail')
      }) // 2
      .mockImplementationOnce(() => {
        throw new Error('fail')
      }) // 3 -> OPEN
      .mockImplementation(() => undefined) // subsequent calls succeed

    const provider = makeProvider({ event: eventFn })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, {
      failureThreshold: 3,
      cooldownMs: 5000,
      onStateChange,
    })

    for (let i = 0; i < 3; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }
    onStateChange.mockClear()

    vi.advanceTimersByTime(5000)

    // This call goes through in HALF_OPEN (provider is called), succeeds -> CLOSED
    wrapped.event?.('app_open')
    expect(onStateChange).toHaveBeenCalledWith('HALF_OPEN', 'test-provider')
    expect(onStateChange).toHaveBeenCalledWith('CLOSED', 'test-provider')
  })

  test('HALF_OPEN: failure transitions back to OPEN and resets cooldown', () => {
    const eventFn = vi.fn().mockImplementation(() => {
      throw new Error('fail')
    })
    const provider = makeProvider({ event: eventFn })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, {
      failureThreshold: 3,
      cooldownMs: 5000,
      onStateChange,
    })

    for (let i = 0; i < 3; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }
    onStateChange.mockClear()

    vi.advanceTimersByTime(5000)

    // First call in HALF_OPEN fails -> back to OPEN
    expect(() => wrapped.event?.('app_open')).toThrow('fail')
    expect(onStateChange).toHaveBeenCalledWith('HALF_OPEN', 'test-provider')
    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'test-provider')

    // Verify still blocked (still OPEN, cooldown reset)
    eventFn.mockImplementation(() => undefined)
    const result = wrapped.event?.('app_open')
    expect(result).toBeUndefined()
  })

  test('4 errors + 1 success resets counter (5th error does NOT open circuit)', () => {
    let callCount = 0
    const eventFn = vi.fn().mockImplementation(() => {
      callCount++
      if (callCount !== 4) throw new Error('fail') // calls 1,2,3 fail; call 4 succeeds; call 5 fails
      // call 4 succeeds — return normally
    })

    const provider = makeProvider({ event: eventFn })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, { failureThreshold: 5, onStateChange })

    // calls 1, 2, 3 fail
    for (let i = 0; i < 3; i++) {
      expect(() => wrapped.event?.('app_open')).toThrow('fail')
    }

    // call 4 succeeds — resets counter
    wrapped.event?.('app_open')
    expect(onStateChange).not.toHaveBeenCalled()

    // call 5 fails — but counter was reset, so it's only failure #1 now, no OPEN
    expect(() => wrapped.event?.('app_open')).toThrow('fail')
    expect(onStateChange).not.toHaveBeenCalled()
  })

  test('onStateChange receives correct state and provider name', () => {
    const provider = makeProvider({
      name: 'analytics-provider',
      event: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
    })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, {
      failureThreshold: 2,
      cooldownMs: 1000,
      onStateChange,
    })

    expect(() => wrapped.event?.('app_open')).toThrow()
    expect(() => wrapped.event?.('app_open')).toThrow()

    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'analytics-provider')
  })

  test('custom threshold is respected', () => {
    const provider = makeProvider({
      event: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
    })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, { failureThreshold: 2, onStateChange })

    expect(() => wrapped.event?.('app_open')).toThrow('fail')
    expect(onStateChange).not.toHaveBeenCalled()

    expect(() => wrapped.event?.('app_open')).toThrow('fail')
    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'test-provider')
  })

  test('all provider methods are wrapped (init, identify, screen, error, flush, reset)', () => {
    const provider = makeProvider({
      init: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
      identify: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
      screen: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
      error: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
      flush: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
      reset: vi.fn().mockImplementation(() => {
        throw new Error('fail')
      }),
    })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, { failureThreshold: 6, onStateChange })

    expect(() => wrapped.init?.()).toThrow()
    expect(() => wrapped.identify?.({ id: '1' })).toThrow()
    expect(() => wrapped.screen?.('home')).toThrow()
    expect(() => wrapped.error?.('feat', 'name', false, new Error('x'))).toThrow()
    expect(() => wrapped.flush?.()).toThrow()
    expect(() => wrapped.reset?.()).toThrow()

    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'test-provider')
  })

  test('rejected promises count as failures and still reach the caller', async () => {
    const provider = makeProvider({ flush: vi.fn(() => Promise.reject(new Error('fail'))) })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(provider, { failureThreshold: 2, onStateChange })

    await expect(wrapped.flush?.()).rejects.toThrow('fail')
    expect(onStateChange).not.toHaveBeenCalled()
    await expect(wrapped.flush?.()).rejects.toThrow('fail')
    expect(onStateChange).toHaveBeenCalledWith('OPEN', 'test-provider')
  })

  /** Opens the circuit, waits for the cooldown and leaves one async trial pending. */
  async function halfOpen(cooldownMs: number) {
    const settle: Array<{ resolve: () => void; reject: (e: Error) => void }> = []
    const event = vi.fn(
      () => new Promise<void>((resolve, reject) => settle.push({ resolve, reject })),
    )
    const states: string[] = []
    const wrapped = circuitBreaker(makeProvider({ event }), {
      failureThreshold: 1,
      cooldownMs,
      onStateChange: (s) => states.push(s),
    })
    const fail = async (i: number) => {
      settle[i].reject(new Error('fail'))
      await Promise.resolve()
    }
    const call = () => (wrapped.event?.('e') as Promise<void> | undefined)?.catch(() => {})
    call()
    await fail(0)
    vi.advanceTimersByTime(cooldownMs)
    call()
    return { call, event, fail, settle, states }
  }

  test('HALF_OPEN lets only one trial through until it settles', async () => {
    const { call, event, settle, states } = await halfOpen(1000)
    vi.advanceTimersByTime(5000)
    expect(call()).toBeUndefined()
    expect(event).toHaveBeenCalledTimes(2)
    expect(states).toEqual(['OPEN', 'HALF_OPEN'])

    settle[1].resolve()
    await Promise.resolve()
    expect(states).toEqual(['OPEN', 'HALF_OPEN', 'CLOSED'])
    call()
    expect(event).toHaveBeenCalledTimes(3)
  })

  test('a rejected trial opens the circuit again', async () => {
    const { call, fail, states } = await halfOpen(1000)
    await fail(1)
    expect(states).toEqual(['OPEN', 'HALF_OPEN', 'OPEN'])
    expect(call()).toBeUndefined()
  })

  test('a trial that never settles does not block forever', async () => {
    const { call, event } = await halfOpen(1000)
    vi.advanceTimersByTime(30_000)
    call()
    expect(event).toHaveBeenCalledTimes(3)
  })

  test('a call from before the circuit opened cannot close it', async () => {
    const resolvers: Array<() => void> = []
    const event = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((r) => resolvers.push(r)))
      .mockImplementation(() => {
        throw new Error('fail')
      })
    const onStateChange = vi.fn()
    const wrapped = circuitBreaker(makeProvider({ event }), { failureThreshold: 1, onStateChange })
    wrapped.event?.('slow')
    expect(() => wrapped.event?.('e')).toThrow('fail')
    resolvers[0]()
    await Promise.resolve()
    expect(onStateChange.mock.calls.map((c) => c[0])).toEqual(['OPEN'])
  })

  test('a throwing onStateChange is reported, not thrown', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapped = circuitBreaker(
      makeProvider({ flush: vi.fn(() => Promise.reject(new Error('fail'))) }),
      {
        failureThreshold: 1,
        onStateChange: () => {
          throw new Error('callback')
        },
      },
    )
    await expect(wrapped.flush?.()).rejects.toThrow('fail')
    expect(consoleError).toHaveBeenCalledTimes(1)
    consoleError.mockRestore()
  })
})
