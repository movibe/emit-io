import { createRequestHandler, data, redirect } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import {
  loggerContext,
  loggerHandleError,
  loggerMiddleware,
  requestIdContext,
} from '../react-router.js'
import { eventStream, setup, work } from './helpers.js'

type Loader = (args: any) => unknown

/** What the React Router compiler makes of an app with these resource routes and one page */
function createApp(loaders: Record<string, Loader>, onError?: () => void) {
  const context = setup()
  const { emit } = context
  const root = {
    id: 'root',
    path: '',
    module: { default: () => null, middleware: [loggerMiddleware({ logger: emit })] },
  }
  const routes: Record<string, unknown> = {
    root,
    page: {
      id: 'page',
      parentId: 'root',
      path: 'page',
      module: {
        default: () => null,
        loader: () => {
          throw new Error('page boom')
        },
      },
    },
  }
  for (const [path, loader] of Object.entries(loaders)) {
    routes[path] = { id: path, parentId: 'root', path, module: { loader } }
  }
  const handler = createRequestHandler({
    entry: {
      module: {
        default: (_: Request, status: number, headers: Headers) =>
          new Response('<html>', { status, headers }),
        handleError: loggerHandleError(onError),
      },
    },
    routes,
    assets: { entry: { imports: [], module: '' }, routes: {}, url: '', version: '' },
    assetsBuildDirectory: '',
    future: { v8_middleware: true },
    isSpaMode: false,
    prerender: [],
    publicPath: '/',
    routeDiscovery: { mode: 'initial', manifestPath: '/__manifest' },
    ssr: true,
  } as any)
  const get = (path: string, id = 'r1') =>
    handler(new Request(`http://localhost${path}`, { headers: { 'x-request-id': id } }))
  return { ...context, get }
}

describe('loggerMiddleware for React Router', () => {
  it('puts the logger in the router context and the request in the async context', async () => {
    const app = createApp({
      orders: async ({ context }) => {
        context.get(loggerContext).info('from context')
        return new Response(await work(app.emit, context.get(requestIdContext)))
      },
    })
    const response = await app.get('/orders')
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(app.messages()).toEqual(['request_start', 'from context', 'work', 'request_complete'])
    expect(app.entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
  })

  it('does not mix concurrent requests', async () => {
    const app = createApp({
      orders: async ({ context }) =>
        Response.json(await work(app.emit, context.get(requestIdContext))),
    })
    await Promise.all(['a', 'b', 'c'].map((id) => app.get('/orders', id)))
    const entries = app.transport.entries.filter((e) => e.message === 'work')
    expect(entries).toHaveLength(3)
    for (const { context } of entries) expect(context?.name).toBe(context?.requestId)
  })

  it.each(['/boom', '/page', '/page.data'])('logs the error of %s once', async (path) => {
    const onError = vi.fn<() => void>()
    const boom = () => {
      throw new Error('page boom')
    }
    const { get, entry, messages } = createApp({ boom }, onError)
    const response = await get(path)
    expect(response.status).toBe(500)
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request_start', 'request_failed'])
    expect(entry('request_failed').error).toMatchObject({ message: 'page boom' })
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a redirect', () => redirect('/orders'), 302],
    ['a Response', () => new Response('teapot', { status: 418 }), 418],
    ['data()', () => data('missing', { status: 404 }), 404],
  ])('completes %s that a loader throws', async (_, create, status) => {
    const { get, entry, messages } = createApp({
      thrown: () => {
        throw create()
      },
    })
    expect((await get('/thrown')).status).toBe(status)
    expect(messages()).toEqual(['request_start', 'request_complete'])
    expect(entry('request_complete').context).toMatchObject({ status })
  })

  it('ends an event stream when its body ends', async () => {
    const { get, messages } = createApp({ stream: () => eventStream(['1', '2']) })
    const response = await get('/stream')
    expect(messages()).toEqual(['request_start'])
    await response.text()
    expect(messages()).toEqual(['request_start', 'request_complete'])
  })
})
