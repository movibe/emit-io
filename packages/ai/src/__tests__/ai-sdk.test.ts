import {
  embedMany,
  generateObject,
  generateText,
  isStepCount,
  streamText,
  type Telemetry,
  tool,
} from 'ai'
import { MockEmbeddingModelV4, MockLanguageModelV4, simulateReadableStream } from 'ai/test'
import { getContext, startRequest } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { type AIOptions, type AIRun, createAI } from '../index.js'

const usage = (input: number, output: number, cacheRead = 0, reasoning = 0) => ({
  inputTokens: { total: input, noCache: input - cacheRead, cacheRead, cacheWrite: 0 },
  outputTokens: { total: output, text: output - reasoning, reasoning },
})
const finish = (unified: 'stop' | 'tool-calls') => ({ unified, raw: undefined })
const answer = (text: string, tokens = usage(100, 20), id = 'msg_1') => ({
  content: [{ type: 'text' as const, text }],
  finishReason: finish('stop'),
  usage: tokens,
  warnings: [],
  response: { id, modelId: 'model-a-2026', timestamp: new Date(0) },
})

function setup(options: Partial<AIOptions> = {}) {
  const { emit, transport, provider } = createTestEmitter()
  const runs: AIRun[] = []
  const ai = createAI({ logger: emit, onRun: (run) => runs.push(run), ...options })
  // Fails to compile when it stops implementing the interface of the SDK
  const integration: Telemetry = ai.telemetry
  return { emit, transport, provider, runs, ai, telemetry: { integrations: [integration] } }
}

const languageModel = (options: ConstructorParameters<typeof MockLanguageModelV4>[0]) =>
  new MockLanguageModelV4({ provider: 'anthropic.messages', modelId: 'model-a', ...options })

const streamOf = (...parts: any[]) => ({
  stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...parts] }),
})
const textStream = streamOf.bind(
  null,
  { type: 'response-metadata', id: 'msg_s', modelId: 'model-a-2026', timestamp: new Date(0) },
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta: 'hel' },
  { type: 'text-delta', id: '1', delta: 'lo' },
  { type: 'text-end', id: '1' },
  { type: 'finish', finishReason: finish('stop'), usage: usage(50, 10) },
)

describe('telemetry for the AI SDK', () => {
  test('logs a call with the OpenTelemetry names and no content', async () => {
    const { transport, telemetry } = setup({ prices: { 'model-a': { input: 3, output: 15 } } })
    await generateText({
      model: languageModel({ doGenerate: async () => answer('the answer') }),
      prompt: 'a private question',
      telemetry: { ...telemetry, functionId: 'support-chat' },
    })

    expect(transport.entries).toHaveLength(1)
    const [entry] = transport.entries
    expect(entry.message).toBe('ai-complete')
    expect(entry.context).toEqual({
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.provider.name': 'anthropic',
      'gen_ai.request.model': 'model-a',
      'gen_ai.response.model': 'model-a-2026',
      'gen_ai.response.id': 'msg_1',
      'gen_ai.response.finish_reasons': ['stop'],
      'gen_ai.usage.input_tokens': 100,
      'gen_ai.usage.output_tokens': 20,
      'gen_ai.usage.cache_read.input_tokens': 0,
      'gen_ai.usage.cache_write.input_tokens': 0,
      'gen_ai.usage.reasoning.output_tokens': 0,
      'ai.name': 'support-chat',
      'ai.calls': 1,
      'ai.cost_usd': 0.0006,
      durationMs: expect.any(Number),
    })
    expect(JSON.stringify(entry)).not.toMatch(/private question|the answer/)
  })

  test('an agent is one run: steps are added up and tools are timed', async () => {
    const { runs, transport, telemetry } = setup({
      prices: { 'model-a': { input: 1, output: 10, cacheRead: 0.1 } },
    })
    let step = 0
    await generateText({
      model: languageModel({
        doGenerate: async () => {
          if (step++ > 0) return answer('done', usage(1000, 100, 800, 40), 'msg_2')
          return {
            ...answer('', usage(500, 50)),
            content: ['search', 'broken'].map((toolName, i) => ({
              type: 'tool-call' as const,
              toolCallId: `c${i}`,
              toolName,
              input: '{"q":"x"}',
            })),
            finishReason: finish('tool-calls'),
          }
        },
      }),
      tools: {
        search: tool({ inputSchema: z.object({ q: z.string() }), execute: async () => 'found' }),
        broken: tool({
          inputSchema: z.object({ q: z.string() }),
          execute: async (): Promise<string> => {
            throw new Error('tool down')
          },
        }),
      },
      stopWhen: isStepCount(5),
      prompt: 'go',
      telemetry,
    })

    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({
      status: 'complete',
      calls: 2,
      finishReasons: ['tool-calls', 'stop'],
      responseId: 'msg_2',
      usage: { inputTokens: 1500, outputTokens: 150, cacheReadTokens: 800, reasoningTokens: 40 },
      // 500 + 200 uncached, 800 cached, 150 output
      costUsd: 0.00228,
    })
    expect(runs[0].tools).toHaveLength(2)
    expect(runs[0].tools).toEqual(
      expect.arrayContaining([
        { name: 'search', durationMs: expect.any(Number) },
        { name: 'broken', durationMs: expect.any(Number), error: 'tool down' },
      ]),
    )
    expect(transport.entries[0].context?.['ai.tools']).toEqual(runs[0].tools)
  })

  test('each step is priced with the model that ran it', async () => {
    const { runs, telemetry } = setup({
      prices: { 'model-a': { input: 1, output: 1 }, 'model-b': { input: 100, output: 100 } },
    })
    const call = { type: 'tool-call' as const, toolCallId: 'c', toolName: 'noop', input: '{}' }
    const versioned = (id: string) => ({ id, modelId: `${id}-2026`, timestamp: new Date(0) })
    await generateText({
      model: languageModel({
        doGenerate: async () => ({
          ...answer('', usage(1_000_000, 0)),
          content: [call],
          finishReason: finish('tool-calls'),
          response: versioned('model-a'),
        }),
      }),
      prepareStep: ({ stepNumber }) =>
        stepNumber === 0
          ? {}
          : {
              model: languageModel({
                modelId: 'model-b',
                doGenerate: async () => ({
                  ...answer('ok', usage(1_000_000, 0)),
                  response: versioned('model-b'),
                }),
              }),
            },
      tools: { noop: tool({ inputSchema: z.object({}), execute: async () => 1 }) },
      stopWhen: isStepCount(3),
      prompt: 'go',
      telemetry,
    })
    expect(runs[0]).toMatchObject({ model: 'model-a', responseModel: 'model-b-2026', costUsd: 101 })
  })

  test('a stream belongs to its request even when it is read outside of it', async () => {
    const { emit, transport, telemetry } = setup()
    const request = startRequest(emit, { method: 'POST', url: '/chat', requestId: 'r1' })
    const result = await request.run(async () =>
      streamText({
        model: languageModel({ doStream: async () => textStream() }),
        prompt: 'hi',
        telemetry,
      }),
    )
    expect(getContext()).toBeUndefined()
    expect(await result.text).toBe('hello')
    await vi.waitFor(() => expect(transport.entries).toHaveLength(2))
    request.complete(200)

    const [, run, completed] = transport.entries
    expect(run.context).toMatchObject({
      requestId: 'r1',
      'gen_ai.usage.input_tokens': 50,
      'gen_ai.response.time_to_first_chunk': expect.any(Number),
    })
    expect(completed).toMatchObject({
      message: 'request-complete',
      context: { 'ai.runs': 1, 'ai.calls': 1, 'gen_ai.usage.input_tokens': 50, status: 200 },
    })
  })

  test('requests that overlap do not mix their totals', async () => {
    const { emit, transport, telemetry } = setup({
      prices: { 'model-a': { input: 1, output: 0 } },
    })
    const serve = async (id: string, tokens: number, delay: number) => {
      const request = startRequest(emit, { method: 'POST', url: '/', requestId: id })
      await request.run(async () => {
        for (let i = 0; i < 2; i++) {
          await generateText({
            model: languageModel({
              doGenerate: async () => {
                await new Promise((resolve) => setTimeout(resolve, delay))
                return answer('x', usage(tokens, 1))
              },
            }),
            prompt: 'p',
            telemetry,
          })
        }
      })
      request.complete(200)
    }
    await Promise.all([serve('a', 1000, 8), serve('b', 5, 2)])
    const totals = transport.entries
      .filter((entry) => entry.message === 'request-complete')
      .map(({ context }) => [
        context?.requestId,
        context?.['ai.runs'],
        context?.['gen_ai.usage.input_tokens'],
        context?.['ai.cost_usd'],
      ])
    expect(totals.sort()).toEqual([
      ['a', 2, 2000, 0.002],
      ['b', 2, 10, 0.00001],
    ])
  })

  test('failures keep the original error', async () => {
    const { transport, telemetry } = setup()
    const boom = new Error('overloaded')
    const call = generateText({
      model: languageModel({
        doGenerate: async () => {
          throw boom
        },
      }),
      prompt: 'p',
      maxRetries: 0,
      telemetry,
    })
    await expect(call).rejects.toThrow('overloaded')
    expect(transport.entries).toHaveLength(1)
    expect(transport.entries[0]).toMatchObject({
      message: 'ai-failed',
      error: boom,
      context: { error: 'overloaded', 'ai.calls': 0 },
    })
    expect(transport.entries[0].context).not.toHaveProperty('ai.cost_usd')
  })

  test('an aborted stream is not an error', async () => {
    const { runs, transport, telemetry } = setup()
    const controller = new AbortController()
    const result = streamText({
      model: languageModel({
        doStream: async () => ({
          stream: simulateReadableStream({
            chunkDelayInMs: 5,
            chunks: [
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: '1' },
              ...Array.from({ length: 50 }, () => ({
                type: 'text-delta' as const,
                id: '1',
                delta: 'x',
              })),
            ],
          }),
        }),
      }),
      prompt: 'p',
      abortSignal: controller.signal,
      onError: () => {},
      telemetry,
    })
    for await (const _ of result.textStream) controller.abort()
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0].status).toBe('aborted')
    expect(transport.entries.map((entry) => entry.message)).toEqual(['ai-aborted'])
  })

  test('structured output and embeddings', async () => {
    const { runs, telemetry } = setup({ prices: { embed: { input: 1, output: 0 } } })
    await generateObject({
      model: languageModel({ doGenerate: async () => answer('{"n":1}') }),
      schema: z.object({ n: z.number() }),
      prompt: 'p',
      telemetry,
    })
    await embedMany({
      model: new MockEmbeddingModelV4({
        provider: 'openai.embedding',
        modelId: 'embed',
        maxEmbeddingsPerCall: 1,
        doEmbed: async () => ({ embeddings: [[1]], usage: { tokens: 7 }, warnings: [] }),
      }),
      values: ['a', 'b'],
      telemetry,
    })
    expect(runs).toMatchObject([
      { operation: 'invoke_agent', calls: 1, usage: { inputTokens: 100, outputTokens: 20 } },
      {
        operation: 'embeddings',
        provider: 'openai',
        calls: 2,
        usage: { inputTokens: 14 },
        costUsd: 0.000014,
      },
    ])
  })

  test('content is captured on request, cut and transformed', async () => {
    const { transport, telemetry } = setup({
      capture: {
        input: true,
        output: true,
        maxLength: 40,
        transform: (text) => text.replace('Maria', 'M.'),
      },
    })
    await generateText({
      model: languageModel({ doGenerate: async () => answer(`Hi Maria ${'x'.repeat(100)}`) }),
      instructions: 'Be kind',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'I am Maria' },
            { type: 'file', data: 'AAAA', mediaType: 'image/png' },
          ],
        },
      ],
      telemetry,
    })
    expect(transport.entries[0].context).toMatchObject({
      'ai.input': 'system: Be kind\n\nuser: I am M.\n[file]',
      'ai.output': `Hi M. ${'x'.repeat(34)}…`,
    })
  })

  test('the analytics event respects consent and has no content', async () => {
    const { emit, provider, telemetry } = setup({
      event: 'ai_generation',
      capture: { input: true, output: true },
    })
    const ask = () =>
      generateText({
        model: languageModel({ doGenerate: async () => answer('secret answer') }),
        prompt: 'secret question',
        telemetry,
      })
    await ask()
    emit.setConsent({ analytics: false })
    await ask()

    expect(provider.events).toHaveLength(1)
    expect(provider.events[0]).toMatchObject({
      name: 'ai_generation',
      properties: { status: 'complete', 'gen_ai.usage.input_tokens': 100 },
    })
    expect(JSON.stringify(provider.events)).not.toContain('secret')
  })

  test('the gateway is resolved to the provider and model behind it', () => {
    const { runs, ai } = setup()
    const event = { callId: 'c', provider: 'gateway', modelId: 'anthropic/claude-opus-5-6' }
    ai.telemetry.onStart({ ...event, operationId: 'ai.streamText' })
    ai.telemetry.onLanguageModelCallEnd({ ...event, usage: {} })
    ai.telemetry.onEnd(event)
    expect(runs[0]).toMatchObject({
      provider: 'anthropic',
      model: 'claude-opus-5-6',
      responseModel: 'claude-opus-5-6',
    })
  })

  test('streams that are never finished do not pile up', () => {
    const { runs, ai } = setup()
    for (let i = 0; i < 1010; i++) {
      ai.telemetry.onStart({ callId: `c${i}`, provider: 'openai', modelId: 'm' })
    }
    expect(runs.map((run) => run.status)).toEqual(Array(10).fill('aborted'))
  })
})
