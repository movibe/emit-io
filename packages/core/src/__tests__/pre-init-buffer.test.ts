import { describe, expect, type Mock, test, vi } from 'vitest'
import { EmitIoStrategy, getContext, runWithContext } from '../index.js'
import type { AnalyticsProvider, Transport } from '../types.js'
import { LogLevel } from '../types.js'

function makeProvider(): AnalyticsProvider & { event: Mock<(...args: any[]) => void> } {
  return {
    name: 'test-provider',
    enabled: true,
    event: vi.fn(),
    init: vi.fn(),
    screen: vi.fn(),
    identify: vi.fn(),
  }
}

function makeTransport(): Transport & { log: Mock<(...args: any[]) => void> } {
  return {
    name: 'test-transport',
    minLevel: LogLevel.DEBUG,
    log: vi.fn(),
    flush: vi.fn(),
  }
}

describe('pre-init buffer — disabled (default)', () => {
  test('without buffer config, events called pre-init pass through immediately (no buffering)', () => {
    const provider = makeProvider()
    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
    })

    // Without preInitBuffer, events go directly to providers (no queuing, no withholding)
    logger.event('app_open' as any, {})
    expect(provider.event).toHaveBeenCalledWith('app_open', {})
  })

  test('without buffer config, events after init are also delivered normally', () => {
    const provider = makeProvider()
    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
    })

    logger.init()
    logger.event('app_open' as any, {})
    expect(provider.event).toHaveBeenCalledWith('app_open', {})
  })
})

describe('pre-init buffer — enabled', () => {
  test('with buffer config, events called pre-init are enqueued (not dispatched yet)', () => {
    const provider = makeProvider()
    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.event('app_open' as any, {})
    expect(provider.event).not.toHaveBeenCalled()
  })

  test('init() drains buffer in FIFO order', () => {
    const order: string[] = []
    const provider: AnalyticsProvider = {
      name: 'ordered',
      enabled: true,
      event: (name: any) => {
        order.push(String(name))
      },
    }

    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.event('first' as any)
    logger.event('second' as any)
    logger.event('third' as any)

    expect(order).toHaveLength(0)

    logger.init()

    expect(order).toEqual(['first', 'second', 'third'])
  })

  test('buffer full: oldest item dropped when size exceeded', () => {
    const received: string[] = []
    const provider: AnalyticsProvider = {
      name: 'sized',
      enabled: true,
      event: (name: any) => {
        received.push(String(name))
      },
    }

    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: { size: 3 },
    })

    logger.event('a' as any)
    logger.event('b' as any)
    logger.event('c' as any)
    // This one overflows: 'a' should be dropped
    logger.event('d' as any)

    logger.init()

    expect(received).toEqual(['b', 'c', 'd'])
    expect(received).not.toContain('a')
  })

  test('logScreen is buffered', () => {
    const provider = makeProvider()
    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.logScreen('HomeScreen', { id: '1' })
    expect(provider.screen).not.toHaveBeenCalled()

    logger.init()
    expect(provider.screen).toHaveBeenCalledWith('HomeScreen', { id: '1' })
  })

  test('setUser is buffered and called after init', () => {
    const provider = makeProvider()
    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.setUser({ id: 'user-1' })
    expect(provider.identify).not.toHaveBeenCalled()

    logger.init()
    expect(provider.identify).toHaveBeenCalledWith({ id: 'user-1' })
  })
})

describe('pre-init buffer — log-level methods NOT buffered', () => {
  test('info (log-level form, 1 arg) goes directly to transports even pre-init', () => {
    const transport = makeTransport()
    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.info('direct message')
    expect(transport.log).toHaveBeenCalledTimes(1)
    expect(transport.log.mock.calls[0][0].message).toBe('direct message')
  })

  test('debug goes directly to transports pre-init', () => {
    const transport = makeTransport()
    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.debug('debug msg')
    expect(transport.log).toHaveBeenCalledTimes(1)
  })

  test('warn goes directly to transports pre-init', () => {
    const transport = makeTransport()
    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.warn('warn msg')
    expect(transport.log).toHaveBeenCalledTimes(1)
  })

  test('fatal goes directly to transports pre-init', () => {
    const transport = makeTransport()
    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.fatal('fatal msg')
    expect(transport.log).toHaveBeenCalledTimes(1)
  })

  test('error (log-level form) goes directly to transports pre-init', () => {
    const transport = makeTransport()
    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })

    logger.error('something failed')
    expect(transport.log).toHaveBeenCalledTimes(1)
  })
})

describe('reset() before init()', () => {
  function setup() {
    const calls: string[] = []
    const emit = new EmitIoStrategy({
      providers: [
        {
          name: 'p',
          enabled: true,
          identify: (user) => void calls.push(`identify ${user.id}`),
          reset: () => void calls.push('reset'),
          event: (name) => void calls.push(`event ${String(name)}`),
        },
      ],
      preInitBuffer: {},
      emitAppOpenOnInit: false,
    })
    return { emit, calls }
  }

  test('a user that logged out is not identified again', () => {
    const { emit, calls } = setup()
    emit.setUser({ id: 'A' })
    emit.reset()
    emit.event('x' as any)
    expect(calls).toEqual(['reset'])
    emit.init()
    expect(calls).toEqual(['reset', 'identify A', 'reset', 'event x'])
  })

  test('also when consent is denied at the time of the reset', () => {
    const { emit, calls } = setup()
    emit.setUser({ id: 'A' })
    emit.setConsent({ analytics: false })
    emit.reset()
    emit.setConsent({ analytics: true })
    emit.init()
    expect(calls.at(-1)).toBe('reset')
  })
})

describe('pre-init buffer — consent and context', () => {
  function setup() {
    const calls: unknown[] = []
    const provider: AnalyticsProvider = {
      name: 'p',
      enabled: true,
      init: () => void calls.push('init'),
      event: (name) => void calls.push([name, getContext()?.userId]),
      identify: ({ id }) => void calls.push(['identify', id]),
      reset: () => void calls.push('reset'),
    }
    const emit = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })
    return { emit, calls }
  }

  test('revoked consent discards what was buffered, also when it is granted again', () => {
    const { emit, calls } = setup()
    emit.setUser({ id: 'u1' })
    emit.event('old' as any)
    emit.child({}).setConsent({ analytics: false })
    emit.setConsent({ analytics: true })
    emit.event('new' as any)
    emit.init()
    expect(calls).toEqual(['init', ['new', undefined]])
  })

  test('a reset is kept, also without consent', () => {
    const { emit, calls } = setup()
    emit.setUser({ id: 'u1' })
    emit.reset()
    emit.setConsent({ analytics: false })
    emit.init()
    expect(calls).toEqual(['reset', 'init', 'reset'])
  })

  test('calls keep the context they were made in', () => {
    const { emit, calls } = setup()
    runWithContext({ userId: 'alice' }, () => emit.event('a' as any))
    emit.event('b' as any)
    runWithContext({ userId: 'bob' }, () => emit.init())
    expect(calls).toEqual(['init', ['a', 'alice'], ['b', undefined]])
  })
})

describe('pre-init buffer — consent revoked while init() runs', () => {
  function setup(onCall: (call: string, emit: EmitIoStrategy) => void) {
    const calls: string[] = []
    const record = (call: string) => {
      calls.push(call)
      onCall(call, emit)
    }
    const emit: EmitIoStrategy = new EmitIoStrategy({
      providers: [
        {
          name: 'p',
          enabled: true,
          init: () => record('init'),
          event: (name) => record(name),
          reset: () => record('reset'),
        },
      ],
      emitAppOpenOnInit: false,
      preInitBuffer: {},
    })
    for (const name of ['a', 'b']) emit.event(name as any)
    emit.reset()
    calls.length = 0
    return { emit, calls }
  }
  const renew = (emit: EmitIoStrategy) => {
    emit.setConsent({ analytics: false })
    emit.setConsent({ analytics: true })
  }

  test('by a provider that starts', () => {
    const { emit, calls } = setup((call, self) => {
      if (call !== 'init') return
      renew(self)
      self.event('new' as any)
    })
    emit.init()
    expect(calls).toEqual(['init', 'reset', 'new'])
  })

  test('by a replayed call', () => {
    const { emit, calls } = setup((call, self) => {
      if (call === 'a') renew(self)
    })
    emit.init()
    emit.event('later' as any)
    expect(calls).toEqual(['init', 'a', 'reset', 'later'])
  })
})
