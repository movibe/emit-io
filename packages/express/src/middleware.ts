import { type EmitIoStrategy, type RequestLifecycle, startRequest } from 'emit-io-core'
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express'

declare global {
  namespace Express {
    interface Request {
      /** Child logger bound to requestId, method and path */
      log_: EmitIoStrategy
      requestId: string
    }
  }
}

type AnyEmitter = EmitIoStrategy<any, any, any, any, any, any>

export type LoggerMiddlewareOptions = {
  logger: AnyEmitter
  /** Header name for request id (default 'x-request-id') */
  requestIdHeader?: string
  /** Auto log request start/end (default true). Failures are always logged. */
  autoLog?: boolean
}

export type ErrorMiddlewareOptions = {
  /** Used for requests that failed before they reached loggerMiddleware */
  logger: AnyEmitter
}

type TrackedRequest = {
  lifecycle: RequestLifecycle
  /** Reports the error once the response has ended, when its real status is known */
  fail(err: unknown): void
}

const trackedRequests = new WeakMap<Request, TrackedRequest>()

function trackRequest(
  req: Request,
  res: Response,
  { logger, requestIdHeader = 'x-request-id', autoLog = true }: LoggerMiddlewareOptions,
): TrackedRequest {
  const lifecycle = startRequest(logger, {
    method: req.method,
    url: req.originalUrl,
    requestId: req.headers[requestIdHeader.toLowerCase()],
    autoLog,
  })
  const startedAt = Date.now()
  let failure: { err: unknown } | undefined
  let ended = false

  res.once('finish', () => {
    ended = true
    if (failure) lifecycle.fail(failure.err, res.statusCode)
    else lifecycle.complete(res.statusCode)
  })
  res.once('close', () => {
    if (ended) return
    ended = true
    if (failure) lifecycle.fail(failure.err)
    else if (autoLog) {
      lifecycle.logger.info('request-aborted', { durationMs: Date.now() - startedAt })
    }
  })

  const tracked: TrackedRequest = {
    lifecycle,
    fail(err) {
      // Express 5 forwards a rejection even when the handler has already responded
      if (ended) lifecycle.fail(err, res.statusCode)
      else failure = { err }
    },
  }
  trackedRequests.set(req, tracked)
  return tracked
}

/** Mount it first, so that everything after it runs in the context of the request. */
export function loggerMiddleware(options: LoggerMiddlewareOptions): RequestHandler {
  const { requestIdHeader = 'x-request-id' } = options

  return (req, res, next) => {
    const { lifecycle } = trackRequest(req, res, options)
    req.log_ = lifecycle.logger
    req.requestId = lifecycle.requestId
    res.setHeader(requestIdHeader, lifecycle.requestId)
    lifecycle.run(() => next())
  }
}

/**
 * Mount it after the routes and before your own error handler. The error is passed on unchanged,
 * and request-failed replaces the request-complete entry of the request.
 */
export function errorMiddleware({ logger }: ErrorMiddlewareOptions): ErrorRequestHandler {
  return (err, req, res, next) => {
    const tracked = trackedRequests.get(req) ?? trackRequest(req, res, { logger, autoLog: false })
    tracked.fail(err)
    next(err)
  }
}
