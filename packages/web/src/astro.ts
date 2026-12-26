import { type EmitIoStrategy, withHeader } from 'emit-io-core'
import { getHeaderName, type LoggerOptions, type RequestTracker, trackRequest } from './tracker.js'

export type { LoggerOptions } from './tracker.js'

declare global {
  namespace App {
    interface Locals {
      /** Child logger bound to requestId, method and path */
      logger: EmitIoStrategy
      requestId: string
    }
  }
}

type AstroContext = {
  request: Request
  locals: object
  isPrerendered?: boolean
}

/**
 * By request and by locals. Astro runs the middleware again to render 404.astro and 500.astro, with
 * new locals, and after a rewrite, with a new request.
 */
const trackers = new WeakMap<object, RequestTracker>()

/** `onRequest` middleware. Put it first in `sequence()`. */
export function loggerMiddleware(options: LoggerOptions) {
  return async (
    { request, locals, isPrerendered }: AstroContext,
    next: () => Promise<Response>,
  ) => {
    const running = trackers.get(request) ?? trackers.get(locals)
    // While building there is no client, and Astro warns when the headers are read
    const tracker =
      running ??
      trackRequest(
        {
          method: request.method,
          url: request.url,
          requestId: isPrerendered ? undefined : request.headers.get(getHeaderName(options)),
        },
        isPrerendered ? { ...options, autoLog: false } : options,
      )
    trackers.set(request, tracker)
    trackers.set(locals, tracker)
    const { logger, requestId, run } = tracker.lifecycle
    Object.assign(locals, { logger, requestId })
    if (running) return withHeader(await run(next), getHeaderName(options), requestId)
    return tracker.respond(next, { signal: request.signal })
  }
}
