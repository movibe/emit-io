import { runWithContext } from './context.js'
import type { EmitIoStrategy } from './index.js'

type AnyEmitter = EmitIoStrategy<any, any, any, any, any, any>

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
  /** Logs request-complete */
  complete(status: number): void
  /** Logs request-failed. `err` may be anything that was thrown. */
  fail(err: unknown, status?: number): void
}

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:/+=@-]{1,128}$/

function isSafeRequestId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_REQUEST_ID.test(value)
}

function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  // Browsers on plain http, React Native and Node 18. The id has to be unique, not secret.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const n = Math.floor(Math.random() * 16)
    return (c === 'x' ? n : (n & 0x3) | 0x8).toString(16)
  })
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
  const requestId = isSafeRequestId(options.requestId) ? options.requestId : createRequestId()
  const path = getPath(url)
  const context = { requestId, method, path }
  const child: EmitIoStrategy = logger.child(context)
  const startedAt = Date.now()

  if (autoLog) child.info('request-start', { method, path })

  return {
    requestId,
    path,
    logger: child,
    run: (fn) => runWithContext(context, fn),
    complete(status) {
      if (autoLog) child.info('request-complete', { status, durationMs: Date.now() - startedAt })
    },
    fail(err, status) {
      child.error('request-failed', {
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

function withHeader(response: Response, name: string, value: string): Response {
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
      lifecycle.complete(response.status)
      return withHeader(response, requestIdHeader, lifecycle.requestId) as TResponse
    } catch (err) {
      lifecycle.fail(err, 500)
      throw err
    }
  }
}
