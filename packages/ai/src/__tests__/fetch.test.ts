import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import Anthropic from '@anthropic-ai/sdk'
import { instrumentFetch } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'
import OpenAI from 'openai'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type AIRun, createAI } from '../index.js'

/** What the fake API answers: JSON, or the events of a stream */
let reply: { status?: number; json?: unknown; events?: unknown[]; hang?: boolean }
let server: Server
let baseURL: string

beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume()
    const { status = 200, json, events, hang } = reply
    if (!events) {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' })
    const text = events
      .map((e: any) => `${e.type ? `event: ${e.type}\r\n` : ''}data: ${JSON.stringify(e)}\r\n\r\n`)
      .join('')
    // Cut in the middle of lines and of characters
    const bytes = Buffer.from(text)
    for (let i = 0; i < bytes.length; i += 7) res.write(bytes.subarray(i, i + 7))
    if (!hang) res.end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})

let runs: AIRun[]
let ai: ReturnType<typeof createAI>
let transport: ReturnType<typeof createTestEmitter>['transport']
let anthropic: Anthropic
let openai: OpenAI

beforeEach(() => {
  runs = []
  const test = createTestEmitter()
  transport = test.transport
  ai = createAI({
    logger: test.emit,
    capture: { output: true },
    prices: { claude: { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 } },
    onRun: (run) => runs.push(run),
  })
  const client = { baseURL, apiKey: 'test', fetch: ai.fetch, maxRetries: 0 }
  anthropic = new Anthropic(client)
  openai = new OpenAI(client)
})

const params = {
  model: 'claude',
  max_tokens: 10,
  messages: [{ role: 'user' as const, content: 'hi' }],
}
const message = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-2026',
  content: [
    { type: 'text', text: 'olá' },
    { type: 'tool_use', id: 't', name: 'search', input: {} },
  ],
  stop_reason: 'tool_use',
  usage: {
    input_tokens: 100,
    cache_read_input_tokens: 1000,
    cache_creation_input_tokens: 200,
    output_tokens: 50,
  },
}
const claudeRun = {
  status: 'complete',
  model: 'claude',
  responseModel: 'claude-2026',
  responseId: 'msg_1',
  finishReasons: ['tool_use'],
  tools: [{ name: 'search' }],
  usage: { inputTokens: 1300, outputTokens: 50, cacheReadTokens: 1000, cacheWriteTokens: 200 },
  // 100 * 10 + 1000 * 1 + 200 * 12.5 + 50 * 50, per million
  costUsd: 0.007,
}
const claudeEvents = [
  {
    type: 'message_start',
    message: {
      ...message,
      content: [],
      stop_reason: null,
      usage: { ...message.usage, output_tokens: 1 },
    },
  },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'ping' },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'olá' } },
  { type: 'content_block_stop', index: 0 },
  {
    type: 'content_block_start',
    index: 1,
    content_block: { type: 'tool_use', id: 't', name: 'search', input: {} },
  },
  {
    type: 'content_block_delta',
    index: 1,
    delta: { type: 'input_json_delta', partial_json: '{}' },
  },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 50 } },
  { type: 'message_stop' },
]

describe('fetch for the Anthropic SDK', () => {
  test('messages.create', async () => {
    reply = { json: message }
    const answer = await anthropic.messages.create(params)
    expect(answer.usage.output_tokens).toBe(50)
    expect(runs).toMatchObject([claudeRun])
    expect(transport.entries[0].context?.['ai.output']).toBe('olá')
  })

  test('messages.stream reads the same as the whole answer', async () => {
    reply = { events: claudeEvents }
    const final = await anthropic.messages.stream(params).finalMessage()
    expect(final.content).toHaveLength(2)
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs).toMatchObject([{ ...claudeRun, timeToFirstChunkMs: expect.any(Number) }])
    expect(transport.entries[0].context?.['ai.output']).toBe('olá')
  })

  test('leaving a stream halfway is an abort that keeps what was used', async () => {
    reply = { events: claudeEvents.slice(0, 4), hang: true }
    const stream = await anthropic.messages.create({ ...params, stream: true })
    for await (const event of stream) if (event.type === 'content_block_delta') break
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]).toMatchObject({ status: 'aborted', usage: { inputTokens: 1300 } })
    // The output tokens until then are not known
    expect(runs[0].costUsd).toBeUndefined()
  })

  test('a stream that ends too early is a failure without a cost', async () => {
    reply = { events: claudeEvents.slice(0, 4) }
    const stream = await anthropic.messages.create({ ...params, stream: true })
    for await (const _ of stream);
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]).toMatchObject({
      status: 'failed',
      responseId: 'msg_1',
      usage: { inputTokens: 1300 },
      error: new Error('The stream ended before the answer was complete'),
    })
    expect(runs[0].costUsd).toBeUndefined()
  })

  test('an error inside the stream is a failure', async () => {
    const error = { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }
    reply = { events: [claudeEvents[0], error] }
    await expect(anthropic.messages.stream(params).finalMessage()).rejects.toThrow('Overloaded')
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]).toMatchObject({ status: 'failed', error: new Error('Overloaded') })
  })

  test('an HTTP error is a failure, and the SDK still gets it', async () => {
    reply = { status: 429, json: { type: 'error', error: { message: 'Too many requests' } } }
    await expect(anthropic.messages.create(params)).rejects.toThrow(Anthropic.RateLimitError)
    expect(transport.entries[0]).toMatchObject({
      message: 'ai_failed',
      context: { error: 'HTTP 429: Too many requests' },
    })
  })

  test('requests that do not call a model are left alone', async () => {
    reply = { json: { input_tokens: 5 } }
    await anthropic.messages.countTokens({ model: 'claude', messages: params.messages })
    expect(runs).toEqual([])
  })
})

describe('fetch for the OpenAI SDK', () => {
  const response = {
    id: 'resp_1',
    object: 'response',
    model: 'gpt-2026',
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'oi' }] },
      { type: 'function_call', name: 'search', call_id: 'c', arguments: '{}' },
    ],
    usage: {
      input_tokens: 30,
      input_tokens_details: { cached_tokens: 10, cache_write_tokens: 0 },
      output_tokens: 20,
      output_tokens_details: { reasoning_tokens: 5 },
      total_tokens: 50,
    },
  }
  const gptRun = {
    status: 'complete',
    responseModel: 'gpt-2026',
    responseId: 'resp_1',
    finishReasons: ['completed'],
    tools: [{ name: 'search' }],
    usage: { inputTokens: 30, outputTokens: 20, cacheReadTokens: 10, reasoningTokens: 5 },
    costUsd: undefined,
  }

  test('responses.create, whole and streamed', async () => {
    reply = { json: response }
    await openai.responses.create({ model: 'gpt', input: 'hi' })
    reply = {
      events: [
        { type: 'response.created', response: { id: 'resp_1' } },
        { type: 'response.output_text.delta', delta: 'oi' },
        { type: 'response.completed', response },
      ],
    }
    const stream = await openai.responses.create({ model: 'gpt', input: 'hi', stream: true })
    for await (const _ of stream);
    await vi.waitFor(() => expect(runs).toHaveLength(2))
    expect(runs).toMatchObject([gptRun, { ...gptRun, timeToFirstChunkMs: expect.any(Number) }])
  })

  test('chat.completions.create, whole and streamed', async () => {
    const base = { id: 'chat_1', model: 'gpt-2026' }
    const usage = { prompt_tokens: 9, completion_tokens: 4, total_tokens: 13 }
    const call = { index: 0, id: 'c', type: 'function', function: { name: 'search' } }
    const chat = { model: 'gpt', messages: params.messages }
    reply = {
      json: {
        ...base,
        usage,
        choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [call] } }],
      },
    }
    await openai.chat.completions.create(chat)
    reply = {
      events: [
        { ...base, choices: [{ delta: { role: 'assistant', content: '' } }], usage: null },
        { ...base, choices: [{ delta: { tool_calls: [call] } }] },
        { ...base, choices: [{ delta: { tool_calls: [{ index: 0, function: {} }] } }] },
        { ...base, choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        { ...base, choices: [], usage },
      ],
    }
    const stream = await openai.chat.completions.create({ ...chat, stream: true })
    for await (const _ of stream);
    await vi.waitFor(() => expect(runs).toHaveLength(2))
    const run = {
      responseId: 'chat_1',
      finishReasons: ['tool_calls'],
      tools: [{ name: 'search' }],
      usage: { inputTokens: 9, outputTokens: 4 },
    }
    expect(runs).toMatchObject([run, { ...run, timeToFirstChunkMs: expect.any(Number) }])
  })

  test('a client that stops at the end marker has not aborted', async () => {
    const chunk = {
      id: 'c',
      model: 'm',
      choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }],
    }
    reply = { events: [chunk, '[DONE]'], hang: true }
    const stream = await openai.chat.completions.create({
      model: 'gpt',
      messages: params.messages,
      stream: true,
    })
    for await (const { choices } of stream) if (choices[0].finish_reason) break
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0]).toMatchObject({ status: 'complete', usage: {} })
  })

  test('embeddings', async () => {
    reply = { json: { model: 'emb', data: [], usage: { prompt_tokens: 3, total_tokens: 3 } } }
    await openai.embeddings.create({ model: 'emb', input: 'x', encoding_format: 'float' })
    expect(runs).toMatchObject([{ operation: 'embeddings', usage: { inputTokens: 3 } }])
  })

  test('no connection is a failure', async () => {
    const offline = new OpenAI({
      baseURL: 'http://127.0.0.1:1',
      apiKey: 'x',
      fetch: ai.fetch,
      maxRetries: 0,
    })
    await expect(offline.responses.create({ model: 'gpt', input: 'x' })).rejects.toThrow()
    expect(runs).toMatchObject([{ status: 'failed', calls: 0 }])
  })
})

describe('fetch by hand', () => {
  test('reads the model from a Request, which stays usable', async () => {
    reply = { json: message }
    const body = JSON.stringify(params)
    const request = new Request(`${baseURL}/v1/messages`, { method: 'POST', body })
    const response = await ai.fetch(request)
    expect(await response.json()).toMatchObject({ id: 'msg_1' })
    expect(runs).toMatchObject([{ ...claudeRun, model: 'claude' }])
  })

  test('ends a chat stream by its marker, by its reason, or fails it', async () => {
    const run = async (text: string) => {
      const { createAI: create } = await import('../index.js')
      const results: AIRun[] = []
      const { fetch } = create({
        logger: createTestEmitter().emit,
        onRun: (result) => results.push(result),
        fetch: async () => new Response(text, { headers: { 'content-type': 'text/event-stream' } }),
      })
      await (await fetch('https://x.example/v1/chat/completions', { method: 'POST' })).text()
      return results.map((result) => result.status)
    }
    const chunk = (reason?: string) =>
      `data: ${JSON.stringify({ id: 'c', choices: [{ delta: { content: 'x' }, finish_reason: reason }] })}`
    expect(await run(`${chunk()}\n\ndata: [DONE]\n\n`)).toEqual(['complete'])
    // Without the last line break
    expect(await run(`${chunk()}\n\n${chunk('stop')}`)).toEqual(['complete'])
    expect(await run(`${chunk()}\n\n`)).toEqual(['failed'])
  })

  test('a chat stream with several choices ends when all have', async () => {
    const run = async (n: number, chunks: unknown[]) => {
      const results: AIRun[] = []
      const text = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')
      const { fetch } = createAI({
        logger: createTestEmitter().emit,
        onRun: (result) => results.push(result),
        fetch: async () => new Response(text, { headers: { 'content-type': 'text/event-stream' } }),
      })
      const body = JSON.stringify({ model: 'gpt', n })
      await (await fetch('https://x.example/v1/chat/completions', { method: 'POST', body })).text()
      return results[0].status
    }
    const chunk = (index: number, reason: string | null) => ({
      choices: [{ index, delta: { content: 'x' }, finish_reason: reason }],
    })
    expect(await run(2, [chunk(0, null), chunk(1, null), chunk(0, 'stop')])).toBe('failed')
    expect(await run(2, [chunk(0, 'stop')])).toBe('failed')
    expect(await run(2, [chunk(0, 'stop'), chunk(1, null), chunk(1, 'length')])).toBe('complete')
  })

  describe('a Request whose body stays open', () => {
    /** A request that sends the start of its body and never ends it */
    function open(signal?: AbortSignal, chunk = '{"model":"claude"') {
      const body = new ReadableStream({
        start: (controller) => controller.enqueue(new TextEncoder().encode(chunk)),
      })
      const init = { method: 'POST', body, signal, duplex: 'half' }
      return new Request('https://x.example/v1/messages', init)
    }
    function create(baseFetch: typeof fetch) {
      const results: AIRun[] = []
      const logger = createTestEmitter().emit
      const onRun = (run: AIRun) => void results.push(run)
      return { fetch: createAI({ logger, onRun, fetch: baseFetch }).fetch, results }
    }

    test('is sent at once and can be aborted', async () => {
      const abort = new AbortController()
      const base = vi.fn(
        (input: unknown) =>
          new Promise<Response>((_, reject) => {
            const { signal } = input as Request
            signal.addEventListener('abort', () => reject(signal.reason))
          }),
      )
      const { fetch, results } = create(base as unknown as typeof globalThis.fetch)
      const response = fetch(open(abort.signal))
      expect(base).toHaveBeenCalledOnce()
      setTimeout(() => abort.abort(), 10)
      await expect(response).rejects.toThrow(/abort/i)
      expect(results).toMatchObject([{ status: 'aborted' }])
    }, 2000)

    test('does not hold an answer that comes early', async () => {
      const base = async () => Response.json({ error: { message: 'no key' } }, { status: 401 })
      const { fetch, results } = create(base)
      expect((await fetch(open())).status).toBe(401)
      expect(results).toMatchObject([{ status: 'failed', model: 'unknown' }])
    }, 2000)

    test('is not kept in memory without a limit', async () => {
      let sent = 0
      const megabyte = new Uint8Array(1024 * 1024).fill(97)
      const body = new ReadableStream({
        pull(controller) {
          sent += 1
          controller.enqueue(megabyte)
        },
      })
      const init = { method: 'POST', body, duplex: 'half' }
      const request = new Request('https://x.example/v1/messages', init)
      const { fetch, results } = create(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100))
        return Response.json(message)
      })
      expect((await fetch(request)).status).toBe(200)
      expect(sent).toBeLessThan(40)
      expect(results).toMatchObject([{ status: 'complete', model: 'unknown' }])
    }, 5000)
  })

  test('cancelling a proxied stream keeps the usage in the request', async () => {
    const { emit, transport: log } = createTestEmitter()
    const { fetch } = createAI({ logger: emit, prices: { claude: { input: 10, output: 50 } } })
    reply = { events: claudeEvents.slice(0, 4), hang: true }
    const handler = instrumentFetch(
      (_request: Request) =>
        fetch(`${baseURL}/v1/messages`, { method: 'POST', body: JSON.stringify(params) }),
      { logger: emit },
    )
    const reader = (await handler(new Request('http://x/chat'))).body?.getReader()
    await reader?.read()
    await reader?.cancel()
    expect(log.entries.map((entry) => entry.message)).toEqual([
      'request_start',
      'ai_aborted',
      'request_aborted',
    ])
    expect(log.entries[2].context?.['ai.runs']).toBe(1)
  })
})
