import { describe, expect, test } from 'vitest'
import { EmitIoStrategy, redact, runWithContext } from '../index.js'
import { createMockProvider, createMockTransport, createTestEmitter } from '../test-utils.js'

const ids = { userId: 'u_1', sessionId: 's_1', deviceId: 'd_1' }

describe('setContext', () => {
  test('goes to logs, events, screens and errors', () => {
    const { emit, transport, provider } = createTestEmitter()
    emit.setContext(ids)
    emit.info('user_logged')
    emit.event('purchase', { total: 1 })
    emit.event('cart_opened', null as any)
    emit.logScreen('Cart')
    emit.captureError('checkout', 'payment', true, new Error('x'), { orderId: 'o_1' })

    expect(transport.entries.map((entry) => entry.context)).toEqual([
      ids,
      { ...ids, orderId: 'o_1', feature: 'checkout', critical: true },
    ])
    expect(provider.events.map((event) => event.properties)).toEqual([{ ...ids, total: 1 }, ids])
    expect(provider.screens[0].params).toEqual(ids)
    expect(provider.errors[0].extra).toEqual({ ...ids, orderId: 'o_1' })
  })

  test('adds fields, removes the undefined and null ones, and is shared with children', () => {
    const { emit, transport } = createTestEmitter()
    const child = emit.child({ screen: 'cart' })
    child.setContext(ids)
    emit.setContext({ sessionId: 's_2', deviceId: undefined, userId: null })
    child.info('a')
    expect(transport.entries[0].context).toEqual({ sessionId: 's_2', screen: 'cart' })
  })

  test('the request, the child and the call win over it', async () => {
    const { emit, transport, provider } = createTestEmitter()
    emit.setContext({ a: 0, b: 0, c: 0, d: 0 })
    const child = emit.child({ c: 2, d: 2 })
    await runWithContext({ b: 1, c: 1, d: 1 }, () => child.info('x', { d: 3 }))
    expect(transport.entries[0].context).toEqual({ a: 0, b: 1, c: 2, d: 3 })
    emit.event('y', { d: 3 })
    expect(provider.events[0].properties).toEqual({ a: 0, b: 0, c: 0, d: 3 })
  })

  test('reset() forgets it', () => {
    const { emit, transport, provider } = createTestEmitter()
    emit.setContext(ids)
    emit.reset()
    emit.info('a')
    emit.event('b')
    expect(transport.entries[0].context).toBeUndefined()
    expect(provider.events[0].properties).toBeUndefined()
  })

  test('a buffered event keeps the fields of the moment of the call', () => {
    const provider = createMockProvider()
    const emit = new EmitIoStrategy({
      providers: [provider],
      preInitBuffer: {},
      emitAppOpenOnInit: false,
    })
    emit.setContext({ userId: 'u_1' })
    emit.event('a')
    emit.reset()
    emit.event('b')
    emit.init()
    expect(provider.events.map((event) => event.properties)).toEqual([{ userId: 'u_1' }, undefined])
  })

  test('plugins see it, and events without consent are still dropped', () => {
    const provider = createMockProvider()
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({
      providers: [provider],
      transports: [transport],
      plugins: [redact({ paths: ['email'], remove: true })],
      consent: { analytics: false },
    })
    const fields = { deviceId: 'd_1', email: 'ana@example.com' }
    emit.setContext(fields)
    emit.event('a')
    expect(provider.events).toEqual([])
    emit.setConsent({ analytics: true })
    emit.event('b')
    emit.info('c')
    expect(provider.events[0].properties).toEqual({ deviceId: 'd_1' })
    expect(transport.entries[0].context).toEqual({ deviceId: 'd_1' })
    expect(fields.email).toBe('ana@example.com')
  })
})
