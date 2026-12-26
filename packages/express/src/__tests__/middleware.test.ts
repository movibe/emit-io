import { once } from 'node:events'
import { request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { EmitIoStrategy, type LogEntry, LogLevelEnum } from 'emit-io-core'
import express, { type ErrorRequestHandler, type Express } from 'express'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { errorMiddleware, loggerMiddleware } from '../index.js'

const servers: Server[] = []

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

function setup() {
  const entries: LogEntry[] = []
  const logger = new EmitIoStrategy({
    transports: [
      { name: 'memory', minLevel: LogLevelEnum.DEBUG, log: (entry) => void entries.push(entry) },
    ],
  })
  const app = express()
  return { app, logger, entries, messages: () => entries.map((entry) => entry.message) }
}

async function listen(app: Express): Promise<string> {
  const server = app.listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const respondWith =
  (status: number): ErrorRequestHandler =>
  (_err, _req, res, _next) => {
    res.status(status).send('handled')
  }

describe('loggerMiddleware', () => {
  test('decorates the request and echoes the request id', async () => {
    const { app, logger, entries } = setup()
    app.use(loggerMiddleware({ logger }))
    app.get('/orders', (req, res) => {
      req.log_.info('handler')
      res.send(req.requestId)
    })
    const url = await listen(app)

    const res = await fetch(`${url}/orders`, { headers: { 'x-request-id': 'abc' } })

    expect(await res.text()).toBe('abc')
    expect(res.headers.get('x-request-id')).toBe('abc')
    expect(entries.find((entry) => entry.message === 'handler')?.context).toEqual({
      requestId: 'abc',
      method: 'GET',
      path: '/orders',
    })
  })

  test('replaces an unsafe request id', async () => {
    const { app, logger } = setup()
    app.use(loggerMiddleware({ logger }))
    app.get('/', (req, res) => void res.send(req.requestId))
    const url = await listen(app)

    const res = await fetch(url, { headers: { 'x-request-id': 'has spaces' } })

    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('logs start and complete, once each, with the status', async () => {
    const { app, logger, entries, messages } = setup()
    app.use(loggerMiddleware({ logger }))
    const url = await listen(app)

    await fetch(`${url}/missing`)

    await vi.waitFor(() => expect(messages()).toEqual(['request-start', 'request-complete']))
    expect(entries[1].context).toMatchObject({ status: 404, durationMs: expect.any(Number) })
  })

  test('logs the full path without the query string inside a mounted router', async () => {
    const { app, logger, entries } = setup()
    const router = express.Router()
    router.use(loggerMiddleware({ logger }))
    router.get('/items', (_req, res) => void res.send('ok'))
    app.use('/api', router)
    const url = await listen(app)

    await fetch(`${url}/api/items?token=secret`)

    expect(entries[0].context?.path).toBe('/api/items')
  })

  test('autoLog=false silences start and complete', async () => {
    const { app, logger, entries } = setup()
    app.use(loggerMiddleware({ logger, autoLog: false }))
    app.get('/', (_req, res) => void res.send('ok'))
    const url = await listen(app)

    await fetch(url)
    await sleep(20)

    expect(entries).toEqual([])
  })

  test('custom requestIdHeader, in any case', async () => {
    const { app, logger } = setup()
    app.use(loggerMiddleware({ logger, requestIdHeader: 'X-Trace-Id' }))
    app.get('/', (_req, res) => void res.send('ok'))
    const url = await listen(app)

    const res = await fetch(url, { headers: { 'x-trace-id': 'trace-1' } })

    expect(res.headers.get('x-trace-id')).toBe('trace-1')
  })

  test('keeps the context of concurrent requests apart, across a parsed body', async () => {
    const { app, logger, entries } = setup()
    app.use(loggerMiddleware({ logger, autoLog: false }))
    app.use(express.json())
    app.post('/', async (req, res) => {
      await sleep(Math.random() * 10)
      logger.info('in service', { expected: req.body.id })
      res.send('ok')
    })
    const url = await listen(app)

    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(url, {
          method: 'POST',
          headers: { 'x-request-id': `r${i}`, 'content-type': 'application/json' },
          body: JSON.stringify({ id: `r${i}` }),
        }),
      ),
    )

    expect(entries).toHaveLength(20)
    for (const { context } of entries) expect(context?.requestId).toBe(context?.expected)
  })

  test('logs request-aborted when the client disconnects', async () => {
    const { app, logger, messages } = setup()
    app.use(loggerMiddleware({ logger }))
    app.get('/', async (_req, res) => {
      await once(res, 'close')
      res.send('late')
    })
    const url = await listen(app)

    const req = httpRequest(url)
    req.on('error', () => {})
    req.end()
    await vi.waitFor(() => expect(messages()).toEqual(['request-start']))
    req.destroy()
    await vi.waitFor(() => expect(messages()).toHaveLength(2))
    await sleep(20) // the late answer must not log anything else

    expect(messages()).toEqual(['request-start', 'request-aborted'])
  })
})

describe('errorMiddleware', () => {
  test('logs the error with the final status instead of request-complete', async () => {
    const { app, logger, entries, messages } = setup()
    const error = new Error('boom')
    app.use(loggerMiddleware({ logger }))
    app.get('/', async () => {
      throw error
    })
    app.use(errorMiddleware({ logger }))
    app.use(respondWith(503))
    const url = await listen(app)

    const res = await fetch(url, { headers: { 'x-request-id': 'abc' } })

    expect(res.status).toBe(503)
    expect(await res.text()).toBe('handled')
    await vi.waitFor(() => expect(messages()).toEqual(['request-start', 'request-failed']))
    expect(entries[1]).toMatchObject({
      level: LogLevelEnum.ERROR,
      error,
      context: { requestId: 'abc', status: 503, error: 'boom' },
    })
  })

  test('passes the same error on', async () => {
    const { app, logger } = setup()
    const error = new Error('boom')
    const received = vi.fn()
    app.use(loggerMiddleware({ logger }))
    app.get('/', () => {
      throw error
    })
    app.use(errorMiddleware({ logger }))
    app.use(((err, _req, res, _next) => {
      received(err)
      res.sendStatus(500)
    }) as ErrorRequestHandler)
    const url = await listen(app)

    await fetch(url)

    expect(received.mock.calls).toEqual([[error]])
    expect(received.mock.calls[0][0]).toBe(error)
  })

  test('logs failures when autoLog is false', async () => {
    const { app, logger, messages } = setup()
    app.use(loggerMiddleware({ logger, autoLog: false }))
    app.get('/', () => {
      throw new Error('boom')
    })
    app.use(errorMiddleware({ logger }), respondWith(500))
    const url = await listen(app)

    await fetch(url)

    await vi.waitFor(() => expect(messages()).toEqual(['request-failed']))
  })

  test('logs an error raised after the response was sent', async () => {
    const { app, logger, messages } = setup()
    app.use(loggerMiddleware({ logger }))
    app.get('/', async (_req, res) => {
      res.send('ok')
      await sleep(30)
      throw new Error('too late')
    })
    app.use(errorMiddleware({ logger }))
    app.use(((_err, _req, _res, _next) => {}) as ErrorRequestHandler)
    const url = await listen(app)

    await fetch(url)

    await vi.waitFor(() =>
      expect(messages()).toEqual(['request-start', 'request-complete', 'request-failed']),
    )
  })

  test('logs a failed response that never finishes', async () => {
    const { app, logger, entries, messages } = setup()
    app.use(loggerMiddleware({ logger }))
    app.get('/', (_req, res, next) => {
      res.write('partial')
      next(new Error('mid-stream'))
    })
    app.use(errorMiddleware({ logger }))
    app.use(((_err, _req, res, _next) => {
      res.destroy()
    }) as ErrorRequestHandler)
    const url = await listen(app)

    await fetch(url)
      .then((res) => res.text())
      .catch(() => {})

    await vi.waitFor(() => expect(messages()).toEqual(['request-start', 'request-failed']))
    expect(entries[1].context?.status).toBeUndefined()
  })

  test('works for requests that never reached loggerMiddleware', async () => {
    const { app, logger, entries } = setup()
    app.use(express.json())
    app.use(loggerMiddleware({ logger }))
    app.use(errorMiddleware({ logger }), respondWith(400))
    const url = await listen(app)

    await fetch(`${url}/orders?token=secret`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    })

    await vi.waitFor(() => expect(entries).toHaveLength(1))
    expect(entries[0]).toMatchObject({
      message: 'request-failed',
      context: { method: 'POST', path: '/orders', status: 400 },
    })
  })
})
