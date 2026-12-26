import { createTestEmitter } from 'emit-io-core/test'
import { NextRequest } from 'next/server'
import { expect, test } from 'vitest'
import { instrumentRoute } from '../route-handler.js'

function serve(source: UnderlyingDefaultSource<Uint8Array>) {
  const { emit, transport } = createTestEmitter()
  const route = instrumentRoute(
    () => {
      emit.set({ tokens: 7 })
      return new Response(new ReadableStream(source), {
        headers: { 'content-type': 'text/event-stream' },
      })
    },
    { logger: emit },
  )
  const response = route(new NextRequest('http://x/chat'), { params: Promise.resolve({}) })
  return { transport, response }
}

test('an event stream is logged when it ends, with the fields of the request', async () => {
  const { transport, response } = serve({ start: (controller) => controller.close() })
  const res = await response
  await res.text()
  expect(transport.entries).toHaveLength(1)
  expect(transport.entries[0]).toMatchObject({
    message: 'route-handled',
    context: { status: 200, tokens: 7, path: '/chat' },
  })
})

test('a client that leaves is not a failure, a broken stream is', async () => {
  const left = serve({ pull: (controller) => controller.enqueue(new Uint8Array(1)) })
  await (await left.response).body?.cancel()
  expect(left.transport.entries[0].message).toBe('request-aborted')

  const broken = serve({ pull: (controller) => controller.error(new Error('boom')) })
  await expect((await broken.response).text()).rejects.toThrow('boom')
  expect(broken.transport.entries[0]).toMatchObject({
    message: 'route-failed',
    error: new Error('boom'),
  })
})
