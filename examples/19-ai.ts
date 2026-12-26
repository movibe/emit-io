import { registerTelemetry, streamText } from 'ai'
import { createAI } from 'emit-io-ai'
import { EmitIoStrategy, instrumentFetch, JSONTransport } from 'emit-io-core'

const emit = new EmitIoStrategy({ transports: [new JSONTransport()] })

const ai = createAI({
  logger: emit,
  // US dollars per million tokens. Example values: use the price list of your provider.
  prices: { 'anthropic/claude-sonnet-5-6': { input: 3, output: 15, cacheRead: 0.3 } },
  onRun: (run) => emit.debug('usage', { tokens: run.usage, costUsd: run.costUsd }),
})

// Once, at startup: every call of the AI SDK 7 is logged as ai-complete, ai-failed or ai-aborted
registerTelemetry(ai.telemetry)

type Context = { waitUntil(promise: Promise<unknown>): void }

export default {
  // request-complete is logged when the stream ends, with the plan, the tokens and the cost
  fetch: instrumentFetch(
    async (request: Request, _env: unknown, _ctx: Context) => {
      const { prompt } = (await request.json()) as { prompt: string }
      emit.set({ user: { plan: 'pro' } })
      const result = streamText({
        model: 'anthropic/claude-sonnet-5-6',
        prompt,
        abortSignal: request.signal,
        telemetry: { functionId: 'support-chat' },
      })
      return result.toUIMessageStreamResponse()
    },
    { logger: emit },
  ),
}

// Without the AI SDK, give the fetch to the client of the provider:
//   new Anthropic({ fetch: ai.fetch })
//   new OpenAI({ fetch: ai.fetch })
