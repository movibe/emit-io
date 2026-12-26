import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { HTTPTransport, type HTTPTransportOptions } from '../http-transport.js'
import { createError, EmitError, EmitIoStrategy, redact } from '../index.js'
import type { LogEntry } from '../types.js'
import { LogLevel } from '../types.js'

const entry = (message: string, extra: Partial<LogEntry> = {}): LogEntry => ({
  level: LogLevel.INFO,
  message,
  timestamp: new Date(),
  ...extra,
})

const messages = (init: RequestInit): string[] =>
  JSON.parse(init.body as string).entries.map((e: LogEntry) => e.message)

function create(options: Partial<HTTPTransportOptions>): HTTPTransport {
  return new HTTPTransport({
    url: 'https://example.com',
    flushIntervalMs: 60_000,
    retryBackoffMs: 1,
    ...options,
  })
}

const unhandled = vi.fn()
let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  unhandled.mockClear()
  process.on('unhandledRejection', unhandled)
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 0))
  process.off('unhandledRejection', unhandled)
  consoleError.mockRestore()
  vi.unstubAllGlobals()
  expect(unhandled).not.toHaveBeenCalled()
})

describe('fetch', () => {
  /** Like the browser's: throws unless called as a function or on the global object */
  function strictFetch(calls: string[][]): typeof fetch {
    return async function (this: unknown, _url: unknown, init?: RequestInit) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
      calls.push(messages(init!))
      return new Response('ok')
    } as typeof fetch
  }

  test('a user-supplied fetch is not called as a method', async () => {
    const calls: string[][] = []
    const transport = create({ fetch: strictFetch(calls), maxRetries: 0 })
    transport.log(entry('a'))
    await transport.close()
    expect(calls).toEqual([['a']])
  })

  test('the default fetch is resolved on each request', async () => {
    const calls: string[][] = []
    const transport = create({ maxRetries: 0 })
    vi.stubGlobal('fetch', strictFetch(calls))
    transport.log(entry('a'))
    await transport.close()
    expect(calls).toEqual([['a']])
  })
})

describe('serialization', () => {
  test('errors, BigInt and circular references reach the body', async () => {
    let body: any
    const transport = create({
      fetch: async (_u, init) => {
        body = JSON.parse(init!.body as string)
        return new Response('ok')
      },
    })
    const context: Record<string, unknown> = { n: 1n, inner: new Error('nested') }
    context.self = context
    const error = new Error('boom', { cause: new Error('why') })
    transport.log(entry('a', { context, error }))
    transport.log(
      entry('b', {
        context: {
          get x() {
            throw new Error('getter')
          },
        },
      }),
    )
    await transport.close()

    expect(body.entries[0].error).toMatchObject({ name: 'Error', message: 'boom' })
    expect(body.entries[0].error.stack).toContain('boom')
    expect(body.entries[0].error.cause.message).toBe('why')
    expect(body.entries[0].context.inner.message).toBe('nested')
    expect(body.entries[0].context.n).toBe('1')
    expect(body.entries[1]).toMatchObject({ message: 'b', context: '[Unserializable]' })
  })

  test('an error that cannot be serialized does not lose the batch', async () => {
    let body: any
    const transport = create({
      fetch: async (_u, init) => {
        body = JSON.parse(init!.body as string)
        return new Response('ok')
      },
    })
    const cause = {
      toJSON() {
        throw new Error('nope')
      },
    }
    transport.log(entry('a'))
    transport.log(entry('b', { error: new Error('boom', { cause }) }))
    await transport.close()
    expect(body.entries.map((e: LogEntry) => e.message)).toEqual(['a', 'b'])
    expect(body.entries[1].error.message).toBe('boom')
  })

  test('a throwing serializer drops the batch once, without fetching or retrying', async () => {
    const serializer = vi.fn(() => {
      throw new Error('bad')
    })
    const fetchMock = vi.fn(async () => new Response('ok'))
    const onError = vi.fn()
    const transport = create({ serializer, fetch: fetchMock, onError })
    transport.log(entry('a'))
    await expect(transport.close()).resolves.toBeUndefined()
    expect(serializer).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
  })

  test.each([
    [
      'throwing',
      () => {
        throw new Error('cb')
      },
    ],
    ['rejecting', () => Promise.reject(new Error('cb')) as unknown as undefined],
  ])('a %s onError neither rejects nor retries', async (_kind, onError) => {
    const fetchMock = vi.fn(async () => new Response('', { status: 500 }))
    const transport = create({ fetch: fetchMock, onError, maxRetries: 1 })
    transport.log(entry('a'))
    await expect(transport.flush()).resolves.toBeUndefined()
    await transport.close()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('retry policy', () => {
  test.each([
    [400, 1],
    [401, 1],
    [413, 1],
    [408, 3],
    [429, 3],
    [503, 3],
  ])('HTTP %i is attempted %i time(s) with maxRetries 2', async (status, attempts) => {
    const fetchMock = vi.fn(async () => new Response('', { status }))
    const onError = vi.fn()
    const transport = create({ fetch: fetchMock, maxRetries: 2, onError })
    transport.log(entry('a'))
    await transport.close()
    expect(fetchMock).toHaveBeenCalledTimes(attempts)
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('maxBufferSize', () => {
  test('keeps the newest entries across the buffer and queued batches', async () => {
    const sent: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const dropped: string[] = []
    const transport = create({
      batchSize: 2,
      maxBufferSize: 5,
      fetch: async (_u, init) => {
        await gate
        sent.push(...messages(init!))
        return new Response('ok')
      },
      onError: (_err, entries) => dropped.push(...entries.map((e) => e.message)),
    })

    // 0,1 are in flight; of the 98 that follow only the last 5 fit
    for (let i = 0; i < 100; i++) transport.log(entry(String(i)))
    const reports = consoleError.mock.calls.length
    release()
    await transport.close()

    expect(sent).toEqual(['0', '1', '95', '96', '97', '98', '99'])
    expect(dropped).toEqual(Array.from({ length: 93 }, (_, i) => String(i + 2)))
    expect(reports).toBeLessThan(25)
  })

  test('reports a burst of drops at once, not per entry', async () => {
    const onError = vi.fn()
    const transport = create({
      maxBufferSize: 1000,
      batchSize: 5000,
      fetch: async () => new Response('ok'),
      onError,
    })
    // The buffer flushes when full, so hold it with a request that is still in flight
    for (let i = 0; i < 1000; i++) transport.log(entry('x'))
    for (let i = 0; i < 1500; i++) transport.log(entry('y'))
    await transport.close()

    expect(onError.mock.calls.flatMap((c) => c[1])).toHaveLength(500)
    expect(onError.mock.calls.length).toBeLessThanOrEqual(2)
    expect(consoleError.mock.calls.length).toBeLessThanOrEqual(2)
  })

  test('defaults to 10000', async () => {
    const onError = vi.fn()
    const transport = create({
      batchSize: 1,
      fetch: () => new Promise<Response>(() => {}),
      timeoutMs: 100_000,
      onError,
    })
    transport.log(entry('in flight'))
    for (let i = 0; i < 10_000; i++) transport.log(entry('x'))
    expect(onError).not.toHaveBeenCalled()
    transport.log(entry('one too many'))
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('concurrent flush and close', () => {
  test('each call waits for everything enqueued before it', async () => {
    const delivered: string[] = []
    const transport = create({
      batchSize: 2,
      fetch: async (_u, init) => {
        await new Promise((r) => setTimeout(r, 5))
        delivered.push(...messages(init!))
        return new Response('ok')
      },
    })
    const seen = async (p: Promise<void>, expected: string[]) => {
      await p
      expect(delivered.slice(0, expected.length)).toEqual(expected)
    }

    transport.log(entry('a'))
    const first = seen(transport.flush(), ['a'])
    transport.log(entry('b'))
    const second = seen(transport.flush(), ['a', 'b'])
    transport.log(entry('c'))
    transport.log(entry('d'))
    transport.log(entry('e'))
    const third = seen(transport.close(), ['a', 'b', 'c', 'd', 'e'])
    const fourth = seen(transport.close(), ['a', 'b', 'c', 'd', 'e'])

    await Promise.all([first, second, third, fourth])
  })

  test('batches started by size are sent one at a time', async () => {
    let active = 0
    let maxActive = 0
    const delivered: string[] = []
    const transport = create({
      batchSize: 1,
      fetch: async (_u, init) => {
        maxActive = Math.max(maxActive, ++active)
        await new Promise((r) => setTimeout(r, 1))
        active -= 1
        delivered.push(...messages(init!))
        return new Response('ok')
      },
    })
    for (const name of ['a', 'b', 'c', 'd']) transport.log(entry(name))
    await vi.waitFor(() => expect(delivered).toEqual(['a', 'b', 'c', 'd']))
    expect(maxActive).toBe(1)
  })
})

// On Workers, promises of a request that ended may never settle
describe('a send that never settles', () => {
  /** The first request hangs and ignores the abort signal, the others succeed */
  function hangingFirst(delivered: string[]): typeof fetch {
    let calls = 0
    return (async (_u: unknown, init?: RequestInit) => {
      if (++calls === 1) return new Promise<Response>(() => {})
      delivered.push(...messages(init!))
      return new Response('ok')
    }) as typeof fetch
  }

  test('does not hold later flushes', async () => {
    const delivered: string[] = []
    const transport = create({ fetch: hangingFirst(delivered), timeoutMs: 50, maxRetries: 0 })
    transport.log(entry('lost'))
    void transport.flush()
    await new Promise((r) => setTimeout(r, 0))
    transport.log(entry('a'))
    const second = transport.flush()
    await vi.waitFor(() => expect(delivered).toEqual(['a']), { timeout: 500 })
    // Bounded by the timeouts and retries of the send it waits for
    await second
  })

  test('does not hold batches started by size once its deadline has passed', async () => {
    vi.useFakeTimers()
    try {
      const delivered: string[] = []
      const transport = create({
        fetch: hangingFirst(delivered),
        batchSize: 1,
        timeoutMs: 50,
        maxRetries: 0,
      })
      // Its timeout belongs to the request that ended too
      vi.spyOn(globalThis, 'setTimeout').mockReturnValueOnce(0 as never)
      transport.log(entry('lost'))
      transport.log(entry('a'))
      await vi.advanceTimersByTimeAsync(500)
      expect(delivered).toEqual([])
      await vi.advanceTimersByTimeAsync(2000)
      transport.log(entry('b'))
      await vi.advanceTimersByTimeAsync(0)
      expect(delivered).toEqual(['a', 'b'])
      await transport.close()
    } finally {
      vi.useRealTimers()
    }
  })
})

test('random failures, small buffers and concurrent flushes lose and repeat nothing', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    let state = seed
    const random = () => {
      state = (state * 48271) % 2147483647
      return state / 2147483647
    }
    const accounted: string[] = []
    const transport = create({
      batchSize: 1 + Math.floor(random() * 4),
      maxBufferSize: 2 + Math.floor(random() * 6),
      maxRetries: 1,
      retryBackoffMs: 0,
      fetch: async (_u, init) => {
        await new Promise((r) => setTimeout(r, 0))
        if (random() < 0.3) return new Response('', { status: random() < 0.5 ? 400 : 503 })
        accounted.push(...messages(init!))
        return new Response('ok')
      },
      onError: (_err, entries) => accounted.push(...entries.map((e) => e.message)),
    })
    const logged: string[] = []
    for (let i = 0; i < 40; i++) {
      logged.push(`${seed}-${i}`)
      transport.log(entry(`${seed}-${i}`))
      const next = random()
      if (next < 0.2) void transport.flush()
      else if (next < 0.4) await new Promise((r) => setTimeout(r, 0))
    }
    await transport.close()
    expect([...accounted].sort()).toEqual([...logged].sort())
    expect((transport as unknown as { pending: number }).pending).toBe(0)
  }
}, 20_000)

describe('what is sent is the entry as it was logged', () => {
  test('a secret added before the flush is not delivered', async () => {
    let body = ''
    const transport = create({
      fetch: async (_u, init) => {
        body = init!.body as string
        return new Response('ok')
      },
    })
    const emit = new EmitIoStrategy({ transports: [transport] })
    const user: Record<string, unknown> = { id: 1, tags: ['a'] }
    const at = new Date(0)
    const cause = { step: 'pay' } as Record<string, unknown>
    emit.error('x', { user, at, err: new Error('boom', { cause }) })
    user.password = 'secret'
    ;(user.tags as string[]).push('secret')
    cause.password = 'secret'
    at.setTime(1)
    await emit.close()
    expect(body).not.toContain('secret')
    expect(JSON.parse(body).entries[0]).toMatchObject({
      context: { user: { id: 1, tags: ['a'] }, at: '1970-01-01T00:00:00.000Z' },
      error: { message: 'boom', cause: { step: 'pay' } },
    })
  })

  test('a serializer still gets errors, class instances and shared values', async () => {
    let entries: LogEntry[] = []
    const transport = create({
      fetch: async () => new Response('ok'),
      serializer: (batch) => {
        entries = batch
        return ''
      },
    })
    class Money {
      constructor(readonly cents: number) {}
      toJSON() {
        return `${this.cents / 100} USD`
      }
    }
    const shared = { a: 1 }
    const context: Record<string, unknown> = {
      map: new Map([['k', 1]]),
      price: new Money(150),
      first: shared,
      second: shared,
    }
    context.self = context
    const error = createError({ message: 'x', code: 'E1' })
    transport.log(entry('a', { context, error }))
    await transport.close()
    expect(entries[0].context).toEqual({
      map: new Map([['k', 1]]),
      price: '1.5 USD',
      first: { a: 1 },
      second: { a: 1 },
      self: '[Circular]',
    })
    expect(entries[0].error).toBeInstanceOf(EmitError)
    expect(entries[0].error).toMatchObject({ message: 'x', code: 'E1', stack: error.stack })
  })
})

test('a fetch that never settles is given up, reported, and does not hold flush()', async () => {
  const onError = vi.fn()
  const fetchMock = vi.fn(() => new Promise<Response>(() => {}))
  const transport = create({ fetch: fetchMock, timeoutMs: 10, maxRetries: 1, onError })
  transport.log(entry('a'))
  await transport.flush()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(onError).toHaveBeenCalledOnce()
  expect(onError.mock.calls[0][1]).toMatchObject([{ message: 'a' }])
  await transport.close()
}, 2000)

describe('buffered entries', () => {
  /** What the transport hands to its serializer after `change` ran */
  async function buffer(extra: Partial<LogEntry>, change = () => {}): Promise<LogEntry> {
    let entries: LogEntry[] = []
    const fetch = vi.fn(async () => new Response())
    const serializer = (batch: LogEntry[]) => {
      entries = batch
      return ''
    }
    const transport = create({ fetch, serializer })
    transport.log(entry('a', extra))
    change()
    await transport.close()
    return entries[0]
  }

  test('empty objects and binary data do not change either', async () => {
    class User {}
    const user: Record<string, unknown> = {}
    const instance = new User()
    const bytes = new Uint8Array([1, 2])
    const binary = Buffer.from('ab')
    const context = { user, instance, bytes, binary, list: [] as string[] }
    const { context: sent } = await buffer({ context }, () => {
      user.password = 'secret'
      Object.assign(instance, { password: 'secret' })
      bytes[0] = 9
      binary[0] = 9
      context.list.push('secret')
    })
    expect(sent).toEqual({
      user: {},
      instance: {},
      bytes: new Uint8Array([1, 2]),
      binary: Buffer.from('ab'),
      list: [],
    })
  })

  test('objects that share others are copied once', async () => {
    let shared: Record<string, unknown> = { leaf: true }
    for (let i = 0; i < 23; i++) shared = { left: shared, right: shared }
    const startedAt = performance.now()
    const sent = (await buffer({ context: { shared } })).context?.shared as typeof shared
    // Not toBe(): when it fails it compares every path
    expect(sent === shared).toBe(false)
    expect(sent.left === sent.right).toBe(true)
    expect(performance.now() - startedAt).toBeLessThan(500)
  })

  test('toJSON gets its key', async () => {
    const value = { toJSON: (key: string) => ({ key }) }
    const { context } = await buffer({ context: { user: value, list: [0, value] } })
    expect(context).toEqual({ user: { key: 'user' }, list: [0, { key: '1' }] })
  })
})

test('a DOMException keeps its details, and its context', async () => {
  const fetchMock = vi.fn(async (_url: unknown, _init: RequestInit) => new Response())
  const transport = create({ fetch: fetchMock as unknown as typeof fetch })
  for (const plugins of [[], [redact({ paths: ['err.x'] })]]) {
    const emit = new EmitIoStrategy({ transports: [transport], plugins })
    const err = new DOMException('aborted for ana@example.com', 'AbortError')
    emit.error('cancelled', { requestId: 'r1', err })
  }
  await transport.close()
  const { entries } = JSON.parse(fetchMock.mock.calls[0][1].body as string)
  for (const { context, error } of entries) {
    expect(context).toEqual({ requestId: 'r1' })
    expect(error).toMatchObject({
      name: 'AbortError',
      message: 'aborted for a***@***.com',
      code: 20,
    })
  }
  expect(entries).toHaveLength(2)
})
