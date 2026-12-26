import type { EmitIoStrategy } from 'emit-io-core'
import type { HandleErrorFunction, MiddlewareFunction, RouterContext } from 'react-router'
import { getHeaderName, type LoggerOptions, type RequestTracker, trackRequest } from './tracker.js'

export type { LoggerOptions } from './tracker.js'

// createContext() of React Router returns such an object too. Importing it would load the router.
/** `context.get(loggerContext)` is the child logger bound to requestId, method and path */
export const loggerContext: RouterContext<EmitIoStrategy> = {}
export const requestIdContext: RouterContext<string> = {}

/** React Router may copy the request, but it passes on the same context */
const trackers = new WeakMap<object, RequestTracker>()

/** Server middleware for the root route. */
export function loggerMiddleware(options: LoggerOptions): MiddlewareFunction<Response> {
  return ({ request, context }, next) => {
    const tracker = trackRequest(
      {
        method: request.method,
        url: request.url,
        requestId: request.headers.get(getHeaderName(options)),
      },
      options,
    )
    trackers.set(context, tracker)
    context.set(loggerContext, tracker.lifecycle.logger)
    context.set(requestIdContext, tracker.lifecycle.requestId)
    return tracker.respond(next, { signal: request.signal })
  }
}

/** Bad requests reach handleError as an ErrorResponse around the error */
function getThrown(error: unknown): unknown {
  return (error as { internal?: boolean; error?: unknown } | null)?.internal
    ? ((error as { error?: unknown }).error ?? error)
    : error
}

/**
 * `handleError` for `entry.server`. React Router answers the errors of loaders, actions and
 * components itself and shows them only to this function, so without it `loggerMiddleware()` knows
 * the status but not the error. `handler` is your own function, if you have one.
 */
export function loggerHandleError(handler?: HandleErrorFunction): HandleErrorFunction {
  return (error, args) => {
    const tracker = trackers.get(args.context)
    tracker?.report(getThrown(error))
    if (handler) handler(error, args)
    // What React Router does without the function
    else if (!tracker && !args.request.signal.aborted) console.error(error)
  }
}
