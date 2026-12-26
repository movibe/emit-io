import { type AISDKTelemetry, createTelemetry } from './ai-sdk.js'
import { createFetch } from './fetch.js'
import { type AIOptions, createRunFactory, type RunRecorder, type StartRunOptions } from './run.js'

export type AI = {
  /**
   * Telemetry integration for the AI SDK 7. Register it once and every call is recorded:
   * `registerTelemetry(ai.telemetry)`.
   */
  readonly telemetry: AISDKTelemetry
  /**
   * A fetch for the clients of Anthropic, OpenAI and compatible services:
   * `new Anthropic({ fetch: ai.fetch })`. Do not pass it to a provider of the AI SDK that also has
   * the telemetry, or every call counts twice.
   */
  readonly fetch: typeof fetch
  /** Records a run by hand, for any other library */
  startRun(options: StartRunOptions): RunRecorder
}

/**
 * Logs every LLM operation as one entry with its tokens, cost, tools and latency, and adds the
 * totals to the entry that ends the request. Create it once, next to the logger.
 *
 * ```ts
 * export const ai = createAI({
 *   logger,
 *   prices: { 'my-model': { input: 3, output: 15, cacheRead: 0.3 } },
 * })
 * registerTelemetry(ai.telemetry)
 * ```
 */
export function createAI(options: AIOptions): AI {
  const startRun = createRunFactory(options)
  return {
    telemetry: createTelemetry(startRun),
    fetch: createFetch(startRun, options.fetch),
    startRun,
  }
}

export type { AISDKTelemetry } from './ai-sdk.js'
export type {
  AIOptions,
  AIRun,
  AIRunStatus,
  AIToolResult,
  CaptureOptions,
  ModelCall,
  RunRecorder,
  StartRunOptions,
} from './run.js'
export type { AIUsage, ModelPrice } from './usage.js'
