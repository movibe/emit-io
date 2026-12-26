import { afterEach, describe, expect, test, vi } from 'vitest'
import { EmitIoStrategy, runWithContext } from '../index.js'
import { createMockProvider, createMockTransport } from '../test-utils.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('state shared between parent and children', () => {
  test('setConsent on any emitter applies to the whole family', () => {
    const provider = createMockProvider()
    const parent = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    const child = parent.child({ a: 1 })
    const grandchild = child.child({ b: 2 })
    const sibling = parent.child({ c: 3 })

    parent.setConsent({ analytics: false })
    grandchild.event('from-grandchild')
    expect(grandchild.getConsent().analytics).toBe(false)

    grandchild.setConsent({ analytics: true })
    parent.event('from-parent')
    sibling.event('from-sibling')

    expect(provider.events.map((e) => e.name)).toEqual(['from-parent', 'from-sibling'])
  })

  test('a child used before init buffers with the parent, in order', () => {
    const provider = createMockProvider()
    const parent = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: { size: 2 },
    })
    const child = parent.child({ a: 1 })

    parent.event('dropped')
    child.event('first')
    parent.event('second')
    expect(provider.events).toEqual([])

    parent.init()
    child.event('third')
    expect(provider.events.map((e) => e.name)).toEqual(['first', 'second', 'third'])
  })

  test('init runs once for the family and a child init emits app-open and drains the buffer', () => {
    const provider = createMockProvider()
    const parent = new EmitIoStrategy({ providers: [provider], preInitBuffer: {} })
    const child = parent.child({ a: 1 })
    parent.event('buffered')

    child.init()
    parent.init()
    parent.child({}).init()

    expect(provider.initCalls).toBe(1)
    expect(provider.events.map((e) => e.name)).toEqual(['buffered', 'app-open'])
  })

  test('providers stays readable at runtime and is the live, shared list', () => {
    const parent = new EmitIoStrategy({ emitAppOpenOnInit: false })
    const child = parent.child({})
    const provider = createMockProvider()
    child.addProvider(provider)

    expect((parent as unknown as { providers: unknown[] }).providers).toEqual([provider])
    expect((child as unknown as { providers: unknown[] }).providers).toBe(
      (parent as unknown as { providers: unknown[] }).providers,
    )
  })

  test('a buffered log keeps the time, bindings and context of the call', () => {
    vi.useFakeTimers({ now: 1000 })
    const transport = createMockTransport()
    const parent = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })
    runWithContext({ requestId: 'r1' }, () => parent.child({ svc: 'api' }).log('app_start'))

    vi.setSystemTime(9000)
    parent.init()

    expect(transport.entries[0].timestamp.getTime()).toBe(1000)
    expect(transport.entries[0].context).toEqual({ requestId: 'r1', svc: 'api' })
  })
})

describe('consent at delivery', () => {
  function setup() {
    const provider = createMockProvider()
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({
      providers: [provider],
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })
    return { emit, provider, transport }
  }

  test('revoking before init discards every buffered call', () => {
    const { emit, provider, transport } = setup()
    emit.event('e')
    emit.logScreen('s')
    emit.setUser({ id: 'u' })
    emit.log('app_start')
    emit.logFeature('f', 'n')

    emit.setConsent({ analytics: false })
    emit.init()

    expect(provider.events).toEqual([])
    expect(provider.screens).toEqual([])
    expect(provider.identifies).toEqual([])
    expect(transport.entries).toEqual([])
  })

  test('calls made while consent is denied are dropped, not queued', () => {
    const { emit, provider } = setup()
    emit.setConsent({ analytics: false })
    emit.event('denied')
    emit.setConsent({ analytics: true })
    emit.event('granted')
    emit.init()

    expect(provider.events.map((e) => e.name)).toEqual(['granted'])
  })

  test('an invalid call is not reported to providers without errors consent', () => {
    const { emit, provider } = setup()
    emit.init()
    emit.setConsent({ errors: false })
    emit.setUser({ id: '' })
    expect(provider.errors).toEqual([])

    emit.setConsent({ errors: true })
    emit.setUser({ id: '' })
    expect(provider.errors).toHaveLength(1)
  })
})
