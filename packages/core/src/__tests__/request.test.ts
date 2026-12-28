import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { getContext, instrumentFetch, startRequest } from '../index.js'
import { createTestEmitter } from '../test-utils.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('startRequest', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  test('logs the lifecycle on a child logger', () => {
    const { emit, transport } = createTestEmitter()
    const req = startRequest(emit, { method: 'GET', url: '/a?token=s#f', requestId: 'req-1' })
    vi.setSystemTime(12)
    req.complete(201)

    const base = { requestId: 'req-1', method: 'GET', path: '/a' }
    expect(req).toMatchObject({ requestId: 'req-1', path: '/a' })
    expect(transport.entries.map((e) => [e.message, e.context])).toEqual([
      ['request_start', base],
      ['request_complete', { ...base, status: 201, durationMs: 12 }],
    ])
  })

  test('fail keeps the error and its stack', () => {
    const { emit, transport } = createTestEmitter()
    const err = new Error('boom')
    startRequest(emit, { method: 'GET', url: '/a', requestId: 'r', autoLog: false }).fail(err, 502)

    expect(transport.entries).toHaveLength(1)
    expect(transport.entries[0]).toMatchObject({ message: 'request_failed', error: err })
    expect(transport.entries[0].context).toEqual({
      requestId: 'r',
      method: 'GET',
      path: '/a',
      status: 502,
      durationMs: 0,
      error: 'boom',
    })
  })

  test('autoLog: false silences start and complete', () => {
    const { emit, transport } = createTestEmitter()
    startRequest(emit, { method: 'GET', url: '/a', autoLog: false }).complete(200)
    expect(transport.entries).toEqual([])
  })

  test.each([
    ['text', 'text'],
    [undefined, 'undefined'],
    [null, 'null'],
    [Symbol('s'), 'Symbol(s)'],
    [{ message: 'like an error' }, 'like an error'],
    [Object.create(null), '[object Object]'],
  ])('fail tolerates a thrown %s', (thrown, message) => {
    const { emit, transport } = createTestEmitter()
    startRequest(emit, { method: 'GET', url: '/', autoLog: false }).fail(thrown)
    expect(transport.entries[0].context).toMatchObject({ error: message, err: thrown })
  })

  test('run propagates the context across awaits', async () => {
    const { emit, transport } = createTestEmitter()
    const req = startRequest(emit, { method: 'PUT', url: '/x', requestId: 'r', autoLog: false })
    const context = await req.run(async () => {
      await Promise.resolve()
      emit.info('inside')
      return getContext()
    })
    expect(context).toEqual({ requestId: 'r', method: 'PUT', path: '/x' })
    expect(transport.entries[0].context).toEqual(context)
  })

  test.each([
    ['/a/b', '/a/b'],
    ['/a?x=1', '/a'],
    ['/a#x?y', '/a'],
    ['https://user:pw@h.com:80/a/b?x=1#y', '/a/b'],
    ['https://h.com', '/'],
    ['https://h.com?x=1', '/'],
    ['', '/'],
    ['*', '*'],
    ['//double/slash?x', '//double/slash'],
    ['/go/https://other.com/x', '/go/https://other.com/x'],
  ])('path of %s is %s', (url, path) => {
    const { emit } = createTestEmitter()
    expect(startRequest(emit, { method: 'GET', url }).path).toBe(path)
  })

  test('accepts only safe incoming ids', () => {
    const { emit } = createTestEmitter()
    const idOf = (requestId: unknown) =>
      startRequest(emit, { method: 'GET', url: '/', requestId }).requestId

    for (const id of ['a', 'Az09._:/+=@-', 'x'.repeat(128)]) expect(idOf(id)).toBe(id)
    for (const id of ['', 'x'.repeat(129), 'a b', 'a\n', 'é', '<x>', ['a'], 1, null, undefined]) {
      expect(idOf(id)).toMatch(UUID)
    }
  })

  test('generates unique ids without crypto', () => {
    vi.stubGlobal('crypto', undefined)
    const { emit } = createTestEmitter()
    const ids = Array.from(
      { length: 50 },
      () => startRequest(emit, { method: 'GET', url: '/' }).requestId,
    )
    expect(new Set(ids).size).toBe(50)
    for (const id of ids) expect(id).toMatch(UUID)
  })
})

describe('instrumentFetch', () => {
  const request = (path = '/p?q=1', headers: Record<string, string> = {}) =>
    new Request(`https://h.com${path}`, { headers })

  test('sets the header, logs, and passes this and extra arguments', async () => {
    const { emit, transport } = createTestEmitter()
    const app = {
      greeting: 'hi',
      fetch: instrumentFetch(
        async function (this: unknown, _req: Request, env: { N: number }) {
          emit.info('inside')
          return new Response(`${(this as { greeting: string }).greeting}${env.N}`, { status: 202 })
        },
        { logger: emit },
      ),
    }
    const res = await app.fetch(request('/p?q=1', { 'x-request-id': 'r1' }), { N: 1 })

    expect(await res.text()).toBe('hi1')
    expect(res.headers.get('x-request-id')).toBe('r1')
    expect(transport.entries.map((e) => e.message)).toEqual([
      'request_start',
      'inside',
      'request_complete',
    ])
    expect(transport.entries[1].context).toMatchObject({ requestId: 'r1', path: '/p' })
    expect(transport.entries[2].context).toMatchObject({ status: 202 })
  })

  test('sets the header on responses with immutable headers', async () => {
    const { emit } = createTestEmitter()
    const handler = instrumentFetch(() => Response.redirect('https://h.com/next', 307), {
      logger: emit,
      requestIdHeader: 'x-trace',
    })
    const res = await handler(request('/', { 'x-trace': 't1' }))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://h.com/next')
    expect(res.headers.get('x-trace')).toBe('t1')
  })

  test('delivers a response that cannot be copied', async () => {
    const { emit } = createTestEmitter()
    const error = Response.error()
    expect(await instrumentFetch(() => error, { logger: emit })(request())).toBe(error)
  })

  test('delivers undefined, which Bun handlers return after an upgrade', async () => {
    const { emit } = createTestEmitter()
    expect(await instrumentFetch(() => undefined, { logger: emit })(request())).toBeUndefined()
  })

  test.each([
    [
      'throws',
      () => {
        throw new Error('boom')
      },
    ],
    ['rejects', () => Promise.reject(new Error('boom'))],
  ])('logs and rethrows when the handler %s', async (_kind, handler) => {
    const { emit, transport } = createTestEmitter()
    const wrapped = instrumentFetch(handler as unknown as () => Response, {
      logger: emit,
      autoLog: false,
    })
    await expect(wrapped(request())).rejects.toThrow('boom')
    expect(transport.entries).toHaveLength(1)
    expect(transport.entries[0].context).toMatchObject({ status: 500, error: 'boom' })
    expect(transport.entries[0].error?.stack).toContain('boom')
  })
})
