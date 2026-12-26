import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { H3, HTTPError, redirect } from 'h3'
import { createApp, createError, eventHandler, sendRedirect, toNodeListener } from 'h3-v1'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loggerPlugin } from '../nitro.js'
import { eventStream, setup, work } from './helpers.js'

const headers = { 'x-request-id': 'r1' }

describe('loggerPlugin for Nitro 2 (h3 v1)', () => {
  let server: Server | undefined
  afterEach(() => {
    server?.close()
    vi.restoreAllMocks()
  })

  async function serve() {
    const context = setup()
    const { emit } = context
    const h3App = createApp({ onError: () => {} })
    h3App.use(
      '/orders',
      eventHandler(async (event) => {
        event.context.logger.info('from context')
        return work(emit, event.context.requestId)
      }),
    )
    h3App.use(
      '/boom',
      eventHandler(() => {
        throw new Error('boom')
      }),
    )
    h3App.use(
      '/teapot',
      eventHandler(() => {
        throw createError({ statusCode: 418 })
      }),
    )
    h3App.use(
      '/redirect',
      eventHandler((event) => sendRedirect(event, '/orders')),
    )
    h3App.use(
      '/stream',
      eventHandler(() => eventStream(['1', '2'])),
    )
    h3App.use(
      '/endless',
      eventHandler(() => new Response(new ReadableStream({ start: (c) => c.enqueue('x') }))),
    )
    loggerPlugin({ logger: emit })({ h3App })
    server = createServer(toNodeListener(h3App))
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    const get = (path: string, init?: RequestInit) =>
      fetch(`http://127.0.0.1:${port}${path}`, { headers, redirect: 'manual', ...init })
    return { ...context, get }
  }

  it('puts the logger in event.context and runs the handler in the request context', async () => {
    const { get, entry, messages } = await serve()
    const response = await get('/orders')
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    await vi.waitFor(() => entry('request-complete'))
    expect(messages()).toEqual(['request-start', 'from context', 'work', 'request-complete'])
    expect(entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
  })

  it('logs the original error once', async () => {
    // h3 writes the error to the console too
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { get, entry, messages } = await serve()
    const response = await get('/boom')
    expect(response.status).toBe(500)
    expect(response.headers.get('x-request-id')).toBe('r1')
    await vi.waitFor(() => entry('request-failed'))
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entry('request-failed').error).toMatchObject({ message: 'boom' })
  })

  it.each([
    ['/teapot', 418],
    ['/redirect', 302],
    ['/missing', 404],
    ['/stream', 200],
  ])('completes %s with %i', async (path, status) => {
    const { get, entry, messages } = await serve()
    const response = await get(path)
    expect(response.status).toBe(status)
    await response.text()
    await vi.waitFor(() => entry('request-complete'))
    expect(messages()).toEqual(['request-start', 'request-complete'])
    expect(entry('request-complete').context).toMatchObject({ status })
  })

  it('logs request-aborted when the client leaves', async () => {
    const { get, entry, messages } = await serve()
    const controller = new AbortController()
    await get('/endless', { signal: controller.signal })
    controller.abort()
    await vi.waitFor(() => entry('request-aborted'))
    expect(messages()).toEqual(['request-start', 'request-aborted'])
  })
})

describe('loggerPlugin for Nitro 3 (h3 v2)', () => {
  function createNitro() {
    const context = setup()
    const { emit } = context
    const onError = vi.fn<() => void>()
    const h3 = new H3({ onError, silent: true })
      .get('/orders', async (event) => {
        event.context.logger.info('from context')
        return work(emit, event.context.requestId)
      })
      .get('/boom', () => {
        throw new Error('boom')
      })
      .get('/teapot', () => {
        throw new HTTPError({ status: 418 })
      })
      .get('/unavailable', () => {
        throw new HTTPError({ status: 503, message: 'busy' })
      })
      .get('/redirect', () => redirect('/orders'))
      .get('/stream', () => eventStream(['1', '2']))
      .get('/json', () => ({ ok: true }))
    const nitroApp = { h3, fetch: (request: Request) => h3.fetch(request) }
    loggerPlugin({ logger: emit })(nitroApp)
    const get = async (path: string, extra = {}) =>
      nitroApp.fetch(new Request(`http://localhost${path}`, { headers: { ...headers, ...extra } }))
    return { ...context, get, onError }
  }

  it('puts the logger in event.context and runs the handler in the request context', async () => {
    const { get, entry, messages } = createNitro()
    const response = await get('/orders')
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'from context', 'work', 'request-complete'])
    expect(entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
  })

  it('logs the original error once and still calls the onError of Nitro', async () => {
    const { get, entry, messages, onError } = createNitro()
    const response = await get('/boom')
    expect(response.status).toBe(500)
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entry('request-failed').error).toMatchObject({ name: 'Error', message: 'boom' })
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('logs an HTTPError of 500 or more as failed', async () => {
    const { get, entry } = createNitro()
    expect((await get('/unavailable')).status).toBe(503)
    expect(entry('request-failed').context).toMatchObject({ status: 503, error: 'busy' })
  })

  it.each([
    ['/teapot', 418],
    ['/redirect', 302],
    ['/missing', 404],
    ['/json', 200],
  ])('completes %s with %i', async (path, status) => {
    const { get, entry, messages } = createNitro()
    const response = await get(path)
    expect(response.status).toBe(status)
    // h3 shares frozen headers between JSON responses
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'request-complete'])
    expect(entry('request-complete').context).toMatchObject({ status })
  })

  it('ends an event stream when its body ends', async () => {
    const { get, messages } = createNitro()
    const response = await get('/stream')
    expect(messages()).toEqual(['request-start'])
    await response.text()
    expect(messages()).toEqual(['request-start', 'request-complete'])
  })

  it('leaves WebSocket upgrades alone', async () => {
    const { get, messages } = createNitro()
    await get('/json', { upgrade: 'websocket' })
    expect(messages()).toEqual([])
  })
})
