import { Elysia } from 'elysia'
import { describe, expect, it } from 'vitest'
import { loggerPlugin } from '../elysia.js'
import { eventStream, setup, work } from './helpers.js'

class Conflict extends Error {
  status = 409
}

function createApp() {
  const context = setup()
  const { emit } = context
  const app = new Elysia()
    .use(loggerPlugin({ logger: emit }))
    .onError(({ error }) => {
      if (error instanceof RangeError) return new Response('handled', { status: 400 })
    })
    .get('/orders', async ({ logger, requestId }) => {
      logger.info('from context')
      return work(emit, requestId)
    })
    .get('/boom', () => {
      throw new Error('boom')
    })
    .get('/range', () => {
      throw new RangeError('range')
    })
    .get('/conflict', () => {
      throw new Conflict('conflict')
    })
    .get('/redirect', ({ redirect }) => redirect('http://localhost/orders'))
    .get('/stream', () => eventStream(['1', '2']))
  const get = (path: string, id = 'r1') =>
    app.handle(new Request(`http://localhost${path}`, { headers: { 'x-request-id': id } }))
  return { ...context, get }
}

describe('loggerPlugin for Elysia', () => {
  it('gives the handler a typed logger and an async context', async () => {
    const { get, entry, messages } = createApp()
    const response = await get('/orders')
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'from context', 'work', 'request-complete'])
    expect(entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
    expect(entry('request-complete').context).toMatchObject({ name: 'r1', status: 200 })
  })

  it('does not mix concurrent requests', async () => {
    const { get, transport } = createApp()
    await Promise.all(['a', 'b', 'c'].map((id) => get('/orders', id)))
    const entries = transport.entries.filter((e) => e.message === 'work')
    expect(entries).toHaveLength(3)
    for (const { context } of entries) expect(context?.name).toBe(context?.requestId)
  })

  it('logs an unexpected error once', async () => {
    const { get, entry, messages } = createApp()
    const response = await get('/boom')
    expect(response.status).toBe(500)
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entry('request-failed').error).toMatchObject({ message: 'boom' })
  })

  it.each([
    ['/range', 400],
    ['/conflict', 409],
    ['/missing', 404],
    ['/redirect', 302],
  ])('completes %s with %i', async (path, status) => {
    const { get, entry, messages } = createApp()
    expect((await get(path)).status).toBe(status)
    expect(messages()).toEqual(['request-start', 'request-complete'])
    expect(entry('request-complete').context).toMatchObject({ status })
  })

  it('ends an event stream when its body ends', async () => {
    const { get, messages } = createApp()
    const response = await get('/stream')
    expect(messages()).toEqual(['request-start'])
    await response.text()
    expect(messages()).toEqual(['request-start', 'request-complete'])
  })

  it('works inside another plugin', async () => {
    const { emit, messages } = setup()
    const plugin = new Elysia({ name: 'logger' }).use(loggerPlugin({ logger: emit }))
    const app = new Elysia().use(plugin).get('/', ({ requestId }) => requestId)
    await app.handle(new Request('http://localhost/'))
    expect(messages()).toEqual(['request-start', 'request-complete'])
  })

  it('rejects `aot: false`, where Elysia ignores wrap()', () => {
    const { emit } = setup()
    const app = new Elysia({ aot: false })
    expect(() => app.use(loggerPlugin({ logger: emit }))).toThrow('aot: false')
  })
})
