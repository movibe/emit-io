import { describe, expect, it } from 'vitest'
import { loggerMiddleware } from '../astro.js'
import { setup, work } from './helpers.js'

function createContext(path = '/orders', headers: Record<string, string> = {}) {
  const request = new Request(new URL(path, 'http://localhost'), { headers })
  return { request, locals: {} as App.Locals, isPrerendered: false }
}

describe('loggerMiddleware for Astro', () => {
  it('puts the logger in locals and the request in the context of the page', async () => {
    const { emit, entry, messages } = setup()
    const context = createContext('/orders', { 'x-request-id': 'r1' })
    const response = await loggerMiddleware({ logger: emit })(context, async () => {
      context.locals.logger.info('from locals')
      return new Response(await work(emit, context.locals.requestId))
    })
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request_start', 'from locals', 'work', 'request_complete'])
    expect(entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
  })

  it('logs an error once when Astro runs the middleware again for 500.astro', async () => {
    const { emit, entry, messages } = setup()
    const onRequest = loggerMiddleware({ logger: emit })
    const context = createContext('/', { 'x-request-id': 'r1' })
    const error = new Error('boom')
    await expect(onRequest(context, () => Promise.reject(error))).rejects.toBe(error)

    const errorPage = { ...context, locals: {} as App.Locals }
    const response = await onRequest(errorPage, async () => {
      emit.info('error page')
      return new Response(errorPage.locals.requestId, { status: 500 })
    })
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request_start', 'request_failed', 'error page'])
    expect(entry('request_failed').error).toBe(error)
    expect(entry('error page').context).toMatchObject({ requestId: 'r1' })
  })

  it('logs a rewrite, which has a new request and the same locals, once', async () => {
    const { emit, entry, messages } = setup()
    const onRequest = loggerMiddleware({ logger: emit })
    const context = createContext('/old')
    await onRequest(context, () =>
      onRequest({ ...context, request: new Request('http://localhost/new') }, async () => {
        return new Response('ok')
      }),
    )
    expect(messages()).toEqual(['request_start', 'request_complete'])
    expect(entry('request_complete').context).toMatchObject({ path: '/old' })
  })

  it('does not log pages rendered at build time', async () => {
    const { emit, messages } = setup()
    const context = { ...createContext(), isPrerendered: true }
    await loggerMiddleware({ logger: emit })(context, async () => new Response('ok'))
    expect(context.locals.logger).toBeDefined()
    expect(messages()).toEqual([])
  })
})
