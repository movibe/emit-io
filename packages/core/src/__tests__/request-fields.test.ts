import { describe, expect, test, vi } from 'vitest'
import {
  captureContext,
  createError,
  EmitError,
  instrumentFetch,
  JSONTransport,
  LogLevelEnum,
  runWithContext,
  sample,
  startRequest,
} from '../index.js'
import { createTestEmitter } from '../test-utils.js'

const start = (emit: ReturnType<typeof createTestEmitter>['emit'], requestId = 'r') =>
  startRequest(emit, { method: 'GET', url: '/a', requestId })

describe('logger.set()', () => {
  test('goes to the entry that ends the request, merged', () => {
    const { emit, transport } = createTestEmitter()
    const request = start(emit)
    expect(request.logger.set({ user: { id: 1 }, list: [1] })).toBe(true)
    request.logger.child({ module: 'cart' }).set({ user: { plan: 'pro' }, list: [2] })
    request.run(() => runWithContext({ job: 1 }, () => emit.set({ nested: true })))
    request.logger.set((fields) => ({ count: Number(fields.count ?? 0) + 1, status: 999 }))
    request.logger.info('other')
    request.complete(200)

    const [, other, completed] = transport.entries
    expect(other.context).toEqual({ requestId: 'r', method: 'GET', path: '/a' })
    expect(completed.context).toEqual({
      requestId: 'r',
      method: 'GET',
      path: '/a',
      user: { id: 1, plan: 'pro' },
      list: [2],
      nested: true,
      count: 1,
      status: 200,
      durationMs: expect.any(Number),
    })
  })

  test('is part of failed and aborted requests', () => {
    const { emit, transport } = createTestEmitter()
    for (const finish of ['fail', 'abort'] as const) {
      const request = start(emit)
      request.logger.set({ step: 'pay' })
      request[finish](new Error('x'))
    }
    const ends = transport.entries.filter((entry) => entry.message !== 'request-start')
    expect(ends.map((entry) => [entry.message, entry.context?.step])).toEqual([
      ['request-failed', 'pay'],
      ['request-aborted', 'pay'],
    ])
  })

  test('returns false outside a request and after it ended', () => {
    const { emit } = createTestEmitter()
    expect(emit.set({ a: 1 })).toBe(false)
    for (const finish of ['complete', 'fail', 'abort'] as const) {
      const request = start(emit)
      expect(request.logger.set({ a: 1 })).toBe(true)
      request[finish](500)
      expect(request.logger.set({ a: 1 })).toBe(false)
    }
  })

  test('requests do not share fields', () => {
    const { emit, transport } = createTestEmitter()
    const [a, b] = [start(emit, 'a'), start(emit, 'b')]
    a.run(() => emit.set({ from: 'a' }))
    b.complete(200)
    a.complete(200)
    const ends = transport.entries.filter((entry) => entry.message === 'request-complete')
    expect(ends.map((entry) => [entry.context?.requestId, entry.context?.from])).toEqual([
      ['b', undefined],
      ['a', 'a'],
    ])
  })
})

describe('event streams', () => {
  const request = new Request('http://x/chat', { headers: { 'x-request-id': 'r' } })
  const headers = { 'content-type': 'text/event-stream' }

  function serve(body: ReadableStream<Uint8Array>) {
    const { emit, transport } = createTestEmitter()
    const waiting: Promise<unknown>[] = []
    const handler = instrumentFetch(
      async (_req: Request, _env: unknown, _ctx: unknown) =>
        new Response(body, { status: 201, headers }),
      { logger: emit },
    )
    const ctx = { waitUntil: (promise: Promise<unknown>) => void waiting.push(promise) }
    const last = () => transport.entries.at(-1)
    return { emit, transport, waiting, last, response: handler(request, {}, ctx) }
  }

  test('the request ends with its stream, and the logger is flushed then', async () => {
    let send: ReadableStreamDefaultController<Uint8Array> | undefined
    const { emit, transport, waiting, last, response } = serve(
      new ReadableStream({
        start: (controller) => {
          send = controller
        },
      }),
    )
    const res = await response
    expect(res.status).toBe(201)
    expect(res.headers.get('x-request-id')).toBe('r')
    expect(last()?.message).toBe('request-start')
    expect(waiting).toHaveLength(1)

    send?.enqueue(new TextEncoder().encode('data: 1\n\n'))
    send?.close()
    expect(await res.text()).toBe('data: 1\n\n')
    await waiting[0]
    expect(last()).toMatchObject({ message: 'request-complete', context: { status: 201 } })
    expect(transport.flushCalls).toBe(1)
    expect(emit.set({})).toBe(false)
  })

  test('a client that leaves cancels the source and aborts the request', async () => {
    let cancelled: unknown
    const { last, response } = serve(
      new ReadableStream({
        pull: (controller) => controller.enqueue(new Uint8Array(1)),
        cancel: (reason) => {
          cancelled = reason
        },
      }),
    )
    const reader = (await response).body?.getReader()
    await reader?.read()
    await reader?.cancel('gone')
    expect(cancelled).toBe('gone')
    expect(last()?.message).toBe('request-aborted')
  })

  test('a stream that breaks fails the request', async () => {
    const boom = new Error('boom')
    const { last, response } = serve(
      new ReadableStream({
        pull: (controller) => controller.error(boom),
      }),
    )
    await expect((await response).text()).rejects.toThrow('boom')
    expect(last()).toMatchObject({ message: 'request-failed', error: boom })
  })

  test('other responses end at once, are not copied and do not flush', async () => {
    const { emit, transport } = createTestEmitter()
    const original = new Response('ok')
    const waitUntil = () => expect.unreachable()
    const handler = instrumentFetch((_r: Request, _c: unknown) => original, { logger: emit })
    expect(await handler(request, { waitUntil })).toBe(original)
    expect(transport.entries.at(-1)?.message).toBe('request-complete')
    expect(transport.flushCalls).toBe(0)
  })
})

describe('createError', () => {
  test('its details reach the log', () => {
    const cause = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })
    const err = createError({
      message: 'Payment failed',
      code: 'PAYMENT_DOWN',
      status: 502,
      why: 'No route to the bank',
      fix: 'Retry later',
      link: 'https://example.com/runbook',
      cause,
    })
    expect(err).toBeInstanceOf(EmitError)
    expect(err.stack).toContain('Payment failed')

    const lines: string[] = []
    const { emit } = createTestEmitter()
    emit.addTransport(new JSONTransport({ write: (line) => lines.push(line) }))
    emit.error('checkout', { err })
    expect(JSON.parse(lines[0]).error).toEqual({
      name: 'EmitError',
      message: 'Payment failed',
      code: 'PAYMENT_DOWN',
      status: 502,
      why: 'No route to the bank',
      fix: 'Retry later',
      link: 'https://example.com/runbook',
      stack: expect.any(String),
      cause: { name: 'Error', message: 'refused', code: 'ECONNREFUSED', stack: expect.any(String) },
    })
  })

  test('only the details given are set', () => {
    expect(Object.keys(createError({ message: 'x' })).sort()).toEqual(['name'])
    expect('cause' in createError({ message: 'x' })).toBe(false)
  })
})

test('sample() never drops what keep() selects', () => {
  const { emit, transport } = createTestEmitter()
  emit.addPlugin(
    sample({
      rate: 0,
      levels: [LogLevelEnum.INFO],
      keep: (entry) => Number(entry.context?.durationMs) > 1000,
    }),
  )
  emit.info('fast', { durationMs: 5 })
  emit.info('slow', { durationMs: 5000 })
  emit.error('failed')
  expect(transport.entries.map((entry) => entry.message)).toEqual(['slow', 'failed'])
})

test('HEAD ends an event stream at once and cancels it', async () => {
  const { emit, transport } = createTestEmitter()
  let cancelled = false
  const body = new ReadableStream({
    cancel: () => {
      cancelled = true
    },
  })
  const handler = instrumentFetch(
    (_request: Request) => new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    { logger: emit },
  )
  const response = await handler(new Request('http://x/sse', { method: 'HEAD' }))
  expect(transport.entries.map((e) => e.message)).toEqual(['request-start', 'request-complete'])
  expect(cancelled).toBe(true)
  expect(response.body).toBeNull()
  expect(response.headers.get('content-type')).toBe('text/event-stream')
})

test('what a stream reports while it is cancelled is part of the request', async () => {
  const { emit, transport } = createTestEmitter()
  const serve = (cancel: () => Promise<void>) =>
    instrumentFetch(
      (_request: Request) => {
        const inContext = captureContext()
        return new Response(new ReadableStream({ cancel: () => inContext(cancel) }), {
          headers: { 'content-type': 'text/event-stream' },
        })
      },
      { logger: emit },
    )(new Request('http://x/sse'))
  const last = () => transport.entries.at(-1)

  await (
    await serve(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      emit.set({ tokens: 7 })
    })
  ).body?.cancel()
  expect(last()).toMatchObject({ message: 'request-aborted', context: { tokens: 7 } })

  transport.clear()
  const failing = await serve(() => Promise.reject(new Error('no')))
  await expect(failing.body?.cancel()).rejects.toThrow('no')
  expect(last()?.message).toBe('request-aborted')

  transport.clear()
  void (await serve(() => new Promise(() => {}))).body?.cancel()
  await vi.waitFor(() => expect(last()?.message).toBe('request-aborted'), 3000)
})
