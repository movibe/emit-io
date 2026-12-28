import { createAI } from 'emit-io-ai'
import { EmitIoStrategy, getContext, runWithContext } from 'emit-io-core'
import type { PostHog } from 'posthog-js'
import { describe, expect, test, vi } from 'vitest'
import { type PostHogClient, PostHogProvider } from '../index.js'

// The real client fits
export const accepts = (client: PostHog) => new PostHogProvider({ client })

describe('over HTTP', () => {
  function setup(
    options: { distinctId?: () => string; sessionId?: () => string | undefined } = {},
  ) {
    const batches: any[] = []
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      batches.push(JSON.parse(init.body as string))
      return new Response()
    })
    const provider = new PostHogProvider({ apiKey: 'phc', fetch: fetch as any, ...options })
    const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    const sent = async () => {
      await emit.flush()
      return batches.flatMap(({ batch }) => batch)
    }
    return { emit, fetch, batches, sent }
  }

  test('events belong to the user of the request', async () => {
    const { emit, fetch, batches, sent } = setup()
    runWithContext({ userId: 'u1' }, () => emit.event('purchase', { total: 10 }))
    emit.event('visit')
    const [purchase, visit] = await sent()
    expect(fetch.mock.calls[0][0]).toBe('https://us.i.posthog.com/batch/')
    expect(batches[0].api_key).toBe('phc')
    expect(purchase).toMatchObject({
      event: 'purchase',
      uuid: expect.any(String),
      timestamp: expect.any(String),
      properties: { total: 10, distinct_id: 'u1' },
    })
    expect(purchase.properties.$process_person_profile).toBeUndefined()
    expect(visit.properties).toMatchObject({
      distinct_id: expect.any(String),
      $process_person_profile: false,
    })
  })

  test('events belong to the session of the browser, if there is one', async () => {
    const { emit, sent } = setup({ sessionId: () => getContext()?.sessionId as string | undefined })
    runWithContext({ sessionId: 's1' }, () => emit.event('purchase'))
    emit.event('visit')
    const [purchase, visit] = await sent()
    expect(purchase.properties.$session_id).toBe('s1')
    expect(visit.properties).not.toHaveProperty('$session_id')
  })

  test('setUser describes a person and does not affect other events', async () => {
    const { emit, sent } = setup({ distinctId: () => 'current' })
    emit.setUser({ id: 'u2', plan: 'pro' })
    emit.logScreen('Home', { tab: 1 })
    emit.reset()
    const [identify, screen] = await sent()
    expect(identify).toMatchObject({
      event: '$identify',
      properties: { distinct_id: 'u2', $set: { plan: 'pro' } },
    })
    expect(identify.properties.$set.id).toBeUndefined()
    expect(screen).toMatchObject({
      event: '$screen',
      properties: { distinct_id: 'current', $screen_name: 'Home', tab: 1 },
    })
  })

  test('errors keep their stack and causes', async () => {
    const { emit, sent } = setup()
    const error = new TypeError('boom', { cause: new Error('disk') })
    ;(error.cause as Error).cause = error
    emit.captureError('checkout', 'pay', true, error, { orderId: 'o1' })
    const [{ event, properties }] = await sent()
    expect(event).toBe('$exception')
    expect(properties).toMatchObject({
      feature: 'checkout',
      name: 'pay',
      critical: true,
      orderId: 'o1',
    })
    expect(properties.$exception_list).toHaveLength(5)
    const [first, second] = properties.$exception_list
    expect(first).toMatchObject({ type: 'TypeError', value: 'boom' })
    expect(second).toMatchObject({ type: 'Error', value: 'disk', mechanism: { type: 'chained' } })
    // The place of the error is the last frame
    expect(first.stacktrace.frames.at(-1)).toMatchObject({
      filename: expect.stringContaining('posthog.test.ts'),
      lineno: expect.any(Number),
      in_app: true,
    })
  })

  test('the runs of emit-io-ai become AI events', async () => {
    const { emit, sent } = setup()
    const ai = createAI({
      logger: emit,
      event: 'ai_run',
      prices: { m: { input: 1, output: 2, cacheRead: 0.5 } },
    })
    runWithContext({ requestId: 'r1', userId: 'u1' }, () => {
      const run = ai.startRun({ provider: 'anthropic', model: 'm', name: 'chat' })
      run.call({ usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 40 } })
      run.end()
      ai.startRun({ provider: 'openai', model: 'm', operation: 'embeddings' }).fail(new Error('x'))
    })
    const [generation, embedding] = await sent()
    expect(generation).toMatchObject({
      event: '$ai_generation',
      properties: {
        distinct_id: 'u1',
        $ai_trace_id: 'r1',
        $ai_provider: 'anthropic',
        $ai_model: 'm',
        $ai_input_tokens: 100,
        $ai_output_tokens: 10,
        $ai_cache_read_input_tokens: 40,
        $ai_cache_reporting_exclusive: false,
        $ai_total_cost_usd: 0.0001,
        $ai_latency: expect.any(Number),
        $ai_is_error: false,
        $ai_span_name: 'chat',
      },
    })
    expect(embedding).toMatchObject({ event: '$ai_embedding', properties: { $ai_is_error: true } })
  })
})

test('with a client library', () => {
  const client = {
    capture: vi.fn(),
    identify: vi.fn(),
    captureException: vi.fn(),
    reset: vi.fn(),
  } satisfies PostHogClient
  const provider = new PostHogProvider({ client })
  const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
  const error = new Error('x')
  emit.event('open', { a: 1 })
  emit.setUser({ id: 'u1', plan: 'pro' })
  emit.logScreen('Home')
  emit.captureError('f', 'n', false, error)
  emit.reset()
  expect(client.capture.mock.calls).toEqual([
    ['open', { a: 1 }],
    ['$screen', { $screen_name: 'Home' }],
  ])
  expect(client.identify).toHaveBeenCalledWith('u1', { plan: 'pro' })
  expect(client.captureException).toHaveBeenCalledWith(error, {
    feature: 'f',
    name: 'n',
    critical: false,
  })
  expect(client.reset).toHaveBeenCalledOnce()

  const screen = vi.fn()
  new PostHogProvider({ client: { ...client, screen } }).screen('Cart', { b: 2 })
  expect(screen).toHaveBeenCalledWith('Cart', { b: 2 })
})

test('a rejected promise of the SDK is reported, not left unhandled', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fail = () => Promise.reject(new Error('down'))
  const base = { capture: fail, identify: fail, captureException: fail, reset: fail }
  for (const client of [base, { ...base, screen: fail }]) {
    error.mockClear()
    const provider = new PostHogProvider({ client })
    const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    emit.event('a')
    emit.setUser({ id: 'u' })
    emit.logScreen('Home')
    emit.captureError('f', 'n', false, new Error('x'))
    emit.reset()
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(5))
  }
  error.mockRestore()
})

test('close() stops the timer of the queue, flush() does not', async () => {
  vi.useFakeTimers()
  try {
    const fetch = vi.fn(async () => new Response())
    const provider = new PostHogProvider({ apiKey: 'k', fetch })
    const emit = new EmitIoStrategy({ providers: [provider], emitAppOpenOnInit: false })
    emit.event('a')
    await emit.flush()
    emit.event('b')
    expect(vi.getTimerCount()).toBe(1)
    await emit.close()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
