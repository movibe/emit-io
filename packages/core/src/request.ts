import { bindRequest, type RequestFields, runWithContext } from './context.js'
import { settlesWithin } from './guard.js'
import { createId } from './id.js'
import type { EmitIoStrategy } from './index.js'

type AnyEmitter = EmitIoStrategy<any, any>

const DEFAULT_REQUEST_ID_HEADER = 'x-request-id'

export type StartRequestOptions = {
  method: string
  /** Absolute or relative; the query string and fragment are never logged */
  url: string
  /**
   * Incoming request id, usually a header value. Used only when it is a string of 1-128 letters,
   * digits or `. _ : / + = @ -`; anything else is replaced with a generated UUID.
   */
  requestId?: unknown
  /** Log request-start and request-complete (default true). Failures are always logged. */
  autoLog?: boolean
}

export type RequestLifecycle = {
  readonly requestId: string
  /** Request path without query string and fragment */
  readonly path: string
  /** Child logger bound to requestId, method and path */
  readonly logger: EmitIoStrategy
  /** Runs `fn` with requestId, method and path as context of every entry logged inside it */
  run<T>(fn: () => T): T
  /** What `logger.set()` has added so far. complete, fail and abort log it. */
  readonly fields: Readonly<Record<string, unknown>>
  /** Logs request-complete */
  complete(status: number): void
  /** Logs request-aborted: the client disconnected before the response ended */
  abort(): void
  /** Logs request-failed. `err` may be anything that was thrown. */
  fail(err: unknown, status?: number): void
}

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:/+=@-]{1,128}$/

function isSafeRequestId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value)
}

/** Not `new URL()`: it rejects relative URLs and reads the path `//foo/bar` as a host. */
function getPath(url: string): string {
  return url.replace(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i, '').replace(/[?#][\s\S]*$/, '') || '/'
}

function getErrorMessage(err: unknown): string {
  if (typeof err !== 'object' || err === null) return String(err)
  const { message } = err as { message?: unknown }
  // The value itself is logged as `err`, where redact() can reach it
  return typeof message === 'string' ? message : Object.prototype.toString.call(err)
}

/**
 * Starts the lifecycle of one HTTP request: request id, child logger, async context and the
 * request-start / request-complete / request-failed entries. Shared by all server adapters.
 */
export function startRequest(logger: AnyEmitter, options: StartRequestOptions): RequestLifecycle {
  const { method, url, autoLog = true } = options
  const requestId = isSafeRequestId(options.requestId) ? options.requestId : createId()
  const path = getPath(url)
  const context = { requestId, method, path }
  const child: EmitIoStrategy = logger.child(context)
  const request: RequestFields = { values: {}, open: true }
  bindRequest(context, request)
  bindRequest(child, request)
  const startedAt = Date.now()

  if (autoLog) child.info('request-start', { method, path })

  return {
    requestId,
    path,
    logger: child,
    run: (fn) => runWithContext(context, fn),
    get fields() {
      return request.values
    },
    complete(status) {
      request.open = false
      if (!autoLog) return
      const durationMs = Date.now() - startedAt
      child.info('request-complete', { ...request.values, status, durationMs })
    },
    abort() {
      request.open = false
      if (!autoLog) return
      child.info('request-aborted', { ...request.values, durationMs: Date.now() - startedAt })
    },
    fail(err, status) {
      request.open = false
      child.error('request-failed', {
        ...request.values,
        method,
        path,
        status,
        durationMs: Date.now() - startedAt,
        error: getErrorMessage(err),
        err,
      })
    },
  }
}

export type ResponseEnd = {
  /** The client disconnected before the end */
  aborted?: boolean
  /** What the body failed with */
  error?: unknown
}

export type ResponseEndOptions = {
  /** Of the request. The body of the answer to a HEAD is never read, so nothing waits for it. */
  method?: string
  /**
   * Called when it has to wait, with a promise that resolves after `onEnd`: use it to keep a
   * serverless function alive and flush the logger.
   */
  onStream?: (ended: Promise<void>) => void
}

/** How long a cancelled stream may take to clean up before the request ends without it */
const CANCEL_TIMEOUT_MS = 1000

/**
 * Calls `onEnd` when the response is done: at once, or for a server-sent event stream when its body
 * ends, so that what happens while streaming (such as the tokens of an AI answer) is still part of
 * the request. Send the response it returns.
 */
export function whenResponseEnds<T extends Response>(
  response: T,
  onEnd: (end: ResponseEnd) => void,
  { method, onStream }: ResponseEndOptions = {},
): T {
  const isStream = response.headers.get('content-type')?.startsWith('text/event-stream')
  if (!isStream || !response.body) {
    onEnd({})
    return response
  }
  if (method === 'HEAD') {
    onEnd({})
    // Whatever produces the stream would run on. A body that is in use is not ours to cancel.
    response.body.cancel().catch(() => {})
    return new Response(null, response) as T
  }

  let settle = () => {}
  onStream?.(
    new Promise((resolve) => {
      settle = resolve
    }),
  )
  let ended = false
  let cancelled = false
  const end = (result: ResponseEnd) => {
    if (ended) return
    ended = true
    onEnd(result)
    settle()
  }

  const reader = response.body.getReader()
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        // Cancelling also ends the read that was waiting
        if (cancelled) return
        if (!done) {
          controller.enqueue(value)
          return
        }
        end({})
        controller.close()
      } catch (error) {
        if (cancelled) return
        end({ error })
        controller.error(error)
      }
    },
    async cancel(reason) {
      cancelled = true
      const cancelling = reader.cancel(reason)
      // First the source, which may still add to the request, such as the usage of an AI call
      await settlesWithin(
        cancelling.catch(() => {}),
        CANCEL_TIMEOUT_MS,
      )
      end({ aborted: true })
      return cancelling
    },
  })
  return new Response(body, response) as T
}

/** The part of a Web-standard Request that instrumentFetch reads. */
export type FetchRequest = {
  readonly method: string
  readonly url: string
  readonly headers: { get(name: string): string | null }
}

export type InstrumentFetchOptions = {
  logger: AnyEmitter
  /** Header read from the request and set on the response (default 'x-request-id') */
  requestIdHeader?: string
  /** Log request-start and request-complete (default true). Failures are always logged. */
  autoLog?: boolean
}

/** Sets a header, on a copy if the headers of the response are immutable. Send the response it returns. */
export function withHeader(response: Response, name: string, value: string): Response {
  try {
    response.headers.set(name, value)
    return response
  } catch {
    // Responses from fetch() and Response.redirect() have immutable headers
  }
  try {
    const copy = new Response(response.body, response)
    copy.headers.set(name, value)
    return copy
  } catch {
    // Not reproducible, e.g. Response.error(): deliver it without the header
    return response
  }
}

/** Of the execution context, which Workers passes as the last argument */
function getWaitUntil(args: unknown[]): ((promise: Promise<unknown>) => void) | undefined {
  const ctx = args.at(-1) as { waitUntil?: unknown } | null | undefined
  if (typeof ctx?.waitUntil !== 'function') return undefined
  return (promise) => (ctx as { waitUntil(p: Promise<unknown>): void }).waitUntil(promise)
}

/**
 * Wraps a Web-standard fetch handler (Workers, Bun, Deno, SvelteKit and similar) with the request
 * lifecycle. Errors are logged and rethrown.
 *
 * ```ts
 * export default {
 *   fetch: instrumentFetch(async (request, env, ctx) => new Response('ok'), { logger }),
 * }
 * ```
 */
export function instrumentFetch<
  TRequest extends FetchRequest,
  TRest extends unknown[],
  TResponse extends Response | undefined,
>(
  handler: (request: TRequest, ...rest: TRest) => TResponse | Promise<TResponse>,
  options: InstrumentFetchOptions,
): (request: TRequest, ...rest: TRest) => Promise<TResponse> {
  const { logger, requestIdHeader = DEFAULT_REQUEST_ID_HEADER, autoLog } = options

  return async function (this: unknown, request, ...rest) {
    const lifecycle = startRequest(logger, {
      method: request.method,
      url: request.url,
      requestId: request.headers.get(requestIdHeader),
      autoLog,
    })
    try {
      const response = await lifecycle.run(() => handler.call(this, request, ...rest))
      if (!response) {
        // Bun handlers return undefined after server.upgrade()
        lifecycle.complete(101)
        return response
      }
      const sent = whenResponseEnds<Response>(
        response,
        ({ aborted, error }) => {
          if (error !== undefined) lifecycle.fail(error, response.status)
          else if (aborted) lifecycle.abort()
          else lifecycle.complete(response.status)
        },
        {
          method: request.method,
          onStream: (ended) => getWaitUntil(rest)?.(ended.then(() => logger.flush())),
        },
      )
      return withHeader(sent, requestIdHeader, lifecycle.requestId) as TResponse
    } catch (err) {
      lifecycle.fail(err, 500)
      throw err
    }
  }
}
