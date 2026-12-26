import type { OpenPanel as NativeOpenPanel } from '@openpanel/react-native'
import type { OpenPanel } from '@openpanel/web'
import { createAI } from 'emit-io-ai'
import { EmitIoStrategy, runWithContext } from 'emit-io-core'
import { describe, expect, test, vi } from 'vitest'
import { type OpenPanelClient, OpenPanelProvider } from '../index.js'

// The real clients fit
export const accepts = (client: OpenPanel | NativeOpenPanel) => new OpenPanelProvider({ client })

describe('over HTTP', () => {
  function setup(respond = async () => new Response()) {
    const requests: Array<{ url: string; headers: any; body: any }> = []
    const fetch = async (url: string, init: RequestInit) => {
      requests.push({ url, headers: init.headers, body: JSON.parse(init.body as string) })
      return respond()
    }
    const provider = new OpenPanelProvider({
      clientId: 'id',
      clientSecret: 'secret',
      fetch: fetch as any,
    })
    const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    return { emit, requests }
  }

  test('one request per event, for the user of the request', async () => {
    const { emit, requests } = setup()
    runWithContext({ userId: 'u1' }, () => emit.event('purchase', { total: 10 }))
    emit.event('visit', { __ip: '1.2.3.4' })
    await emit.flush()
    expect(requests).toHaveLength(2)
    expect(requests[0].url).toBe('https://api.openpanel.dev/track')
    expect(requests[0].headers).toMatchObject({
      'openpanel-client-id': 'id',
      'openpanel-client-secret': 'secret',
    })
    expect(requests[0].body).toEqual({
      type: 'track',
      payload: {
        name: 'purchase',
        profileId: 'u1',
        properties: { total: 10, __geo: false, __timestamp: expect.any(String) },
      },
    })
    expect(requests[1].body.payload).toEqual({
      name: 'visit',
      properties: { __ip: '1.2.3.4', __timestamp: expect.any(String) },
    })
  })

  test('users and screens', async () => {
    const { emit, requests } = setup()
    emit.setUser({ id: 'u2', name: 'Ann', email: 'ann@example.com', plan: 'pro' })
    emit.logScreen('/home', { tab: 1 })
    emit.reset()
    await emit.flush()
    expect(requests.map(({ body }) => body)).toMatchObject([
      {
        type: 'identify',
        payload: {
          profileId: 'u2',
          firstName: 'Ann',
          email: 'ann@example.com',
          properties: { plan: 'pro' },
        },
      },
      { type: 'track', payload: { name: 'screen_view', properties: { __path: '/home', tab: 1 } } },
    ])
  })

  test('many events are sent side by side, within a limit, and none is lost', async () => {
    let active = 0
    let most = 0
    const { emit, requests } = setup(async () => {
      most = Math.max(most, ++active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active--
      return new Response()
    })
    for (let i = 0; i < 100; i++) emit.event(`e${i}`)
    await emit.flush()
    const names = new Set(requests.map(({ body }) => body.payload.name))
    expect(names.size).toBe(100)
    expect(requests).toHaveLength(100)
    expect(most).toBeGreaterThan(5)
    expect(most).toBeLessThanOrEqual(20)
  })

  test('the runs of emit-io-ai become AI events', async () => {
    const { emit, requests } = setup()
    const ai = createAI({ logger: emit, event: 'ai_run', prices: { m: { input: 1, output: 2 } } })
    runWithContext({ requestId: 'a/b+c', userId: 'u1' }, () => {
      const run = ai.startRun({ provider: 'anthropic', model: 'm', name: 'chat' })
      run.call({
        usage: { inputTokens: 100, outputTokens: 10 },
        finishReason: 'stop',
        timeToFirstChunkMs: 250,
      })
      run.end()
      ai.startRun({ provider: 'openai', model: 'm', operation: 'embeddings' }).fail(new Error('x'))
    })
    await emit.flush()
    const [generation, embedding] = requests.map(({ body }) => body)
    expect(generation).toEqual({
      type: 'ai',
      payload: {
        kind: 'generation',
        traceId: 'a_b_c',
        name: 'chat',
        model: 'm',
        provider: 'anthropic',
        usage: { inputTokens: 100, outputTokens: 10 },
        cost: 0.00012,
        latencyMs: expect.any(Number),
        timeToFirstTokenMs: 250,
        stopReason: 'stop',
        profileId: 'u1',
        timestamp: expect.any(String),
        properties: { operation: 'chat', status: 'complete', 'ai.calls': 1 },
      },
    })
    expect(embedding.payload).toMatchObject({
      kind: 'embedding',
      usage: { inputTokens: 0 },
      error: { message: 'failed' },
    })
  })
})

test('with a client library', () => {
  const client = { track: vi.fn(), identify: vi.fn(), clear: vi.fn() } satisfies OpenPanelClient
  const provider = new OpenPanelProvider({ client })
  const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
  emit.event('open', { a: 1 })
  emit.setUser({ id: 'u1', firstName: 'Ann' })
  emit.logScreen('Home')
  emit.reset()
  expect(client.track.mock.calls).toEqual([
    ['open', { a: 1 }],
    ['screen_view', { __path: 'Home' }],
  ])
  expect(client.identify.mock.calls[0][0]).toMatchObject({ profileId: 'u1', firstName: 'Ann' })
  expect(client.clear).toHaveBeenCalledOnce()

  const [screenView, ai] = [vi.fn(), vi.fn()]
  const full = new OpenPanelProvider({ client: { ...client, screenView, ai } })
  full.screen('Cart', { b: 2 })
  full.event('ai_run', { 'gen_ai.operation.name': 'chat', 'gen_ai.request.model': 'm' })
  expect(screenView).toHaveBeenCalledWith('Cart', { b: 2 })
  expect(ai).toHaveBeenCalledWith(expect.objectContaining({ kind: 'generation', model: 'm' }))
})

test('AI events outside a request work without crypto.randomUUID (React Native)', () => {
  vi.stubGlobal('crypto', undefined)
  try {
    const ai = vi.fn()
    const client = { track: vi.fn(), identify: vi.fn(), clear: vi.fn(), ai }
    new OpenPanelProvider({ client }).event('ai_run', { 'gen_ai.operation.name': 'chat' })
    expect(ai.mock.calls[0][0].traceId).toMatch(/^[\da-f-]{36}$/)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a rejected clear() of the SDK is reported, not left unhandled', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const client = { track() {}, identify() {}, clear: () => Promise.reject(new Error('down')) }
  new EmitIoStrategy({ providers: [new OpenPanelProvider({ client })] }).reset()
  await vi.waitFor(() => expect(error).toHaveBeenCalledOnce())
  error.mockRestore()
})

test('close() stops the timers of the queues', async () => {
  vi.useFakeTimers()
  try {
    const provider = new OpenPanelProvider({
      clientId: 'id',
      clientSecret: 's',
      fetch: async () => new Response(),
    })
    const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    for (let i = 0; i < 12; i++) emit.event('a')
    await emit.flush()
    expect(vi.getTimerCount()).toBe(10)
    await emit.close()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
