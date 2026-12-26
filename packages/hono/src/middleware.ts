import { type EmitIoStrategy, startRequest, whenResponseEnds } from 'emit-io-core'
import type { MiddlewareHandler } from 'hono'

export type LoggerMiddlewareOptions = {
  logger: EmitIoStrategy
  /** Header name for request id (default 'x-request-id') */
  requestIdHeader?: string
  /** Auto log request start/end (default true). Failures are always logged. */
  autoLog?: boolean
  /** Variable name in Hono context.set/get (default 'logger') */
  contextKey?: string
}

export function loggerMiddleware(opts: LoggerMiddlewareOptions): MiddlewareHandler {
  const headerName = opts.requestIdHeader ?? 'x-request-id'
  const contextKey = opts.contextKey ?? 'logger'

  return async (c, next) => {
    const lifecycle = startRequest(opts.logger, {
      method: c.req.method,
      url: c.req.path,
      requestId: c.req.header(headerName),
      autoLog: opts.autoLog,
    })

    c.set(contextKey as any, lifecycle.logger)
    c.set('requestId' as any, lifecycle.requestId)
    c.header(headerName, lifecycle.requestId)

    try {
      await lifecycle.run(() => next())
    } catch (err) {
      // Hono 4 lets thrown values that are not Errors through, and so does a failing onError
      lifecycle.fail(err, 500)
      throw err
    }

    const { status, headers } = c.res
    // Hono drops headers set before next() when the handler returns its own Response. A WebSocket
    // upgrade must be left alone.
    if (status !== 101 && !headers.has(headerName)) c.header(headerName, lifecycle.requestId)

    // Hono turns a thrown Error into a response before next() resolves and keeps it in c.error
    if (c.error && status >= 500) lifecycle.fail(c.error, status)
    else {
      const { res } = c
      const sent = whenResponseEnds(
        res,
        ({ aborted, error }) => {
          if (error !== undefined) lifecycle.fail(error, status)
          else if (aborted) lifecycle.abort()
          else lifecycle.complete(status)
        },
        {
          method: c.req.method,
          onStream: (ended) => {
            try {
              c.executionCtx.waitUntil(ended.then(() => opts.logger.flush()))
            } catch {
              // Only Workers and similar runtimes have an execution context
            }
          },
        },
      )
      if (sent !== res) {
        // Hono merges the headers of the current response into the one assigned
        c.res = undefined
        c.res = sent
      }
    }
  }
}
