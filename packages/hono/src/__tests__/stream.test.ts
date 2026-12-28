import { createTestEmitter } from 'emit-io-core/test'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { expect, test, vi } from 'vitest'
import { loggerMiddleware } from '../middleware.js'

function setup() {
  const { emit, transport } = createTestEmitter()
  const app = new Hono()
  app.use(loggerMiddleware({ logger: emit }))
  app.get('/sse', (c) => {
    c.header('x-custom', '1')
    c.header('set-cookie', 'a=1', { append: true })
    c.header('set-cookie', 'b=2', { append: true })
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: 'one' })
      await stream.sleep(5)
      // After the handler has returned
      emit.set({ tokens: 7 })
      await stream.writeSSE({ data: 'two' })
    })
  })
  const messages = () => transport.entries.map((entry) => entry.message)
  return { app, transport, messages }
}

test('an event stream is one request until its end', async () => {
  const { app, transport, messages } = setup()
  const waitUntil = vi.fn()
  const res = await app.request('/sse', {}, {}, { waitUntil, passThroughOnException() {} } as any)
  expect(messages()).toEqual(['request_start'])
  expect(res.headers.get('content-type')).toContain('text/event-stream')
  expect(res.headers.get('x-custom')).toBe('1')
  expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
  expect(res.headers.get('x-request-id')).toBeTruthy()

  expect(await res.text()).toBe('data: one\n\ndata: two\n\n')
  expect(messages()).toEqual(['request_start', 'request_complete'])
  expect(transport.entries[1].context).toMatchObject({ status: 200, tokens: 7 })
  await waitUntil.mock.calls[0][0]
  expect(transport.flushCalls).toBe(1)
})

test('a client that leaves aborts it, also without an execution context', async () => {
  const { app, messages } = setup()
  const reader = (await app.request('/sse')).body?.getReader()
  await reader?.read()
  await reader?.cancel()
  expect(messages()).toEqual(['request_start', 'request_aborted'])
})

test('HEAD does not wait for the stream', async () => {
  const { app, messages } = setup()
  const waitUntil = vi.fn()
  const ctx = { waitUntil, passThroughOnException() {} } as any
  const res = await app.request('/sse', { method: 'HEAD' }, {}, ctx)
  expect(res.headers.get('content-type')).toContain('text/event-stream')
  expect(res.headers.get('x-request-id')).toBeTruthy()
  expect(messages()).toEqual(['request_start', 'request_complete'])
  for (const [promise] of waitUntil.mock.calls) await promise
})
