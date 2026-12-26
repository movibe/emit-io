import { SeverityNumber } from '@opentelemetry/api-logs'
import type { LogLevel } from 'emit-io-core'
import { EmitIoStrategy, LogLevelEnum } from 'emit-io-core'
import { describe, expect, test, vi } from 'vitest'
import { OTelTransport } from '../otel-transport.js'

function createMockOtelLogger() {
  return { emit: vi.fn() }
}

function createMockProvider(otelLogger: any) {
  return { getLogger: vi.fn(() => otelLogger) }
}

function setup() {
  const otelLogger = createMockOtelLogger()
  const provider = createMockProvider(otelLogger) as any
  const transport = new OTelTransport({ loggerProvider: provider })
  return { emitted: () => otelLogger.emit.mock.calls.map(([r]) => r), provider, transport }
}

describe('OTelTransport', () => {
  test('emits with INFO severity', () => {
    const otelLogger = createMockOtelLogger()
    const provider = createMockProvider(otelLogger) as any
    const t = new OTelTransport({ loggerProvider: provider })
    t.log({ level: LogLevelEnum.INFO as LogLevel, message: 'hello', timestamp: new Date() })
    expect(otelLogger.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        severityNumber: SeverityNumber.INFO,
        severityText: 'INFO',
        body: 'hello',
      }),
    )
  })

  test('maps all levels correctly', () => {
    const otelLogger = createMockOtelLogger()
    const provider = createMockProvider(otelLogger) as any
    const t = new OTelTransport({ loggerProvider: provider })
    const cases: Array<[LogLevel, SeverityNumber]> = [
      [LogLevelEnum.DEBUG as LogLevel, SeverityNumber.DEBUG],
      [LogLevelEnum.INFO as LogLevel, SeverityNumber.INFO],
      [LogLevelEnum.WARN as LogLevel, SeverityNumber.WARN],
      [LogLevelEnum.ERROR as LogLevel, SeverityNumber.ERROR],
      [LogLevelEnum.FATAL as LogLevel, SeverityNumber.FATAL],
    ]
    for (const [lvl, sev] of cases) {
      otelLogger.emit.mockClear()
      t.log({ level: lvl, message: 'x', timestamp: new Date() })
      expect(otelLogger.emit).toHaveBeenCalledWith(expect.objectContaining({ severityNumber: sev }))
    }
  })

  test('serializes error fields', () => {
    const otelLogger = createMockOtelLogger()
    const provider = createMockProvider(otelLogger) as any
    const t = new OTelTransport({ loggerProvider: provider })
    const err = new Error('boom')
    t.log({
      level: LogLevelEnum.ERROR as LogLevel,
      message: 'e',
      timestamp: new Date(),
      error: err,
    })
    expect(otelLogger.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: expect.objectContaining({
          'error.message': 'boom',
          'error.name': 'Error',
        }),
      }),
    )
  })

  test('passes context as attributes', () => {
    const otelLogger = createMockOtelLogger()
    const provider = createMockProvider(otelLogger) as any
    const t = new OTelTransport({ loggerProvider: provider })
    t.log({
      level: LogLevelEnum.INFO as LogLevel,
      message: 'x',
      timestamp: new Date(),
      context: { userId: 'u1' },
    })
    expect(otelLogger.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: expect.objectContaining({ userId: 'u1' }),
      }),
    )
  })

  test('passes the timestamp as a Date, since the API reads numbers as milliseconds', () => {
    const { emitted, transport } = setup()
    const timestamp = new Date('2026-01-01T00:00:00.000Z')
    transport.log({ level: LogLevelEnum.INFO as LogLevel, message: 'x', timestamp })
    expect(emitted()[0].timestamp).toEqual(timestamp)
  })

  test('names error attributes after the semantic conventions and keeps the old names', () => {
    const { emitted, transport } = setup()
    const error = new TypeError('boom')
    transport.log({
      level: LogLevelEnum.ERROR as LogLevel,
      message: 'e',
      timestamp: new Date(),
      error,
    })
    expect(emitted()[0].attributes).toEqual({
      'exception.type': 'TypeError',
      'exception.message': 'boom',
      'exception.stacktrace': error.stack,
      'error.name': 'TypeError',
      'error.message': 'boom',
      'error.stack': error.stack,
    })
  })

  test('converts context values that exporters cannot encode', () => {
    const { emitted, transport } = setup()
    const circular: Record<string, unknown> = { a: 1 }
    circular.self = circular
    const cause = new Error('root')
    const failure = Object.assign(new Error('outer', { cause }), {
      toJSON: () => ({ headers: 'secret' }),
    })
    transport.log({
      level: LogLevelEnum.INFO as LogLevel,
      message: 'x',
      timestamp: new Date(),
      context: {
        text: 'a',
        nothing: undefined,
        tags: ['a', 'b'],
        big: 10n,
        date: new Date('2026-01-01T00:00:00.000Z'),
        nested: { deep: { big: 1n, list: [1, 'a', { b: 2n }] } },
        empty: {},
        mixed: [1, 'a'],
        objects: [{ id: 1n }],
        circular,
        keyed: { toJSON: (key: string) => ({ key }) },
        failure,
        throwing: {
          get value() {
            throw new Error('getter')
          },
        },
      },
    })
    expect(emitted()[0].attributes).toEqual({
      keyed: { key: 'keyed' },
      text: 'a',
      tags: ['a', 'b'],
      big: '10',
      date: '2026-01-01T00:00:00.000Z',
      nested: { deep: { big: '1', list: [1, 'a', { b: '2' }] } },
      empty: '{}',
      mixed: '[1,"a"]',
      objects: '[{"id":"1"}]',
      circular: { a: 1, self: '[Circular]' },
      failure: {
        name: 'Error',
        message: 'outer',
        stack: failure.stack,
        cause: { name: 'Error', message: 'root', stack: cause.stack },
      },
      throwing: '[Unserializable]',
    })
  })

  test('does not report a repeated reference as circular', () => {
    const { emitted, transport } = setup()
    const shared = { id: 1 }
    transport.log({
      level: LogLevelEnum.INFO as LogLevel,
      message: 'x',
      timestamp: new Date(),
      context: { pair: { a: shared, b: shared } },
    })
    expect(emitted()[0].attributes).toEqual({ pair: { a: { id: 1 }, b: { id: 1 } } })
  })

  test('is enabled by default and receives nothing from the emitter when disabled', () => {
    const { emitted, provider, transport } = setup()
    const disabled = new OTelTransport({ loggerProvider: provider, enabled: false })
    expect(transport.enabled).toBe(true)

    new EmitIoStrategy({ transports: [disabled] }).info('hidden')
    expect(emitted()).toEqual([])
    new EmitIoStrategy({ transports: [transport] }).info('shown')
    expect(emitted()).toHaveLength(1)
  })

  test('flush() waits for forceFlush, when the logger provider has it', async () => {
    const { provider, transport } = setup()
    await expect(transport.flush()).resolves.toBeUndefined()

    let flushed = false
    provider.forceFlush = async () => {
      await Promise.resolve()
      flushed = true
    }
    await transport.flush()
    expect(flushed).toBe(true)
  })
})
