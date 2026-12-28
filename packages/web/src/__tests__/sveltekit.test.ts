import { describe, expect, it, vi } from 'vitest'
import { loggerHandle, loggerHandleError } from '../sveltekit.js'
import { eventStream, setup, work } from './helpers.js'

// The contract of SvelteKit: it copies the event for every hook, keeping request and locals
function createEvent(path = '/orders', headers: Record<string, string> = {}) {
  const url = new URL(path, 'http://localhost')
  const request = new Request(url, { headers })
  return { request, url, locals: {} as App.Locals, platform: undefined as unknown }
}

const redirect = { status: 302, location: '/login' }
const teapot = { status: 418, body: { message: 'teapot' } }

describe('loggerHandle', () => {
  it('puts the logger in locals and the request in the context of the route', async () => {
    const { emit, entry, messages } = setup()
    const event = createEvent('/orders?q=1', { 'x-request-id': 'r1' })

    const response = await loggerHandle({ logger: emit })({
      event,
      resolve: async ({ locals }) => {
        locals.logger.info('from locals')
        return new Response(await work(emit, locals.requestId))
      },
    })

    expect(response.headers.get('x-request-id')).toBe('r1')
    expect(messages()).toEqual(['request_start', 'from locals', 'work', 'request_complete'])
    const request = { requestId: 'r1', method: 'GET', path: '/orders' }
    expect(entry('from locals').context).toMatchObject(request)
    expect(entry('work').context).toMatchObject(request)
    expect(entry('request_complete').context).toMatchObject({ status: 200, name: 'r1' })
  })

  it('does not mix concurrent requests', async () => {
    const { emit, transport } = setup()
    const handle = loggerHandle({ logger: emit })
    await Promise.all(
      ['a', 'b', 'c'].map((id) =>
        handle({
          event: createEvent('/', { 'x-request-id': id }),
          resolve: async () => new Response(await work(emit, id)),
        }),
      ),
    )
    const entries = transport.entries.filter((e) =>
      ['work', 'request_complete'].includes(e.message),
    )
    expect(entries).toHaveLength(6)
    for (const { context } of entries) expect(context?.name).toBe(context?.requestId)
  })

  it.each([
    [redirect, 302],
    [teapot, 418],
  ])('completes a thrown %o', async (thrown, status) => {
    const { emit, entry, messages } = setup()
    const response = loggerHandle({ logger: emit })({
      event: createEvent(),
      resolve: () => Promise.reject(thrown),
    })
    await expect(response).rejects.toBe(thrown)
    expect(messages()).toEqual(['request_start', 'request_complete'])
    expect(entry('request_complete').context).toMatchObject({ status })
  })

  it('logs an error of a later hook once, also when handleError gets it too', async () => {
    const { emit, entry, messages } = setup()
    const error = new Error('boom')
    const event = createEvent()
    const response = loggerHandle({ logger: emit })({
      event,
      resolve: () => Promise.reject(error),
    })
    await expect(response).rejects.toBe(error)
    loggerHandleError()({ error, event: { ...event }, status: 500 } as any)

    expect(messages()).toEqual(['request_start', 'request_failed'])
    expect(entry('request_failed').error).toBe(error)
  })

  it('keeps a redirect with immutable headers', async () => {
    const { emit } = setup()
    const response = await loggerHandle({ logger: emit })({
      event: createEvent('/', { 'x-request-id': 'r1' }),
      resolve: () => Response.redirect('http://localhost/login', 303),
    })
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('http://localhost/login')
    expect(response.headers.get('x-request-id')).toBe('r1')
  })

  it('ends an event stream when its body ends, and flushes through waitUntil', async () => {
    const { emit, entry, messages, transport } = setup()
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>()
    const event = { ...createEvent(), platform: { context: { waitUntil } } }
    const response = await loggerHandle({ logger: emit })({
      event,
      resolve: () => eventStream(['1', '2']),
    })
    expect(messages()).toEqual(['request_start'])
    expect(await response.text()).toBe('data: 1\n\ndata: 2\n\n')
    expect(entry('request_complete').context).toMatchObject({ status: 200 })
    await waitUntil.mock.calls[0]?.[0]
    expect(transport.flushCalls).toBe(1)
  })

  it('logs request_aborted when the client leaves an event stream', async () => {
    const { emit, messages } = setup()
    const response = await loggerHandle({ logger: emit })({
      event: createEvent(),
      resolve: () => eventStream(['1', '2', '3']),
    })
    await response.body?.cancel()
    expect(messages()).toEqual(['request_start', 'request_aborted'])
  })

  it('logs request_failed when an event stream breaks', async () => {
    const { emit, entry } = setup()
    const error = new Error('stream broke')
    const response = await loggerHandle({ logger: emit })({
      event: createEvent(),
      resolve: () => eventStream(['1'], error),
    })
    await expect(response.text()).rejects.toThrow('stream broke')
    expect(entry('request_failed').error).toBe(error)
  })

  it('gives a request that the app makes to itself the same id', async () => {
    const { emit, transport } = setup()
    const handle = loggerHandle({ logger: emit })
    await handle({
      event: createEvent('/page', { 'x-request-id': 'r1' }),
      resolve: () => handle({ event: createEvent('/api'), resolve: () => new Response('ok') }),
    })
    expect(transport.entries).toHaveLength(4)
    for (const { context } of transport.entries) expect(context?.requestId).toBe('r1')
  })

  it('uses requestIdHeader, and logs only failures with autoLog: false', async () => {
    const { emit, messages } = setup()
    const handle = loggerHandle({ logger: emit, requestIdHeader: 'x-trace', autoLog: false })
    const event = createEvent('/', { 'x-trace': 't1' })
    const response = await handle({ event, resolve: () => new Response('ok') })
    expect(response.headers.get('x-trace')).toBe('t1')
    expect(messages()).toEqual([])
    const failed = handle({ event: createEvent(), resolve: () => Promise.reject(new Error('x')) })
    await expect(failed).rejects.toThrow('x')
    expect(messages()).toEqual(['request_failed'])
  })
})

describe('loggerHandleError', () => {
  const run = async (input: object, status: number, handler?: (input: any) => any) => {
    const context = setup()
    const event = createEvent()
    let result: unknown
    await loggerHandle({ logger: context.emit })({
      event,
      resolve: async () => {
        result = await loggerHandleError(handler)({ event: { ...event }, ...input } as any)
        return new Response(null, { status })
      },
    })
    return { ...context, result }
  }
  const error = new Error('boom')

  it('logs the error of a route once, and returns what the own hook returns', async () => {
    const { entry, messages, result } = await run({ error, status: 500 }, 500, () => ({
      message: 'sorry',
    }))
    expect(result).toEqual({ message: 'sorry' })
    expect(messages()).toEqual(['request_start', 'request_failed'])
    expect(entry('request_failed').error).toBe(error)
    expect(entry('request_failed').context).toMatchObject({ status: 500 })
  })

  it('logs it as failed even if SvelteKit answers with 200, as for __data.json', async () => {
    const { messages } = await run({ error, kind: 'unknown' }, 200, async () => undefined)
    expect(messages()).toEqual(['request_start', 'request_failed'])
  })

  it.each([
    [{ error, status: 404 }, undefined],
    [{ error: { status: 418 }, kind: 'app' }, undefined],
    [{ error, kind: 'unknown' }, () => ({ status: 404 })],
  ])('ignores errors below 500: %o', async (input, handler) => {
    const { messages, entry } = await run(input, 404, handler)
    expect(messages()).toEqual(['request_start', 'request_complete'])
    expect(entry('request_complete').context).toMatchObject({ status: 404 })
  })

  it('writes to the console, as SvelteKit does, when loggerHandle did not run', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    loggerHandleError()({ error, event: createEvent() })
    expect(spy).toHaveBeenCalledWith(error)
    spy.mockRestore()
  })
})
