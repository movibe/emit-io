# emit-io-ai

AI observability for [emit-io-core](https://github.com/movibe/emit-io): one log entry per LLM operation with its tokens, cost, tools and latency, and the totals in the entry that ends the request. No runtime dependencies.

## Install

```bash
npm install emit-io-core emit-io-ai
```

## Quick Start

```typescript
import { createAI } from 'emit-io-ai'
import { EmitIoStrategy, JSONTransport } from 'emit-io-core'

export const emit = new EmitIoStrategy({ transports: [new JSONTransport()] })

export const ai = createAI({
  logger: emit,
  // US dollars per million tokens, from the price list of your provider
  prices: { 'my-model': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },
})
```

### AI SDK 7

Register the telemetry once, at startup. Every `generateText`, `streamText`, agent, structured output, embedding and rerank call is recorded, without wrapping models:

```typescript
import { registerTelemetry } from 'ai'

registerTelemetry(ai.telemetry)

await generateText({ model, prompt, telemetry: { functionId: 'support-chat' } }) // ai.name
```

`telemetry.integrations` of a call replaces the registered ones. AI SDK 6 and earlier have another telemetry interface: use `ai.startRun()` with them.

### Anthropic and OpenAI SDKs

```typescript
const anthropic = new Anthropic({ fetch: ai.fetch })
const openai = new OpenAI({ fetch: ai.fetch })
```

Messages, Responses, Chat Completions and Embeddings are recorded, whole or streamed. So are services with a compatible API: the provider is then the host name. Everything else goes through untouched.

- Each HTTP request is one run, so a retry of the SDK is another run.
- A timeout of the SDK is logged as `ai_aborted`: it cancels the request the same way your own `signal` does.
- A stream that ends before the answer is complete is logged as `ai_failed`.
- Chat Completions streams report tokens only with `stream_options: { include_usage: true }`.
- Do not give `ai.fetch` to a provider of the AI SDK that also has the telemetry: every call would count twice.

### Anything else

```typescript
const run = ai.startRun({ provider: 'ollama', model: 'my-model', name: 'summary' })
try {
  const answer = await callModel()
  run.call({ usage: { inputTokens: 120, outputTokens: 40 }, finishReason: 'stop' })
  run.end()
} catch (error) {
  run.fail(error)
  throw error
}
```

`run.tool()` records a tool and `run.abort()` a run the user gave up on. Only the first of `end`, `fail` and `abort` counts.

## What is logged

`ai_complete` (info), `ai_failed` (error, with the original error) or `ai_aborted` (info). The `gen_ai.*` names are those of the OpenTelemetry conventions, which are still marked as in development:

```json
{
  "message": "ai_complete",
  "requestId": "3f2504e0",
  "gen_ai.operation.name": "invoke_agent",
  "gen_ai.provider.name": "anthropic",
  "gen_ai.request.model": "my-model",
  "gen_ai.response.model": "my-model-2026-01-01",
  "gen_ai.response.id": "msg_01",
  "gen_ai.response.finish_reasons": ["tool-calls", "stop"],
  "gen_ai.response.time_to_first_chunk": 0.42,
  "gen_ai.usage.input_tokens": 1500,
  "gen_ai.usage.output_tokens": 150,
  "gen_ai.usage.cache_read.input_tokens": 800,
  "ai.name": "support-chat",
  "ai.calls": 2,
  "ai.cost_usd": 0.00228,
  "ai.tools": [{ "name": "search", "durationMs": 210 }],
  "durationMs": 1840
}
```

Inside a request logged by an emit-io adapter or `instrumentFetch`, the entry that ends the request also gets `ai.runs`, `ai.calls`, `ai.cost_usd`, `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens`, added up over all runs. An event stream (`text/event-stream`) ends its request when the stream ends, so its tokens are included. On Cloudflare Workers, pass `ctx` to the handler that `instrumentFetch` returns, so that the Worker stays alive until then.

## Cost

Each model call is priced with its own model: first by the exact model that answered, then by the one you asked for. Cached input uses `cacheRead` and `cacheWrite`, which default to the price of the input.

There is no built-in price list, because it would go stale without notice. When a call has no price or reports no tokens, the cost of its run and of its request is left out rather than being too low. So is the cost of a streamed answer that was cut short, whose tokens are those known until then. Reranking is such a call, because the AI SDK does not report its tokens.

## Content

Prompts and answers are not logged unless you ask for it:

```typescript
createAI({
  logger: emit,
  capture: {
    input: true, // ai.input
    output: true, // ai.output
    maxLength: 2000,
    transform: (text, kind) => removeNames(text),
  },
})
```

The mask of `emit-io-core` still applies to it. It covers credentials, cards and emails, not every kind of personal data. With the AI SDK, `telemetry: { recordInputs: false, recordOutputs: false }` leaves one call out. Error messages are always logged and may quote what was sent.

## Analytics and billing

```typescript
createAI({
  logger: emit,
  event: 'ai_generation', // to the analytics providers, subject to the analytics consent
  onRun: (run) => billing.add(run.usage, run.costUsd),
})
```

The event never has content or error messages. `onRun` runs synchronously after every run, with the numbers of [`AIRun`](./src/run.ts); an error it throws, or the rejection of a promise it returns, is reported through `console.error`.

## License

MIT
