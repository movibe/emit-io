import { captureContext, type EmitIoStrategy } from 'emit-io-core'
import { type AIUsage, addUsage, getCost, type ModelPrice, roundCost } from './usage.js'

type AnyEmitter = EmitIoStrategy<any, any>

export type CaptureOptions = {
  /** Log what was sent to the model, as `ai.input` */
  input?: boolean
  /** Log what the model answered, as `ai.output` */
  output?: boolean
  /** Characters kept of each (default 2000) */
  maxLength?: number
  /** Changes the text before it is cut and logged, e.g. to remove personal data */
  transform?: (text: string, kind: 'input' | 'output') => string
}

export type AIOptions = {
  logger: AnyEmitter
  /**
   * Prices by model id. A call whose model is missing here has no cost, and neither has a run or a
   * request that includes it.
   */
  prices?: Record<string, ModelPrice>
  /** Content is not logged unless you ask for it */
  capture?: CaptureOptions
  /**
   * Also send every run to the analytics providers, as an event with this name. It is subject to
   * the analytics consent and never includes content or error messages.
   */
  event?: string
  /**
   * Called after every run is logged, e.g. to bill it. Nothing waits for the promise it may return.
   * Errors and rejections are reported through console.error.
   */
  onRun?: (run: AIRun) => unknown
  /** The fetch that `ai.fetch` calls (default: the global one) */
  fetch?: typeof fetch
}

export type AIRunStatus = 'complete' | 'failed' | 'aborted'

export type AIToolResult = {
  name: string
  durationMs?: number
  /** Present when the tool failed */
  error?: string
}

/** One operation, such as a `generateText()` call with all its steps. */
export type AIRun = {
  status: AIRunStatus
  /** `chat`, `invoke_agent`, `embeddings`... as in the OpenTelemetry conventions */
  operation: string
  /** What you called it, e.g. `telemetry.functionId` */
  name?: string
  provider: string
  model: string
  /** The exact model that answered last */
  responseModel?: string
  /** Of the last answer. Use it to link user feedback to the run. */
  responseId?: string
  /** One per model call */
  finishReasons: string[]
  /** Model calls */
  calls: number
  usage: AIUsage
  /** US dollars, only when every call has a price */
  costUsd?: number
  /** Tools the model asked for. The ones your code ran have a duration. */
  tools: AIToolResult[]
  durationMs: number
  /** Of the first call that streams */
  timeToFirstChunkMs?: number
  error?: unknown
}

export type StartRunOptions = {
  operation?: string
  name?: string
  provider: string
  model: string
  /** Logged only with `capture.input`. A function is called only then. */
  input?: string | (() => string)
}

export type ModelCall = {
  /** Default: the model of the run */
  model?: string
  responseModel?: string
  responseId?: string
  finishReason?: string
  usage?: AIUsage
  /** The answer was cut short, so `usage` is too low to have a cost */
  isPartial?: boolean
  timeToFirstChunkMs?: number
}

export type RunRecorder = {
  /** Records one answer of the model */
  call(call: ModelCall): void
  /** Records one tool that was requested or executed */
  tool(tool: { name: string; durationMs?: number; error?: unknown }): void
  /** Logs ai_complete. `output` is logged only with `capture.output`. */
  end(output?: string): void
  /** Logs ai_failed */
  fail(error: unknown): void
  /** Logs ai_aborted: the user or the client gave up */
  abort(): void
}

/** Observability must not break the AI call: this is code of the user, onRun or a transform. */
function reportFailure(error: unknown): void {
  console.error('[emit-io-ai] could not report a run:', error)
}

const MESSAGES = {
  complete: 'ai_complete',
  failed: 'ai_failed',
  aborted: 'ai_aborted',
} as const

export function getErrorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message
  return typeof message === 'string' ? message : String(error)
}

/** Flat, because the names with `gen_ai` are attribute names of the OpenTelemetry conventions */
function toFields(run: AIRun): Record<string, unknown> {
  const { usage, timeToFirstChunkMs } = run
  const fields: Record<string, unknown> = {
    'gen_ai.operation.name': run.operation,
    'gen_ai.provider.name': run.provider,
    'gen_ai.request.model': run.model,
    'gen_ai.response.model': run.responseModel,
    'gen_ai.response.id': run.responseId,
    'gen_ai.response.finish_reasons': run.finishReasons.length > 0 ? run.finishReasons : undefined,
    'gen_ai.response.time_to_first_chunk':
      timeToFirstChunkMs === undefined ? undefined : timeToFirstChunkMs / 1000,
    'gen_ai.usage.input_tokens': usage.inputTokens,
    'gen_ai.usage.output_tokens': usage.outputTokens,
    'gen_ai.usage.cache_read.input_tokens': usage.cacheReadTokens,
    'gen_ai.usage.cache_write.input_tokens': usage.cacheWriteTokens,
    'gen_ai.usage.reasoning.output_tokens': usage.reasoningTokens,
    'ai.name': run.name,
    'ai.calls': run.calls,
    'ai.cost_usd': run.costUsd,
    durationMs: run.durationMs,
  }
  for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key]
  return fields
}

/** Adds the run to the totals of the request, for the entry that ends it. */
function addToRequest(logger: AnyEmitter, { calls, usage, costUsd }: AIRun): void {
  logger.set((fields) => {
    const total = (key: string) => Number(fields[key] ?? 0)
    const isFirst = fields['ai.runs'] === undefined
    const previousCost = isFirst ? 0 : (fields['ai.cost_usd'] as number | undefined)
    return {
      'ai.runs': total('ai.runs') + 1,
      'ai.calls': total('ai.calls') + calls,
      'gen_ai.usage.input_tokens': total('gen_ai.usage.input_tokens') + (usage.inputTokens ?? 0),
      'gen_ai.usage.output_tokens': total('gen_ai.usage.output_tokens') + (usage.outputTokens ?? 0),
      // A partial sum would look like the whole cost, so one unknown cost makes the total unknown
      'ai.cost_usd':
        previousCost === undefined || costUsd === undefined
          ? undefined
          : roundCost(previousCost + costUsd),
    }
  })
}

export function createRunFactory(options: AIOptions): (start: StartRunOptions) => RunRecorder {
  const { logger, prices = {}, capture = {}, event, onRun } = options

  const captureText = (text: string, kind: 'input' | 'output'): string => {
    const { maxLength = 2000, transform } = capture
    const result = transform ? transform(text, kind) : text
    return result.length > maxLength ? `${result.slice(0, maxLength)}…` : result
  }

  return ({ operation = 'chat', name, provider, model, input }) => {
    // A stream ends outside the async context of the request it started in
    const inStartContext = captureContext()
    const startedAt = performance.now()
    const run: Omit<AIRun, 'status' | 'durationMs'> = {
      operation,
      name,
      provider,
      model,
      finishReasons: [],
      calls: 0,
      usage: {},
      tools: [],
    }
    let cost: number | undefined = 0
    let ended = false

    const finish = (status: AIRunStatus, extra: { output?: string; error?: unknown }) => {
      if (ended) return
      ended = true
      const result: AIRun = {
        ...run,
        status,
        costUsd: run.calls > 0 ? cost : undefined,
        durationMs: Math.round(performance.now() - startedAt),
        ...(status === 'failed' && { error: extra.error }),
      }
      const fields = toFields(result)

      const report = () => {
        const entry: Record<string, unknown> = { ...fields }
        if (result.tools.length > 0) entry['ai.tools'] = result.tools
        if (capture.input && input !== undefined) {
          entry['ai.input'] = captureText(typeof input === 'function' ? input() : input, 'input')
        }
        if (capture.output && extra.output) {
          entry['ai.output'] = captureText(extra.output, 'output')
        }
        if (status === 'failed') {
          const { error } = extra
          logger.error(MESSAGES.failed, { ...entry, error: getErrorMessage(error), err: error })
        } else {
          logger.info(MESSAGES[status], entry)
        }
        addToRequest(logger, result)
        if (event) {
          const tools = result.tools.map((tool) => tool.name)
          logger.event(event as any, { ...fields, status, ...(tools.length > 0 && { tools }) })
        }
        Promise.resolve(onRun?.(result)).catch(reportFailure)
      }
      try {
        inStartContext(report)
      } catch (error) {
        reportFailure(error)
      }
    }

    return {
      call(call) {
        run.calls++
        const usage = call.usage ?? {}
        run.usage = addUsage(run.usage, usage)
        run.responseModel = call.responseModel ?? run.responseModel
        run.responseId = call.responseId ?? run.responseId
        run.timeToFirstChunkMs ??= call.timeToFirstChunkMs
        if (call.finishReason) run.finishReasons.push(call.finishReason)
        // Each call at the price of its own model: a run may use several
        const price = prices[call.responseModel ?? ''] ?? prices[call.model ?? model]
        const callCost = call.isPartial ? undefined : getCost(usage, price)
        cost = cost === undefined || callCost === undefined ? undefined : roundCost(cost + callCost)
      },
      tool({ name, durationMs, error }) {
        run.tools.push({
          name,
          ...(durationMs !== undefined && { durationMs: Math.round(durationMs) }),
          ...(error !== undefined && { error: getErrorMessage(error) }),
        })
      },
      end: (output) => finish('complete', { output }),
      fail: (error) => finish('failed', { error }),
      abort: () => finish('aborted', {}),
    }
  }
}
