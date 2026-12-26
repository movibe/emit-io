import { createMiddleware } from '@tanstack/react-start'
import { describe, expect, it } from 'vitest'
import { loggerFunctionMiddleware, loggerMiddleware } from '../tanstack-start.js'
import { eventStream, setup, work } from './helpers.js'

/** Calls the middleware as TanStack Start does: next() merges the context and has the response */
async function run(
  options: Parameters<typeof loggerMiddleware>[0],
  handler: (context: any) => Response | Promise<Response>,
  handlerType: 'router' | 'serverFn' = 'router',
) {
  const middleware = createMiddleware().server(loggerMiddleware(options))
  const request = new Request('http://localhost/orders', { headers: { 'x-request-id': 'r1' } })
  const base = { request, pathname: '/orders', handlerType }
  const result: any = await middleware.options.server?.({
    ...base,
    context: undefined,
    next: async ({ context }: any) => ({ ...base, context, response: await handler(context) }),
  } as any)
  return result as { context: any; response: Response }
}

const callFunction = (context: unknown, fn: () => unknown) =>
  loggerFunctionMiddleware()({ context, next: async () => fn() })

describe('loggerMiddleware for TanStack Start', () => {
  it('passes the logger as context and runs the handler in the request context', async () => {
    const { emit, entry, messages } = setup()
    const { context, response } = await run({ logger: emit }, async ({ logger, requestId }) => {
      logger.info('from context')
      return new Response(await work(emit, requestId))
    })
    expect(context.requestId).toBe('r1')
    expect(await response.text()).toBe('r1')
    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request-start', 'from context', 'work', 'request-complete'])
    expect(entry('work').context).toMatchObject({ requestId: 'r1', path: '/orders' })
  })

  it('logs an error of a server route once', async () => {
    const { emit, entry, messages } = setup()
    const error = new Error('boom')
    await expect(run({ logger: emit }, () => Promise.reject(error))).rejects.toBe(error)
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entry('request-failed').error).toBe(error)
  })

  it('completes a thrown response', async () => {
    const { emit, entry } = setup()
    const response = new Response(null, { status: 307, headers: { location: '/' } })
    await expect(run({ logger: emit }, () => Promise.reject(response))).rejects.toBe(response)
    expect(entry('request-complete').context).toMatchObject({ status: 307 })
  })

  it('ends an event stream when its body ends', async () => {
    const { emit, messages } = setup()
    const { response } = await run({ logger: emit }, () => eventStream(['1', '2']))
    expect(messages()).toEqual(['request-start'])
    await response.text()
    expect(messages()).toEqual(['request-start', 'request-complete'])
  })
})

describe('loggerFunctionMiddleware', () => {
  const error = new Error('boom')

  it('logs the error that a call from the browser gets in a 200 response', async () => {
    const { emit, entry, messages } = setup()
    const handler = async (context: any) => {
      await callFunction(context, () => Promise.reject(error)).catch(() => {})
      return new Response('{}')
    }
    await run({ logger: emit }, handler, 'serverFn')
    expect(messages()).toEqual(['request-start', 'request-failed'])
    expect(entry('request-failed').error).toBe(error)
  })

  it.each([
    [500, 'request-failed'],
    [200, 'request-complete'],
  ])('while rendering, a page with status %i logs %s', async (status, message) => {
    const { emit, messages } = setup()
    await run({ logger: emit }, async (context) => {
      await callFunction(context, () => Promise.reject(error)).catch(() => {})
      return new Response('', { status })
    })
    expect(messages()).toEqual(['request-start', message])
  })

  it.each([
    new Response(null, { status: 307 }),
    { isNotFound: true },
  ])('ignores redirect() and notFound(), and rethrows them', async (thrown) => {
    const { emit, messages } = setup()
    const handler = async (context: any) => {
      await expect(callFunction(context, () => Promise.reject(thrown))).rejects.toBe(thrown)
      return new Response('{}')
    }
    await run({ logger: emit }, handler, 'serverFn')
    expect(messages()).toEqual(['request-start', 'request-complete'])
  })

  it('works without loggerMiddleware', async () => {
    await expect(callFunction(undefined, () => Promise.reject(error))).rejects.toBe(error)
  })
})
