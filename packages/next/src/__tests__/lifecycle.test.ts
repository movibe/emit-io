import { EmitIoStrategy, getContext, type LogEntry, LogLevelEnum } from 'emit-io-core'
import { notFound, redirect } from 'next/navigation.js'
import { NextRequest, NextResponse } from 'next/server.js'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createOnRequestError, instrumentRoute, withLogger } from '../index.js'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

let entries: LogEntry[]
let logger: EmitIoStrategy
const flush = vi.fn()

beforeEach(() => {
  entries = []
  flush.mockReset()
  logger = new EmitIoStrategy({
    transports: [
      {
        name: 'memory',
        minLevel: LogLevelEnum.DEBUG,
        log: (e: LogEntry) => void entries.push(e),
        flush,
      },
    ],
  })
})

const request = (path: string, init?: { method?: string; headers?: Record<string, string> }) =>
  new NextRequest(new URL(path, 'http://localhost'), init)
const routeContext = { params: Promise.resolve({}) }

async function thrownBy(fn: () => unknown): Promise<unknown> {
  try {
    await fn()
  } catch (err) {
    return err
  }
  throw new Error('expected a throw')
}

describe('instrumentRoute', () => {
  test('route-failed keeps the error, method, path and request id', async () => {
    const error = new Error('boom')
    const route = instrumentRoute(
      () => {
        throw error
      },
      { logger },
    )
    const req = request('/api/x?token=SECRET', {
      method: 'POST',
      headers: { 'x-request-id': 'r1' },
    })
    expect(await thrownBy(() => route(req, routeContext))).toBe(error)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      message: 'route-failed',
      level: LogLevelEnum.ERROR,
      context: { requestId: 'r1', method: 'POST', path: '/api/x', status: 500, error: 'boom' },
    })
    expect(entries[0]?.error).toBe(error)
    expect(JSON.stringify(entries)).not.toContain('SECRET')
  })

  test.each([
    ['redirect()', () => redirect('/login;a=b'), 307],
    ['notFound()', () => notFound(), 404],
    [
      'notFound() in Next 14',
      () => {
        throw Object.assign(new Error('NEXT_NOT_FOUND'), { digest: 'NEXT_NOT_FOUND' })
      },
      404,
    ],
    [
      'permanentRedirect()',
      () => {
        throw Object.assign(new Error('x'), { digest: 'NEXT_REDIRECT;replace;/a;308;' })
      },
      308,
    ],
  ])('%s is handled, not failed, and is rethrown', async (_name, handler, status) => {
    const thrown = await thrownBy(() =>
      instrumentRoute(handler as () => never, { logger })(request('/r'), routeContext),
    )
    expect(typeof (thrown as { digest?: unknown }).digest).toBe('string')
    expect(entries.map((e) => e.message)).toEqual(['route-handled'])
    expect(entries[0]?.context).toMatchObject({ method: 'GET', path: '/r', status })
  })

  test('errors with any other digest are failures', async () => {
    const route = instrumentRoute(
      () => {
        throw Object.assign(new Error('boom'), { digest: '1234' })
      },
      { logger },
    )
    await thrownBy(() => route(request('/'), routeContext))
    expect(entries.map((e) => e.message)).toEqual(['route-failed'])
  })

  test('concurrent requests keep separate contexts', async () => {
    const route = instrumentRoute(
      async (req) => {
        const n = req.nextUrl.pathname.slice(1)
        await new Promise((resolve) => setTimeout(resolve, 10 - Number(n)))
        logger.info('concurrent', { n })
        return Response.json(getContext())
      },
      { logger },
    )
    const all = await Promise.all(
      Array.from({ length: 10 }, async (_, n) => {
        const req = request(`/${n}`, { headers: { 'x-request-id': `id-${n}` } })
        return (await route(req, routeContext)).json()
      }),
    )
    all.forEach((context, n) => {
      expect(context).toEqual({ requestId: `id-${n}`, method: 'GET', path: `/${n}` })
    })
    for (const { context } of entries.filter((e) => e.message === 'concurrent')) {
      expect(context?.requestId).toBe(`id-${context?.n}`)
    }
  })
})

describe('withLogger', () => {
  test('sets the request id on responses with immutable headers', async () => {
    const proxy = withLogger(() => Response.redirect('http://localhost/login', 307), { logger })
    const res = await proxy(request('/', { headers: { 'x-request-id': 'r1' } }))
    expect(res).toBeInstanceOf(Response)
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('http://localhost/login')
    expect(res.headers.get('x-request-id')).toBe('r1')
    expect(entries.map((e) => e.message)).toEqual(['request'])
  })

  test('returns a response that cannot be copied as it is', async () => {
    const response = Response.error()
    expect(await withLogger(() => response, { logger })(request('/'))).toBe(response)
  })

  test('returns the same NextResponse', async () => {
    const response = NextResponse.next()
    expect(await withLogger(() => response, { logger })(request('/'))).toBe(response)
    expect(response.headers.get('x-request-id')).toMatch(UUID)
  })

  test('request-failed keeps the error and request id', async () => {
    const error = new Error('boom')
    const proxy = withLogger(
      () => {
        throw error
      },
      { logger, extractRequestId: () => 'custom' },
    )
    expect(await thrownBy(() => proxy(request('/p?token=SECRET')))).toBe(error)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      message: 'request-failed',
      context: { requestId: 'custom', method: 'GET', path: '/p', error: 'boom' },
    })
    expect(entries[0]?.error).toBe(error)
    expect(JSON.stringify(entries)).not.toContain('SECRET')
  })

  test('redirect() is a failure, because Next.js answers it with a 500 here', async () => {
    const proxy = withLogger(() => redirect('/login'), { logger })
    await thrownBy(() => proxy(request('/')))
    expect(entries.map((e) => e.message)).toEqual(['request-failed'])
  })

  test('falls back to the header when extractRequestId finds nothing', async () => {
    const proxy = withLogger(() => NextResponse.next(), {
      logger,
      extractRequestId: () => undefined,
    })
    const res = await proxy(request('/', { headers: { 'x-request-id': 'r1' } }))
    expect(res.headers.get('x-request-id')).toBe('r1')
  })

  test('concurrent requests keep separate contexts', async () => {
    const proxy = withLogger(
      async (req) => {
        const n = req.nextUrl.pathname.slice(1)
        await new Promise((resolve) => setTimeout(resolve, 10 - Number(n)))
        return NextResponse.json(getContext())
      },
      { logger },
    )
    const all = await Promise.all(
      Array.from({ length: 10 }, async (_, n) => {
        const res = await proxy(request(`/${n}`, { headers: { 'x-request-id': `id-${n}` } }))
        return res.json()
      }),
    )
    all.forEach((context, n) => {
      expect(context).toEqual({ requestId: `id-${n}`, method: 'GET', path: `/${n}` })
    })
  })
})

describe('createOnRequestError', () => {
  const context = {
    routerKind: 'App Router',
    routePath: '/blog/[slug]',
    routeType: 'render',
    renderSource: 'react-server-components',
    revalidateReason: undefined,
  }

  test('logs the error with the route, without query string or headers', async () => {
    const error = new Error('render failed')
    await createOnRequestError({ logger })(
      error,
      {
        path: '/blog/a?token=SECRET#SECRET',
        method: 'GET',
        headers: { authorization: 'SECRET', cookie: 'SECRET' },
      },
      context,
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      message: 'request-failed',
      level: LogLevelEnum.ERROR,
      context: {
        method: 'GET',
        path: '/blog/a',
        routerKind: 'App Router',
        routePath: '/blog/[slug]',
        routeType: 'render',
        renderSource: 'react-server-components',
        error: 'render failed',
      },
    })
    expect(entries[0]?.error).toBe(error)
    expect(JSON.stringify(entries)).not.toContain('SECRET')
  })

  test('resolves only after the logger is flushed', async () => {
    let flushed = false
    flush.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      flushed = true
    })
    await createOnRequestError({ logger })('text', { path: '/', method: 'GET' }, context)
    expect(flushed).toBe(true)
    expect(entries[0]?.context).toMatchObject({ error: 'text', err: 'text' })
  })
})
