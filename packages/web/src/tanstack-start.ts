import type { Register, RequestServerFn } from '@tanstack/react-start'
import type { EmitIoStrategy } from 'emit-io-core'
import { getHeaderName, type LoggerOptions, type RequestTracker, trackRequest } from './tracker.js'

export type { LoggerOptions } from './tracker.js'

export type LoggerContext = {
  /** Child logger bound to requestId, method and path */
  logger: EmitIoStrategy
  requestId: string
}

/** Function middleware gets the logger in its context, but not the request */
const trackers = new WeakMap<object, { tracker: RequestTracker; isServerFn: boolean }>()

/**
 * Request middleware, for `createMiddleware().server()`. Put it first in `requestMiddleware` of
 * `createStart()`.
 */
export function loggerMiddleware(
  options: LoggerOptions,
): RequestServerFn<Register, undefined, LoggerContext> {
  return async ({ request, handlerType, next }) => {
    const tracker = trackRequest(
      {
        method: request.method,
        url: request.url,
        requestId: request.headers.get(getHeaderName(options)),
      },
      options,
    )
    const { logger, requestId } = tracker.lifecycle
    trackers.set(logger, { tracker, isServerFn: handlerType === 'serverFn' })

    let result: any
    const response = await tracker.respond(
      async () => {
        result = await next({ context: { logger, requestId } })
        return result.response
      },
      {
        signal: request.signal,
        // Redirects and other responses can be thrown
        getThrownStatus: (error) => (error instanceof Response ? error.status : undefined),
      },
    )
    return { ...result, response }
  }
}

function isControlFlow(error: unknown): boolean {
  return (
    error instanceof Response || (error as { isNotFound?: boolean } | null)?.isNotFound === true
  )
}

/**
 * Function middleware, for `createMiddleware({ type: 'function' }).server()`. TanStack Start answers
 * the errors of server functions itself, so without it `loggerMiddleware()` knows the status but not
 * the error.
 */
export function loggerFunctionMiddleware() {
  return async <TResult>({
    context,
    next,
  }: {
    context: unknown
    next(): TResult
  }): Promise<Awaited<TResult>> => {
    try {
      return await next()
    } catch (error) {
      const { logger } = (context ?? {}) as Partial<LoggerContext>
      const request = logger && trackers.get(logger)
      if (request && !isControlFlow(error)) {
        // A call from the browser gets the error in a 200 response. While rendering, the page may
        // handle it, so there the status of the page decides.
        request.tracker.report(error, request.isServerFn ? 500 : undefined)
      }
      throw error
    }
  }
}
