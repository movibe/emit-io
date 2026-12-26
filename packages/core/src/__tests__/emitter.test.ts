import { describe, expect, test, vi } from 'vitest'
import { EmitIoStrategy, LogLevelEnum } from '../index.js'
import { createTestEmitter } from '../test-utils.js'
import type { AnalyticsProvider, Plugin, Transport } from '../types.js'

test('the array of strategies of v3 is rejected, not ignored', () => {
  expect(() => new EmitIoStrategy([] as any)).toThrow('pass { providers: [...] }')
})

test('setUser without an id is reported as an error', () => {
  const { emit, provider } = createTestEmitter()
  emit.setUser({} as any)
  expect(provider.identifies).toEqual([])
  expect(provider.errors[0].error.message).toBe('User ID is required')
})

test('getProvider finds a provider by name', () => {
  const { emit, provider } = createTestEmitter()
  expect(emit.child({}).getProvider(provider.name)).toBe(provider)
  expect(emit.getProvider('other')).toBeUndefined()
})

describe('EmitIoStrategy — transports, plugins and levels', () => {
  test('should emit log entries to transports', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test-transport',
      minLevel: LogLevelEnum.INFO,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.info('test message', { key: 'value' })
    expect(transportLog).toHaveBeenCalledTimes(1)

    const entry = transportLog.mock.calls[0][0]
    expect(entry.message).toBe('test message')
    expect(entry.level).toBe(LogLevelEnum.INFO)
    expect(entry.context?.key).toBe('value')
    expect(entry.timestamp).toBeInstanceOf(Date)
  })

  test('should filter by minLevel', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.WARN,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.debug('should not appear')
    expect(transportLog).not.toHaveBeenCalled()

    logger.warn('should appear')
    expect(transportLog).toHaveBeenCalledTimes(1)
  })

  test('should run plugin pipeline', () => {
    const transportLog = vi.fn()
    const addEnv: Plugin = (entry) => ({
      ...entry,
      context: { ...entry.context, env: 'test' },
    })

    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      plugins: [addEnv],
      emitAppOpenOnInit: false,
    })

    logger.info('test')
    const entry = transportLog.mock.calls[0][0]
    expect(entry.context?.env).toBe('test')
  })

  test('should drop entries when plugin returns null', () => {
    const transportLog = vi.fn()
    const dropAll: Plugin = () => null

    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      plugins: [dropAll],
      emitAppOpenOnInit: false,
    })

    logger.info('test')
    expect(transportLog).not.toHaveBeenCalled()
  })

  test('should chain multiple plugins in order', () => {
    const transportLog = vi.fn()
    const addA: Plugin = (e) => ({ ...e, context: { ...e.context, a: 1 } })
    const addB: Plugin = (e) => ({ ...e, context: { ...e.context, b: 2 } })

    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      plugins: [addA, addB],
      emitAppOpenOnInit: false,
    })

    logger.info('test')
    const entry = transportLog.mock.calls[0][0]
    expect(entry.context?.a).toBe(1)
    expect(entry.context?.b).toBe(2)
  })

  test('debug, warn, fatal methods', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.debug('debug msg')
    logger.warn('warn msg')
    logger.fatal('fatal msg')

    expect(transportLog).toHaveBeenCalledTimes(3)
    expect(transportLog.mock.calls[0][0].level).toBe(LogLevelEnum.DEBUG)
    expect(transportLog.mock.calls[1][0].level).toBe(LogLevelEnum.WARN)
    expect(transportLog.mock.calls[2][0].level).toBe(LogLevelEnum.FATAL)
  })

  test('error overload: LogLevel call', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.error('something went wrong', { code: 500 })
    expect(transportLog).toHaveBeenCalledTimes(1)
    const entry = transportLog.mock.calls[0][0]
    expect(entry.message).toBe('something went wrong')
    expect(entry.level).toBe(LogLevelEnum.ERROR)
  })

  test('captureError: dispatches to analytics provider', () => {
    const providerError = vi.fn()
    const provider: AnalyticsProvider = {
      name: 'test-provider',
      enabled: true,
      error: providerError,
    }

    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
    })

    const err = new Error('test')
    logger.captureError('Feature', 'fail', true, err, { extra: 1 })
    expect(providerError).toHaveBeenCalledWith('Feature', 'fail', true, err, { extra: 1 })
  })

  test('should add provider after construction', () => {
    const providerEvent = vi.fn()
    const provider: AnalyticsProvider = {
      name: 'dynamic',
      enabled: true,
      event: providerEvent,
    }

    const logger = new EmitIoStrategy({ emitAppOpenOnInit: false })
    logger.addProvider(provider)
    logger.event('test-event')
    expect(providerEvent).toHaveBeenCalledWith('test-event', undefined)
  })

  test('should add plugin after construction', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    const addTag: Plugin = (e) => ({ ...e, context: { ...e.context, added: true } })
    logger.addPlugin(addTag)

    logger.info('after plugin')
    expect(transportLog.mock.calls[0][0].context?.added).toBe(true)
  })

  test('should add transport after construction', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'late',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({ emitAppOpenOnInit: false })
    logger.addTransport(transport)
    logger.info('hello')
    expect(transportLog).toHaveBeenCalled()
  })

  test('should not emit app-open when emitAppOpenOnInit is false', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const providerEvent = vi.fn()
    const provider: AnalyticsProvider = {
      name: 'p',
      enabled: true,
      event: providerEvent,
    }

    const logger = new EmitIoStrategy({
      providers: [provider],
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.init()
    expect(providerEvent).not.toHaveBeenCalled()
  })

  test('should flush transports', () => {
    const transportFlush = vi.fn()
    const transport: Transport = {
      name: 'test',
      minLevel: LogLevelEnum.DEBUG,
      log: vi.fn(),
      flush: transportFlush,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.flush()
    expect(transportFlush).toHaveBeenCalled()
  })

  test('should handle error in provider and not crash via console.error fallback', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const provider: AnalyticsProvider = {
      name: 'broken',
      enabled: true,
      event: () => {
        throw new Error('fail')
      },
    }

    const logger = new EmitIoStrategy({
      providers: [provider],
      emitAppOpenOnInit: false,
    })

    expect(() => logger.event('test-event')).not.toThrow()
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })

  test('transport enabled: false — log() never called', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'disabled',
      minLevel: LogLevelEnum.DEBUG,
      enabled: false,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.info('should not arrive')
    expect(transportLog).not.toHaveBeenCalled()
  })

  test('transport enabled: undefined (default) — log() called', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'default-enabled',
      minLevel: LogLevelEnum.DEBUG,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.info('should arrive')
    expect(transportLog).toHaveBeenCalledTimes(1)
  })

  test('runtime toggle enabled = false stops delivery', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'toggle',
      minLevel: LogLevelEnum.DEBUG,
      enabled: true,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.info('first')
    expect(transportLog).toHaveBeenCalledTimes(1)

    transport.enabled = false
    logger.info('second')
    expect(transportLog).toHaveBeenCalledTimes(1)
  })

  test('runtime toggle enabled = true resumes delivery', () => {
    const transportLog = vi.fn()
    const transport: Transport = {
      name: 'toggle',
      minLevel: LogLevelEnum.DEBUG,
      enabled: false,
      log: transportLog,
    }

    const logger = new EmitIoStrategy({
      transports: [transport],
      emitAppOpenOnInit: false,
    })

    logger.info('first')
    expect(transportLog).not.toHaveBeenCalled()

    transport.enabled = true
    logger.info('second')
    expect(transportLog).toHaveBeenCalledTimes(1)
  })

  test('mixed transports: enabled + disabled', () => {
    const logA = vi.fn()
    const logB = vi.fn()
    const t1: Transport = { name: 'a', minLevel: LogLevelEnum.DEBUG, enabled: true, log: logA }
    const t2: Transport = { name: 'b', minLevel: LogLevelEnum.DEBUG, enabled: false, log: logB }

    const logger = new EmitIoStrategy({
      transports: [t1, t2],
      emitAppOpenOnInit: false,
    })

    logger.info('mixed')
    expect(logA).toHaveBeenCalledTimes(1)
    expect(logB).not.toHaveBeenCalled()
  })
})
