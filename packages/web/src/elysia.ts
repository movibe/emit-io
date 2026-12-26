import type { Elysia } from 'elysia'
import { getHeaderName, type LoggerOptions, type RequestTracker, trackRequest } from './tracker.js'

export type { LoggerOptions } from './tracker.js'

const NEEDS_AOT =
  'emit-io-web/elysia: Elysia ignores wrap() with `aot: false`. Use instrumentFetch() of emit-io-core instead.'

/**
 * Elysia plugin. Use it before the routes and before your own `onError`, which stops the handlers
 * after it when it returns a response.
 */
export function loggerPlugin(options: LoggerOptions) {
  const trackers = new WeakMap<Request, RequestTracker>()

  return (app: Elysia) => {
    if (app.config.aot === false) throw new Error(NEEDS_AOT)

    return (
      app
        // Hooks run next to the handler, not around it, so they cannot give it an async context
        .wrap((fetch: any) => (request: any, ...rest: unknown[]) => {
          const tracker = trackRequest(
            {
              method: request.method,
              url: request.url,
              requestId: request.headers.get(getHeaderName(options)),
            },
            options,
          )
          trackers.set(request, tracker)
          return tracker.respond(() => fetch(request, ...rest), { signal: request.signal })
        })
        .onError({ as: 'global' }, ({ request, error }) => {
          trackers.get(request)?.report(error)
        })
        .derive({ as: 'global' }, ({ request }) => {
          const tracker = trackers.get(request)
          // The plugin is part of another plugin, and only the main app has `aot: false`
          if (!tracker) throw new Error(NEEDS_AOT)
          const { logger, requestId } = tracker.lifecycle
          return { logger, requestId }
        })
    )
  }
}
