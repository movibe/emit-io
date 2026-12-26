import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EmitIoStrategy, rateLimit, redact, sample } from '../index.js'
import { createMockProvider, createMockTransport } from '../test-utils.js'
import type { LoggerStrategyType, Plugin } from '../types.js'
import { LogLevel } from '../types.js'

const R = '[REDACTED]'

describe('redact on analytics payloads', () => {
  test('covers event, screen, captureError and logFeature without mutating the caller', () => {
    const provider = createMockProvider()
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({
      providers: [provider],
      transports: [transport],
      plugins: [redact({ paths: ['password', 'users.*.pw'] })],
    })
    const payload = { password: 'p', keep: 1, users: [{ pw: 'a', n: 1 }, { pw: 'b' }] }
    const snapshot = structuredClone(payload)
    const clean = { password: R, keep: 1, users: [{ pw: R, n: 1 }, { pw: R }] }

    emit.event('e', payload)
    emit.logScreen('s', payload)
    emit.captureError('f', 'n', false, new Error('x'), payload)
    emit.logFeature('f', 'n', payload)

    expect(provider.events[0].properties).toEqual(clean)
    expect(provider.screens[0].params).toEqual(clean)
    expect(provider.errors[0].extra).toEqual(clean)
    expect(transport.entries[1].context).toEqual({ properties: clean })
    expect(payload).toEqual(snapshot)
  })

  describe('legacy strategies', () => {
    let warn: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => {
      warn.mockRestore()
    })

    test('receive redacted properties from every call that carries them', () => {
      const names = [
        'log',
        'event',
        'network',
        'info',
        'error',
        'logScreen',
        'logBeginCheckout',
        'logPaymentSuccess',
      ] as const
      const calls: Record<string, unknown[]> = {}
      const legacy = Object.fromEntries(
        names.map((n) => [n, (...args: unknown[]) => (calls[n] = args)]),
      ) as unknown as LoggerStrategyType
      const emit = new EmitIoStrategy([{ class: legacy, enabled: true }])
      emit.addPlugin(redact({ paths: ['password'] }))
      const dirty = { password: 'p', type: 'credit_card' as const }

      emit.log('app_start', dirty)
      emit.event('e', dirty)
      emit.network('RestApi_info', dirty)
      emit.logFeature('f', 'n', dirty)
      emit.captureError('f', 'n', false, new Error('x'), dirty)
      emit.logScreen('s', dirty)
      emit.logBeginCheckout('c', dirty as object)
      emit.logPaymentSuccess('c', dirty)

      for (const name of names) {
        expect(calls[name].at(-1), name).toEqual({ password: R, type: 'credit_card' })
      }
    })
  })

  test('does not touch setUser traits', () => {
    const provider = createMockProvider()
    const emit = new EmitIoStrategy({
      providers: [provider],
      plugins: [redact({ paths: ['email'] })],
    })
    const user = { id: 'u', email: 'a@b.c' }
    emit.setUser(user)
    expect(provider.identifies).toEqual([{ id: 'u', email: 'a@b.c' }])
  })

  test('events: false opts out', () => {
    const provider = createMockProvider()
    const emit = new EmitIoStrategy({
      providers: [provider],
      plugins: [redact({ paths: ['a'], events: false })],
    })
    emit.event('e', { a: 1 })
    expect(provider.events[0].properties).toEqual({ a: 1 })
  })

  test('payloads that are not objects pass through', () => {
    const provider = createMockProvider()
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({
      providers: [provider],
      transports: [transport],
      plugins: [redact({ paths: ['a'] })],
    })
    emit.event('none')
    emit.logFeature('f', 'n', 'text')
    expect(provider.events[0].properties).toBeUndefined()
    expect(transport.entries[0].context).toEqual({ properties: 'text' })
  })
})

describe('Plugin.events', () => {
  test('sample, rateLimit and plain plugins never drop or change analytics', () => {
    const provider = createMockProvider()
    const emit = new EmitIoStrategy({
      providers: [provider],
      plugins: [sample({ rate: 0 }), rateLimit({ max: 0, windowMs: 1000 }), () => null],
    })
    emit.event('a', { x: 1 })
    emit.event('b')
    expect(provider.events).toHaveLength(2)
  })

  test('an opted-in plugin sees the event name and may drop the call', () => {
    const provider = createMockProvider()
    const plugin: Plugin = (entry) => (entry.message === 'internal' ? null : entry)
    plugin.events = true
    const emit = new EmitIoStrategy({ providers: [provider], plugins: [plugin] })
    emit.event('internal')
    emit.event('public')
    expect(provider.events.map((e) => e.name)).toEqual(['public'])
  })
})

describe('redact copies', () => {
  const run = (paths: string[], context: Record<string, unknown>, remove = false) =>
    redact({ paths, remove })({
      level: LogLevel.INFO,
      message: 'm',
      timestamp: new Date(),
      context,
    })?.context

  test('arrays stay arrays, for wildcards, indexes and removal', () => {
    expect(run(['users.*.pw'], { users: [{ pw: 'x' }] })).toEqual({ users: [{ pw: R }] })
    expect(run(['ids.0'], { ids: ['x', 'y'] })).toEqual({ ids: [R, 'y'] })
    expect(run(['ids.0'], { ids: ['x', 'y'] }, true)).toEqual({ ids: ['y'] })
    expect(run(['ids.*'], { ids: ['x', 'y'] }, true)).toEqual({ ids: [] })
    expect(run(['ids.length'], { ids: ['x', 'y'] })).toEqual({ ids: ['x', 'y'] })
  })

  test('dates and errors on a path keep their type', () => {
    const when = new Date(0)
    const failure = Object.assign(new TypeError('boom'), { token: 't' })
    const result = run(['*.token', '*.*.x'], { when, failure }) as Record<string, any>

    expect(result.when).toBe(when)
    expect(result.failure).toBeInstanceOf(TypeError)
    expect(result.failure.message).toBe('boom')
    expect(result.failure.stack).toBe(failure.stack)
    expect(result.failure.token).toBe(R)
    expect(failure.token).toBe('t')
  })
})
