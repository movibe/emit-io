import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EmitIoStrategy, redact } from '../index.js'
import { createMockProvider, createMockTransport } from '../test-utils.js'
import type { AnalyticsProvider, Plugin, Transport } from '../types.js'
import { LogLevel } from '../types.js'

const unhandled = vi.fn()
let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  unhandled.mockClear()
  process.on('unhandledRejection', unhandled)
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  // Node reports unhandled rejections after the microtask queue drains
  await new Promise((r) => setTimeout(r, 0))
  process.off('unhandledRejection', unhandled)
  consoleError.mockRestore()
  expect(unhandled).not.toHaveBeenCalled()
})

function badTransport(overrides: Partial<Transport>): Transport {
  return { name: 'bad', minLevel: LogLevel.DEBUG, log: () => {}, ...overrides }
}

const throws = () => {
  throw new Error('sync')
}
const rejects = () => Promise.reject(new Error('async'))

describe.each([
  ['throws', throws],
  ['rejects', rejects],
])('a transport that %s', (_kind, fail) => {
  test('in log does not reach the caller or stop other transports', async () => {
    const good = createMockTransport()
    const emit = new EmitIoStrategy({ transports: [badTransport({ log: fail }), good] })

    expect(() => emit.info('hello')).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))

    expect(good.entries).toHaveLength(1)
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(consoleError.mock.calls[0][0]).toContain('bad.log')
  })

  test('in flush or close does not stop the others, and close never rejects', async () => {
    const badClose = vi.fn(fail)
    const good = { ...createMockTransport(), flush: vi.fn(), close: vi.fn() }
    const emit = new EmitIoStrategy({
      transports: [badTransport({ flush: fail, close: badClose }), good],
    })

    await expect(emit.flush()).resolves.toBeUndefined()
    expect(good.flush).toHaveBeenCalledTimes(1)
    await expect(emit.close()).resolves.toBeUndefined()
    expect(badClose).toHaveBeenCalledTimes(1)
    expect(good.close).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledTimes(3)
  })
})

describe('providers', () => {
  test('rejected promises are reported for every method', async () => {
    const bad: AnalyticsProvider = {
      name: 'bad',
      enabled: true,
      init: rejects,
      event: rejects,
      identify: rejects,
      screen: rejects,
      error: rejects,
      flush: rejects,
      reset: rejects,
    }
    const good = createMockProvider()
    const emit = new EmitIoStrategy({ providers: [bad, good], emitAppOpenOnInit: false })

    emit.init()
    emit.event('e')
    emit.setUser({ id: 'u' })
    emit.logScreen('s')
    emit.captureError('f', 'n', false, new Error('x'))
    emit.reset()
    await emit.flush()

    expect(consoleError).toHaveBeenCalledTimes(7)
    expect(good.events).toHaveLength(1)
    expect(good.flushCalls).toBe(1)
  })

  test('flush and close wait for the provider flush', async () => {
    const order: string[] = []
    const slow: AnalyticsProvider = {
      name: 'slow',
      enabled: true,
      flush: async () => {
        await new Promise((r) => setTimeout(r, 10))
        order.push('provider')
      },
    }
    const transport = badTransport({
      close: () => {
        order.push('close')
      },
    })
    const emit = new EmitIoStrategy({ providers: [slow], transports: [transport] })

    await emit.flush()
    order.push('flushed')
    await emit.close()
    expect(order).toEqual(['provider', 'flushed', 'provider', 'close'])
  })
})

describe('plugins', () => {
  test('a throwing plugin drops the entry and reports it', () => {
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({ plugins: [throws], transports: [transport] })

    expect(() => emit.info('secret', { password: 'x' })).not.toThrow()
    expect(transport.entries).toEqual([])
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  test('a throwing events plugin drops the analytics payload', () => {
    const provider = createMockProvider()
    const plugin: Plugin = () => throws()
    plugin.events = true
    const emit = new EmitIoStrategy({ plugins: [plugin], providers: [provider] })

    expect(() => emit.event('e', { password: 'x' })).not.toThrow()
    expect(provider.events).toEqual([])
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  test('a plugin that returns undefined drops the entry instead of throwing', () => {
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({
      plugins: [(() => undefined) as unknown as Plugin, redact({ paths: ['a'] })],
      transports: [transport],
    })
    expect(() => emit.info('x')).not.toThrow()
    expect(transport.entries).toEqual([])
  })
})

test('a provider whose flush never settles does not block flush() and close()', async () => {
  vi.useFakeTimers()
  try {
    const close = vi.fn()
    const stuck = { name: 'stuck', enabled: true, flush: () => new Promise<void>(() => {}) }
    const emit = new EmitIoStrategy({
      providers: [stuck],
      transports: [{ name: 't', minLevel: 0, log: () => {}, close }],
    })
    const closed = emit.close()
    await vi.advanceTimersByTimeAsync(5000)
    await closed
    expect(close).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
