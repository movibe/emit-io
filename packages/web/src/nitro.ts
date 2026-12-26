import type { EmitIoStrategy } from 'emit-io-core'
// TypeScript only loads a module to augment when something imports it
import type {} from 'h3'
import { getHeaderName, type LoggerOptions, type RequestTracker, trackRequest } from './tracker.js'

export type { LoggerOptions } from './tracker.js'

declare module 'h3' {
  interface H3EventContext {
    /** Child logger bound to requestId, method and path */
    logger: EmitIoStrategy
    requestId: string
  }
}

/** Nitro 2, which Nuxt 4 uses, runs on h3 v1 */
type Nitro2App = { h3App: { handler: any } }

type Nitro3App = {
  fetch(request: any): Response | Promise<Response>
  h3?: { config: { onError?: any } }
}

function trackNitro2({ h3App }: Nitro2App, options: LoggerOptions): void {
  const headerName = getHeaderName(options)
  const { handler } = h3App

  h3App.handler = async (event: any) => {
    const { req, res } = event.node
    // Nuxt renders its error page with a request to itself
    const isErrorPage = '__unenv__' in req && /\/__nuxt_error(\?|$)/.test(req.url)
    const tracker = trackRequest(
      {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        requestId: req.headers[headerName.toLowerCase()],
      },
      isErrorPage ? { ...options, autoLog: false } : options,
    )
    const { logger, requestId } = tracker.lifecycle
    Object.assign(event.context, { logger, requestId })
    res.setHeader(headerName, requestId)
    res.once('close', () => {
      if (!res.writableEnded) tracker.abort()
    })

    try {
      // Resolves when the response has been sent, streams included
      const result = await tracker.lifecycle.run(() => handler(event))
      tracker.end(res.statusCode)
      return result
    } catch (error) {
      const { statusCode, status = statusCode } = (error ?? {}) as Record<string, unknown>
      const sent = Number(statusCode ?? status) || 500
      tracker.report(error, sent)
      tracker.end(sent)
      // Gives the error page, which gets a copy of the headers, the same id
      req.headers[headerName.toLowerCase()] = requestId
      throw error
    }
  }
}

/** h3 v2 wraps what a handler threw in an HTTPError with `unhandled` and the original as `cause` */
function getThrown(error: any): unknown {
  if (!error?.unhandled) return error
  const { cause } = error
  // Node.js handlers are wrapped twice
  return (cause?.unhandled && !(cause instanceof Error) ? cause.cause : cause) ?? error
}

function trackNitro3(app: Nitro3App, options: LoggerOptions): void {
  const { fetch } = app
  const trackers = new WeakMap<object, RequestTracker>()

  const config = app.h3?.config
  if (config) {
    const { onError } = config
    config.onError = (error: unknown, event: any) => {
      trackers.get(event.context)?.report(getThrown(error))
      return onError?.(error, event)
    }
  }

  app.fetch = (request) => {
    // Nitro reads the hooks of a WebSocket from the response, which must stay as it is
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return fetch(request)

    const tracker = trackRequest(
      {
        method: request.method,
        url: request.url,
        requestId: request.headers.get(getHeaderName(options)),
      },
      options,
    )
    const { logger, requestId } = tracker.lifecycle
    // h3 uses this object as event.context
    request.context = Object.assign(request.context ?? {}, { logger, requestId })
    trackers.set(request.context, tracker)
    return tracker.respond(() => fetch(request), {
      signal: request.signal,
      waitUntil: request.waitUntil?.bind(request),
    })
  }
}

/** Server plugin for Nitro 2, Nitro 3 and Nuxt. */
export function loggerPlugin(options: LoggerOptions) {
  return (nitroApp: Nitro2App | Nitro3App): void => {
    if ('h3App' in nitroApp) trackNitro2(nitroApp, options)
    else trackNitro3(nitroApp, options)
  }
}
