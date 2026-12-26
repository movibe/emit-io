import { whenResponseEnds } from 'emit-io-core'
import { conversationToText } from './content.js'
import { type Answer, type Format, getFormat } from './formats.js'
import type { ModelCall, RunRecorder, StartRunOptions } from './run.js'

const HOSTS: Array<[host: RegExp, provider: string]> = [
  [/(^|\.)anthropic\.com$/, 'anthropic'],
  [/\.openai\.azure\.com$/, 'azure.ai.openai'],
  [/(^|\.)openai\.com$/, 'openai'],
]

const getProvider = (host: string): string =>
  HOSTS.find(([pattern]) => pattern.test(host))?.[1] ?? host

type ModelRequest = { model?: unknown; messages?: unknown; input?: unknown } & {
  system?: unknown
  instructions?: unknown
}

function parseJson(text: unknown): any {
  if (typeof text !== 'string') return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Undefined for a relative URL, which only a browser can resolve */
function parseUrl(url: string): URL | undefined {
  return URL.canParse(url) ? new URL(url) : undefined
}

/** The JSON body of the request, which is still sent as it is */
async function readRequest(input: unknown, init: RequestInit | undefined): Promise<ModelRequest> {
  if (init?.body != null || !(input instanceof Request)) return parseJson(init?.body) ?? {}
  try {
    return parseJson(await input.clone().text()) ?? {}
  } catch {
    // Already used: fetch() rejects it
    return {}
  }
}

function report(
  run: RunRecorder,
  answer: Answer,
  call?: Pick<ModelCall, 'isPartial' | 'timeToFirstChunkMs'>,
): void {
  const { id, model, finishReason, usage, tools, text, error } = answer
  run.call({ ...call, responseId: id, responseModel: model, finishReason, usage })
  for (const name of tools) run.tool({ name })
  if (error === undefined) run.end(text)
  else run.fail(new Error(error))
}

/** Calls `onData` for each payload of a server-sent event stream that goes through it. */
function tapEvents(onData: (data: string) => void): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder()
  let rest = ''
  const readLine = (line: string) => {
    if (line.startsWith('data:')) onData(line.slice(5).trim())
  }
  return new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(chunk)
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) readLine(line)
    },
    flush() {
      readLine(rest)
    },
  })
}

function observeStream(
  response: Response,
  format: Format,
  run: RunRecorder,
  startedAt: number,
  signal: AbortSignal | null | undefined,
): Response {
  const answer: Answer = { tools: [], text: '' }
  let timeToFirstChunkMs: number | undefined
  let hasEndMarker = false
  const tap = tapEvents((data) => {
    if (data === '[DONE]') hasEndMarker = true
    const event = parseJson(data)
    if (!event) return
    try {
      if (format.readEvent(event, answer)) timeToFirstChunkMs ??= performance.now() - startedAt
    } catch {
      // An event in an unknown shape must not break the stream of the user
    }
  })
  const observed = new Response(response.body?.pipeThrough(tap), response)
  return whenResponseEnds(observed, ({ aborted, error }) => {
    const isPartial = answer.finishReason === undefined && !hasEndMarker
    // The clients stop reading, which cancels the stream, after an error event or the last event
    if (answer.error !== undefined || !isPartial) {
      report(run, answer, { isPartial, timeToFirstChunkMs })
      return
    }
    // What was used until then is still billed
    if (answer.usage) {
      const { id: responseId, model: responseModel, usage } = answer
      run.call({ responseId, responseModel, usage, isPartial })
    }
    if (aborted || signal?.aborted) run.abort()
    else run.fail(error ?? new Error('The stream ended before the answer was complete'))
  })
}

/**
 * Wraps `baseFetch` for the clients of Anthropic, OpenAI and the services compatible with them:
 * every request that calls a model is one run. The rest goes through untouched.
 */
export function createFetch(
  startRun: (start: StartRunOptions) => RunRecorder,
  baseFetch: typeof fetch | undefined,
): typeof fetch {
  return async (input, init) => {
    const send = () => (baseFetch ?? globalThis.fetch)(input, init)
    const url = parseUrl(input instanceof Request ? input.url : String(input))
    const format = url && getFormat(url.pathname)
    if (!format) return send()

    const request = await readRequest(input, init)
    const { messages = request.input, system = request.instructions } = request
    const run = startRun({
      operation: format.operation,
      provider: getProvider(url.hostname),
      model: typeof request.model === 'string' ? request.model : 'unknown',
      input: () => conversationToText(system, messages),
    })
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const startedAt = performance.now()

    let response: Response
    try {
      response = await send()
    } catch (error) {
      if (signal?.aborted) run.abort()
      else run.fail(error)
      throw error
    }

    if (response.ok && response.headers.get('content-type')?.startsWith('text/event-stream')) {
      return observeStream(response, format, run, startedAt, signal)
    }

    try {
      const body = parseJson(await response.clone().text())
      if (!response.ok) {
        const detail = body?.error?.message ?? body?.message
        run.fail(new Error(`HTTP ${response.status}${detail ? `: ${detail}` : ''}`))
      } else if (body) {
        const answer: Answer = { tools: [], text: '' }
        format.read(body, answer)
        report(run, answer)
      } else {
        run.end()
      }
    } catch (error) {
      // The client gets the same error when it reads the response
      if (signal?.aborted) run.abort()
      else run.fail(error)
    }
    return response
  }
}
