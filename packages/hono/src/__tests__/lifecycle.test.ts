import { EmitIoStrategy, getContext, type LogEntry, LogLevelEnum } from 'emit-io-core'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type LoggerMiddlewareOptions, loggerMiddleware } from '../middleware.js'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

let entries: LogEntry[]
let logger: EmitIoStrategy

beforeEach(() => {
  entries = []
  logger = new EmitIoStrategy({
    transports: [
      { name: 'memory', minLevel: LogLevelEnum.DEBUG, log: (e: LogEntry) => void entries.push(e) },
    ],
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

function createApp(options: Partial<LoggerMiddlewareOptions> = {}) {
  const app = new Hono()
  app.use('*', loggerMiddleware({ logger, ...options }))
  return app
}

const messages = () => entries.map((e) => e.message)

describe('failures', () => {
  test('a thrown error is request-failed with the error when no onError exists', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}) // Hono's default handler
    const error = new Error('boom')
    const app = createApp()
    app.get('/x', () => {
      throw error
    })
    const res = await app.request('/x?token=SECRET')
    expect(res.status).toBe(500)
    expect(res.headers.get('x-request-id')).toMatch(UUID)
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entries[1]).toMatchObject({
      level: LogLevelEnum.ERROR,
      context: { method: 'GET', path: '/x', status: 500, error: 'boom' },
    })
    expect(entries[1]?.error).toBe(error)
    expect(JSON.stringify(entries)).not.toContain('SECRET')
  })

  test('uses the status chosen by onError and logs with autoLog false', async () => {
    const app = createApp({ autoLog: false })
    app.get('/', () => {
      throw new Error('boom')
    })
    app.onError((_err, c) => c.text('later', 503))
    await app.request('/')
    expect(messages()).toEqual(['request-failed'])
    expect(entries[0]?.context?.status).toBe(503)
  })

  test('an error that onError maps below 500 is request-complete', async () => {
    const app = createApp()
    app.get('/', () => {
      throw new Error('invalid')
    })
    app.onError((_err, c) => c.text('bad', 400))
    await app.request('/')
    expect(messages()).toEqual(['request-start', 'request-complete'])
    expect(entries[1]?.context?.status).toBe(400)
  })

  test('HTTPException is a failure only from 500', async () => {
    const app = createApp({ autoLog: true })
    app.get('/:status', (c) => {
      throw new HTTPException(Number(c.req.param('status')) as 401, { message: 'nope' })
    })
    expect((await app.request('/401')).status).toBe(401)
    expect((await app.request('/502')).status).toBe(502)
    expect(messages()).toEqual([
      'request-start',
      'request-complete',
      'request-start',
      'request-failed',
    ])
    expect(entries[1]?.context?.status).toBe(401)
    expect(entries[3]?.context).toMatchObject({ status: 502, error: 'nope' })
  })

  test('an error in a mounted sub-app is logged once', async () => {
    const sub = new Hono()
    sub.get('/x', () => {
      throw new Error('sub')
    })
    sub.onError((_err, c) => c.text('sub handled', 500))
    const app = createApp()
    app.route('/sub', sub)
    await app.request('/sub/x')
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entries[1]?.error?.message).toBe('sub')
  })

  test('a failing onError is logged and still propagates', async () => {
    const app = createApp()
    app.get('/', () => {
      throw new Error('first')
    })
    app.onError(() => {
      throw new Error('second')
    })
    await expect((async () => app.request('/'))()).rejects.toThrow('second')
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entries[1]?.error?.message).toBe('second')
  })

  test('a 5xx response without an error is request-complete', async () => {
    const app = createApp()
    app.get('/', (c) => c.text('down', 503))
    await app.request('/')
    expect(messages()).toEqual(['request-start', 'request-complete'])
    expect(entries[1]?.context?.status).toBe(503)
  })
})

describe('request id', () => {
  test('is set on responses the handler builds itself', async () => {
    const app = createApp()
    app.get('/raw', () => new Response('raw'))
    app.get('/redirect', () => Response.redirect('http://localhost/raw', 302))
    app.get('/own', () => new Response('own', { headers: { 'x-request-id': 'upstream' } }))
    const headers = { 'x-request-id': 'r1' }
    expect((await app.request('/raw', { headers })).headers.get('x-request-id')).toBe('r1')
    const redirect = await app.request('/redirect', { headers })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('http://localhost/raw')
    expect(redirect.headers.get('x-request-id')).toBe('r1')
    expect((await app.request('/own', { headers })).headers.get('x-request-id')).toBe('upstream')
  })

  test('matches the header in any case and replaces unsafe values', async () => {
    const app = createApp({ requestIdHeader: 'X-Trace-ID' })
    app.get('/', (c) => c.text(c.get('requestId' as never) as string))
    const ok = await app.request('/', { headers: { 'x-trace-id': 'abc' } })
    expect(await ok.text()).toBe('abc')
    const unsafe = await app.request('/', { headers: { 'x-trace-id': 'a b' } })
    expect(await unsafe.text()).toMatch(UUID)
  })
})

test('concurrent requests keep separate contexts', async () => {
  const app = createApp()
  app.get('/c/:n', async (c) => {
    const n = c.req.param('n')
    await new Promise((resolve) => setTimeout(resolve, 10 - Number(n)))
    logger.info('concurrent', { n })
    return c.json(getContext())
  })
  const all = await Promise.all(
    Array.from({ length: 10 }, async (_, n) => {
      const res = await app.request(`/c/${n}`, { headers: { 'x-request-id': `id-${n}` } })
      return res.json()
    }),
  )
  all.forEach((context, n) => {
    expect(context).toEqual({ requestId: `id-${n}`, method: 'GET', path: `/c/${n}` })
  })
  const logged = entries.filter((e) => e.message === 'concurrent')
  expect(logged).toHaveLength(10)
  for (const { context } of logged) expect(context?.requestId).toBe(`id-${context?.n}`)
})
