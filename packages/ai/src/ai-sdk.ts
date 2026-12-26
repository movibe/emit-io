import { conversationToText } from './content.js'
import type { RunRecorder, StartRunOptions } from './run.js'

// The types of the AI SDK are not imported, so that the package works without it. These are the
// parts of its telemetry events that are read here.

type Usage = {
  inputTokens?: number
  outputTokens?: number
  inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number }
  outputTokenDetails?: { reasoningTokens?: number }
}

type StartEvent = {
  callId: string
  operationId?: string
  functionId?: string
  provider: string
  modelId: string
  instructions?: unknown
  messages?: unknown
}

type ModelCallEvent = {
  callId: string
  modelId: string
  finishReason?: string
  usage?: Usage
  responseId?: string
  performance?: { timeToFirstOutputMs?: number }
}

type ObjectStepEvent = {
  callId: string
  modelId: string
  finishReason?: string
  usage?: Usage
  response?: { id?: string; modelId?: string }
  msToFirstChunk?: number
}

type ToolEvent = {
  callId: string
  toolCall: { toolName: string }
  toolExecutionMs: number
  toolOutput: { type: string; error?: unknown }
}

type EndEvent = { callId: string; text?: unknown; finishReason?: string }

/** An implementation of the `Telemetry` interface of the AI SDK 7. */
export type AISDKTelemetry = {
  onStart(event: any): void
  onLanguageModelCallStart(event: any): void
  onLanguageModelCallEnd(event: any): void
  onObjectStepEnd(event: any): void
  onEmbedEnd(event: any): void
  onRerankEnd(event: any): void
  onToolExecutionEnd(event: any): void
  onEnd(event: any): void
  onAbort(event: any): void
  onError(event: any): void
}

/** Names of the OpenTelemetry conventions for the providers of the AI SDK, longest prefix first */
const PROVIDERS: Array<[prefix: string, name: string]> = [
  ['google.vertex', 'gcp.vertex_ai'],
  ['google-vertex', 'gcp.vertex_ai'],
  ['google', 'gcp.gemini'],
  ['amazon-bedrock', 'aws.bedrock'],
  ['bedrock', 'aws.bedrock'],
  ['azure', 'azure.ai.openai'],
  ['xai', 'x_ai'],
]

function getProviderName(provider: string): string {
  const known = PROVIDERS.find(([prefix]) => provider.startsWith(prefix))
  return known ? known[1] : provider.split('.')[0]
}

/** The gateway names the real provider in the model id: `anthropic/claude-opus-5-6`. */
function resolveModel(provider: string, modelId: string): { provider: string; model: string } {
  const slash = provider.startsWith('gateway') ? modelId.indexOf('/') : -1
  if (slash === -1) return { provider: getProviderName(provider), model: modelId }
  return { provider: getProviderName(modelId.slice(0, slash)), model: modelId.slice(slash + 1) }
}

function getOperation(operationId = ''): string {
  if (/embed/i.test(operationId)) return 'embeddings'
  if (/text|object|agent/i.test(operationId)) return 'invoke_agent'
  return operationId.replace(/^ai\./, '') || 'chat'
}

function toUsage(usage: Usage = {}) {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
  }
}

type OpenRun = { recorder: RunRecorder; provider: string; model: string }

/** The SDK reports nothing when a stream is dropped without being cancelled */
const MAX_OPEN_RUNS = 1000

export function createTelemetry(startRun: (start: StartRunOptions) => RunRecorder): AISDKTelemetry {
  const runs = new Map<string, OpenRun>()

  const close = (callId: string, finish: (recorder: RunRecorder) => void) => {
    const run = runs.get(callId)
    if (!run) return
    runs.delete(callId)
    finish(run.recorder)
  }

  return {
    onStart(event: StartEvent) {
      const { provider, model } = resolveModel(event.provider, event.modelId)
      const { instructions, messages } = event
      const recorder = startRun({
        operation: getOperation(event.operationId),
        name: event.functionId,
        provider,
        model,
        // Undefined with `recordInputs: false`
        input: messages ? () => conversationToText(instructions, messages) : undefined,
      })
      runs.set(event.callId, { recorder, provider: event.provider, model })
      if (runs.size > MAX_OPEN_RUNS) {
        const [oldest] = runs.keys()
        close(oldest, (abandoned) => abandoned.abort())
      }
    },
    onLanguageModelCallStart(event: { callId: string; provider: string; modelId: string }) {
      const run = runs.get(event.callId)
      // A step may use another model than the one the run started with
      if (run) run.model = resolveModel(event.provider, event.modelId).model
    },
    onLanguageModelCallEnd(event: ModelCallEvent) {
      const run = runs.get(event.callId)
      run?.recorder.call({
        model: run.model,
        responseModel: resolveModel(run.provider, event.modelId).model,
        responseId: event.responseId,
        finishReason: event.finishReason,
        usage: toUsage(event.usage),
        timeToFirstChunkMs: event.performance?.timeToFirstOutputMs,
      })
    },
    // generateObject and streamObject do not report their model calls
    onObjectStepEnd(event: ObjectStepEvent) {
      const run = runs.get(event.callId)
      run?.recorder.call({
        model: run.model,
        responseModel: resolveModel(run.provider, event.response?.modelId ?? event.modelId).model,
        responseId: event.response?.id,
        finishReason: event.finishReason,
        usage: toUsage(event.usage),
        timeToFirstChunkMs: event.msToFirstChunk,
      })
    },
    onEmbedEnd(event: { callId: string; usage?: { tokens?: number } }) {
      const tokens = event.usage?.tokens
      runs.get(event.callId)?.recorder.call({
        // NaN when the provider does not report it
        usage: { inputTokens: Number.isFinite(tokens) ? tokens : undefined },
      })
    },
    onRerankEnd({ callId }: { callId: string }) {
      // The SDK does not report the usage of reranking models
      runs.get(callId)?.recorder.call({})
    },
    onToolExecutionEnd({ callId, toolCall, toolExecutionMs, toolOutput }: ToolEvent) {
      runs.get(callId)?.recorder.tool({
        name: toolCall.toolName,
        durationMs: toolExecutionMs,
        ...(toolOutput.type === 'tool-error' && { error: toolOutput.error ?? 'unknown error' }),
      })
    },
    onEnd({ callId, finishReason, text }: EndEvent) {
      close(callId, (recorder) => {
        if (finishReason === 'error') recorder.fail(new Error('The model answered with an error'))
        else recorder.end(typeof text === 'string' ? text : undefined)
      })
    },
    onAbort({ callId }: { callId: string }) {
      close(callId, (recorder) => recorder.abort())
    },
    onError({ callId, error }: { callId: string; error: unknown }) {
      const isAbort = (error as { name?: unknown } | null | undefined)?.name === 'AbortError'
      close(callId, (recorder) => (isAbort ? recorder.abort() : recorder.fail(error)))
    },
  }
}
