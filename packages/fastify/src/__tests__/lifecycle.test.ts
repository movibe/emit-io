import { get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { EmitIoStrategy, getContext, type LogEntry, LogLevelEnum } from 'emit-io-core'
import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { type LoggerPluginOptions, loggerPlugin } from '../plugin.js'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const tick = (ms = 1) => new Promise((resolve) => setTimeout(resolve, ms))

let app: FastifyInstance
let entries: LogEntry[]
let logger: EmitIoStrategy

async function setup(options: Partial<LoggerPluginOptions> = {}) {
  entries = []
  logger = new EmitIoStrategy({
    transports: [
      { name: 'memory', minLevel: LogLevelEnum.DEBUG, log: (e: LogEntry) => void entries.push(e) },
    ],
  })
  app = Fastify()
  await app.register(loggerPlugin, { logger, ...options })
  return app
}

const find = (message: string) => entries.filter((e) => e.message === message)

afterEach(() => app.close())

describe('async context', () => {
  test('handlers run in the request context', async () => {
    await setup()
    app.get('/a', async () => {
      await tick()
      logger.info('deep')
      return getContext()
    })
    const res = await app.inject({ url: '/a', headers: { 'x-request-id': 'r1' } })
    expect(res.json()).toEqual({ requestId: 'r1', method: 'GET', path: '/a' })
    expect(find('deep')[0]?.context).toMatchObject({ requestId: 'r1', path: '/a' })
  })

  test('survives body parsing on a real server', async () => {
    await setup()
    app.post('/body', async () => getContext() ?? {})
    await app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = app.server.address() as AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}/body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'r2' },
      body: JSON.stringify({ blob: 'x'.repeat(300_000) }),
    })
    expect(await res.json()).toMatchObject({ requestId: 'r2', method: 'POST' })
  })

  test('error handlers run in the request context, also when the body is invalid', async () => {
    await setup()
    app.setErrorHandler((_err, _req, reply) => reply.code(422).send(getContext() ?? {}))
    app.post('/body', async () => 'never')
    await app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = app.server.address() as AddressInfo
    const res = await fetch(`http://127.0.0.1:${port}/body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'r3' },
      body: '{',
    })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ requestId: 'r3' })
  })

  test('onResponse hooks run in the request context', async () => {
    await setup()
    const seen: unknown[] = []
    app.addHook('onResponse', async () => void seen.push(getContext()?.requestId))
    app.post('/body', async () => {
      await tick()
      return 'ok'
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = app.server.address() as AddressInfo
    await fetch(`http://127.0.0.1:${port}/body`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-request-id': 'r4' },
      body: 'x'.repeat(300_000),
    })
    await vi.waitFor(() => expect(seen).toEqual(['r4']))
  })

  test('concurrent requests keep separate contexts', async () => {
    await setup()
    app.get('/c/:n', async (req) => {
      const { n } = req.params as { n: string }
      await tick(10 - Number(n))
      logger.info('concurrent', { n })
      return { context: getContext(), own: req.requestId }
    })
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, n) =>
        app.inject({ url: `/c/${n}`, headers: { 'x-request-id': `id-${n}` } }),
      ),
    )
    all.forEach((res, n) => {
      expect(res.json()).toEqual({
        own: `id-${n}`,
        context: { requestId: `id-${n}`, method: 'GET', path: `/c/${n}` },
      })
    })
    expect(find('concurrent')).toHaveLength(10)
    for (const { context } of find('concurrent')) {
      expect(context?.requestId).toBe(`id-${context?.n}`)
    }
  })
})

describe('entries', () => {
  test('never contain the query string', async () => {
    await setup()
    app.get('/q', async (req) => {
      req.log_.info('inside')
      throw new Error('boom')
    })
    await app.inject('/q?token=SECRET')
    await vi.waitFor(() => expect(find('request-complete')).toHaveLength(1))
    expect(entries.map((e) => e.message)).toEqual([
      'request-start',
      'inside',
      'request-failed',
      'request-complete',
    ])
    expect(JSON.stringify(entries)).not.toContain('SECRET')
    for (const { context } of entries) expect(context?.path).toBe('/q')
  })

  test('request-failed keeps the error and its stack', async () => {
    await setup({ autoLog: false })
    const error = new Error('boom')
    app.get('/', async () => {
      throw error
    })
    await app.inject('/')
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      message: 'request-failed',
      level: LogLevelEnum.ERROR,
      context: { method: 'GET', path: '/', error: 'boom' },
    })
    expect(entries[0]?.error).toBe(error)
  })

  test('are logged when an earlier onRequest hook fails before the plugin', async () => {
    entries = []
    logger = new EmitIoStrategy({
      transports: [
        {
          name: 'memory',
          minLevel: LogLevelEnum.DEBUG,
          log: (e: LogEntry) => void entries.push(e),
        },
      ],
    })
    app = Fastify()
    app.addHook('onRequest', async () => {
      throw Object.assign(new Error('denied'), { statusCode: 401 })
    })
    await app.register(loggerPlugin, { logger })
    app.get('/', async () => 'never')
    const res = await app.inject('/')
    expect(res.statusCode).toBe(401)
    await vi.waitFor(() => expect(find('request-complete')[0]?.context?.status).toBe(401))
    expect(find('request-failed')[0]?.error?.message).toBe('denied')
  })
})

describe('client disconnect', () => {
  async function disconnect() {
    app.get('/', async () => {
      await tick(80)
      return 'late'
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
    const received = new Promise<void>((resolve) => {
      app.server.once('request', () => resolve())
    })
    const req = get(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/?token=SECRET`)
    req.on('error', () => {})
    await received
    req.destroy()
  }

  test('logs request-aborted', async () => {
    await setup()
    await disconnect()
    await vi.waitFor(() => expect(find('request-aborted')).toHaveLength(1))
    await tick(120)
    expect(entries.map((e) => e.message)).toEqual(['request-start', 'request-aborted'])
    expect(find('request-aborted')[0]?.context).toMatchObject({ method: 'GET', path: '/' })
    expect(find('request-aborted')[0]?.context?.durationMs).toBeTypeOf('number')
  })

  test('logs nothing with autoLog false', async () => {
    await setup({ autoLog: false })
    await disconnect()
    await tick(120)
    expect(entries).toEqual([])
  })
})

describe('request id', () => {
  test('requestIdHeader is matched in any case', async () => {
    await setup({ requestIdHeader: 'X-Correlation-ID' })
    app.get('/', async (req) => req.requestId)
    const res = await app.inject({ url: '/', headers: { 'X-Correlation-ID': 'abc' } })
    expect(res.body).toBe('abc')
    expect(res.headers['x-correlation-id']).toBe('abc')
  })

  test('array and unsafe header values are replaced', async () => {
    await setup()
    app.get('/', async (req) => ({ id: req.requestId }))
    for (const value of [['a', 'b'], 'a b', 'x'.repeat(129)]) {
      const res = await app.inject({ url: '/', headers: { 'x-request-id': value as string } })
      expect(res.json().id).toMatch(UUID)
      expect(res.headers['x-request-id']).toBe(res.json().id)
    }
  })

  test('an array header set on the raw request never reaches requestId', async () => {
    entries = []
    logger = new EmitIoStrategy({ transports: [] })
    app = Fastify()
    app.addHook('onRequest', async (req) => {
      req.raw.headers['x-request-id'] = ['a', 'b']
    })
    await app.register(loggerPlugin, { logger })
    app.get('/', async (req) => ({ id: req.requestId }))
    expect((await app.inject('/')).json().id).toMatch(UUID)
  })
})
