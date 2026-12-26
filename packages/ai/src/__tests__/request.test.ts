import { registerTelemetry, rerank, streamText } from 'ai'
import { MockLanguageModelV4, MockRerankingModelV4, simulateReadableStream } from 'ai/test'
import { instrumentFetch } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'
import { afterEach, expect, test } from 'vitest'
import { createAI } from '../index.js'

const registered = globalThis as { AI_SDK_TELEMETRY_INTEGRATIONS?: unknown }
afterEach(() => {
  registered.AI_SDK_TELEMETRY_INTEGRATIONS = undefined
})

test('registered once, the entry that ends a streamed request has the totals', async () => {
  const { emit, transport } = createTestEmitter()
  const ai = createAI({ logger: emit, prices: { m: { input: 1, output: 2 } } })
  registerTelemetry(ai.telemetry)

  const model = new MockLanguageModelV4({
    provider: 'openai.responses',
    modelId: 'm',
    doStream: async () => ({
      stream: simulateReadableStream({
        chunkDelayInMs: 1,
        chunks: [
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'hello' },
          { type: 'text-end', id: '1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
              inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 500, text: 500, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  })
  const handler = instrumentFetch(
    (_request: Request) => {
      emit.set({ plan: 'pro' })
      return streamText({ model, prompt: 'hi' }).toUIMessageStreamResponse()
    },
    { logger: emit },
  )
  const response = await handler(new Request('http://x/chat', { method: 'POST' }))
  expect(await response.text()).toContain('hello')

  expect(transport.entries.map((entry) => entry.message)).toEqual([
    'request-start',
    'ai-complete',
    'request-complete',
  ])
  const [start, run, end] = transport.entries
  expect(run.context?.requestId).toBe(start.context?.requestId)
  expect(end.context).toMatchObject({
    plan: 'pro',
    status: 200,
    'ai.runs': 1,
    'gen_ai.usage.input_tokens': 1000,
    'gen_ai.usage.output_tokens': 500,
    'ai.cost_usd': 0.002,
  })
})

test('reranking', async () => {
  const { emit, transport } = createTestEmitter()
  await rerank({
    model: new MockRerankingModelV4({
      provider: 'cohere.reranking',
      modelId: 'r',
      doRerank: async () => ({ ranking: [{ index: 0, relevanceScore: 1 }] }),
    }),
    documents: ['a'],
    query: 'q',
    telemetry: { integrations: [createAI({ logger: emit }).telemetry] },
  })
  expect(transport.entries).toHaveLength(1)
  expect(transport.entries[0].context).toMatchObject({
    'gen_ai.operation.name': 'rerank',
    'gen_ai.provider.name': 'cohere',
    'ai.calls': 1,
  })
})
