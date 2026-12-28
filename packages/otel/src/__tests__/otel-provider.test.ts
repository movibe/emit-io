import { SpanStatusCode, trace } from '@opentelemetry/api'
import { SeverityNumber } from '@opentelemetry/api-logs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { OTelProvider } from '../otel-provider.js'

describe('OTelProvider', () => {
  let mockSpan: any
  let mockTracer: any
  let _getTracerSpy: any

  beforeEach(() => {
    mockSpan = {
      end: vi.fn(),
      recordException: vi.fn(),
      setStatus: vi.fn(),
    }
    mockTracer = {
      startSpan: vi.fn(() => mockSpan),
    }
    _getTracerSpy = vi.spyOn(trace, 'getTracer').mockReturnValue(mockTracer)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('event() starts and ends span', () => {
    const p = new OTelProvider()
    p.event('user_login', { method: 'email' })
    expect(mockTracer.startSpan).toHaveBeenCalledWith(
      'analytics.user_login',
      expect.objectContaining({
        attributes: expect.objectContaining({
          'analytics.event.name': 'user_login',
          method: 'email',
        }),
      }),
    )
    expect(mockSpan.end).toHaveBeenCalled()
  })

  test('identify() emits user attributes', () => {
    const p = new OTelProvider()
    p.identify({ id: 'u1', email: 'x@y.com' })
    expect(mockTracer.startSpan).toHaveBeenCalledWith(
      'analytics.identify',
      expect.objectContaining({
        attributes: expect.objectContaining({ 'analytics.user.id': 'u1' }),
      }),
    )
  })

  test('screen() includes screen name', () => {
    const p = new OTelProvider()
    p.screen('Home', { ref: 'campaign' })
    expect(mockTracer.startSpan).toHaveBeenCalledWith('analytics.screen.Home', expect.any(Object))
  })

  test('error() records exception', () => {
    const p = new OTelProvider()
    const err = new Error('boom')
    p.error('Feature', 'fail', true, err, { extra: 1 })
    expect(mockSpan.recordException).toHaveBeenCalledWith(err)
    expect(mockSpan.end).toHaveBeenCalled()
  })

  test('flatten serializes nested values to JSON', () => {
    const p = new OTelProvider()
    p.event('x', { nested: { a: 1 } })
    const call = mockTracer.startSpan.mock.calls[0]
    expect(call[1].attributes.nested).toBe(JSON.stringify({ a: 1 }))
  })

  test('respects enabled=false (preserved by Logger, but flag still readable)', () => {
    const p = new OTelProvider({ enabled: false })
    expect(p.enabled).toBe(false)
  })

  test('error() sets the span status to ERROR', () => {
    new OTelProvider().error('Feature', 'fail', true, new Error('boom'))
    expect(mockSpan.setStatus).toHaveBeenCalledWith({ code: SpanStatusCode.ERROR, message: 'boom' })
  })

  test('identify() exports only the id unless traits are listed', () => {
    const user = { id: 'u1', email: 'x@y.com', phone: '123', plan: 'pro' }
    new OTelProvider().identify(user)
    new OTelProvider({ identifyTraits: ['plan', 'missing'] }).identify(user)
    expect(mockTracer.startSpan.mock.calls.map(([, options]: any[]) => options.attributes)).toEqual(
      [{ 'analytics.user.id': 'u1' }, { 'analytics.user.id': 'u1', 'analytics.user.plan': 'pro' }],
    )
  })

  test('span attributes accept bigint and circular values', () => {
    const circular: Record<string, unknown> = { a: 1n }
    circular.self = circular
    new OTelProvider().event('x', { big: 5n, circular, list: ['a'] })
    expect(mockTracer.startSpan.mock.calls[0][1].attributes).toEqual({
      'analytics.event.name': 'x',
      big: '5',
      circular: '{"a":"1","self":"[Circular]"}',
      list: '["a"]',
    })
  })

  test('flush() calls forceFlush on the SDK provider behind the global proxy', async () => {
    const forceFlush = vi.fn(async () => {})
    vi.spyOn(trace, 'getTracerProvider').mockReturnValue({
      getDelegate: () => ({ forceFlush }),
    } as any)
    await new OTelProvider().flush()
    expect(forceFlush).toHaveBeenCalledTimes(1)
  })

  test('flush() resolves without an SDK', async () => {
    await expect(new OTelProvider().flush()).resolves.toBeUndefined()
  })

  describe("signal: 'logs'", () => {
    function setup(logger: Record<string, unknown> = { enabled: () => true }) {
      const emit = vi.fn()
      const forceFlush = vi.fn(async () => {})
      const loggerProvider = { getLogger: () => ({ emit, ...logger }), forceFlush } as any
      const provider = new OTelProvider({ signal: 'logs', loggerProvider })
      return { emitted: () => emit.mock.calls.map(([r]) => r), forceFlush, provider }
    }

    test('emits every call as a named event and starts no span', () => {
      const { emitted, provider } = setup()
      const err = new Error('declined')
      provider.event('purchase', { total: 9, items: [{ sku: 'a' }] })
      provider.screen('Home', { ref: 'ad' })
      provider.identify({ id: 'u1', email: 'x@y.com' })
      provider.error('Payments', 'charge', true, err, { orderId: 'o1' })

      const info = { severityNumber: SeverityNumber.INFO, severityText: 'INFO' }
      expect(emitted()).toEqual([
        {
          ...info,
          eventName: 'analytics.purchase',
          attributes: {
            'analytics.event.name': 'purchase',
            total: 9,
            items: '[{"sku":"a"}]',
          },
        },
        {
          ...info,
          eventName: 'analytics.screen.Home',
          attributes: { 'analytics.screen.name': 'Home', ref: 'ad' },
        },
        {
          ...info,
          eventName: 'analytics.identify',
          attributes: { 'analytics.user.id': 'u1' },
        },
        {
          eventName: 'analytics.error.Payments.charge',
          severityNumber: SeverityNumber.ERROR,
          severityText: 'ERROR',
          body: 'declined',
          attributes: {
            'analytics.error.feature': 'Payments',
            'analytics.error.name': 'charge',
            'analytics.error.critical': true,
            'exception.type': 'Error',
            'exception.message': 'declined',
            'exception.stacktrace': err.stack,
            orderId: 'o1',
          },
        },
      ])
      expect(mockTracer.startSpan).not.toHaveBeenCalled()
    })

    test('also sets the event.name attribute for SDKs that may predate eventName', () => {
      const { emitted, provider } = setup({})
      provider.event('purchase')
      expect(emitted()[0].attributes['event.name']).toBe('analytics.purchase')
    })

    test('flush() flushes the logger provider', async () => {
      const { forceFlush, provider } = setup()
      await provider.flush()
      expect(forceFlush).toHaveBeenCalledTimes(1)
    })
  })
})
