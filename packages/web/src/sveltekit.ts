import type { EmitIoStrategy } from 'emit-io-core'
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

type RequestEvent = {
  request: Request
  url: URL
  locals: object
  platform?: unknown
}

type HandleInput<TEvent> = {
  event: TEvent
  resolve(event: TEvent, options?: any): Response | Promise<Response>
}

type HandleErrorInput = {
  error: unknown
  event: { request: Request }
}

/** SvelteKit copies the event on its way through the hooks, but not its request */
const trackers = new WeakMap<Request, RequestTracker>()

/** `redirect()` and `error()` throw objects with a status and a location or a body */
function getThrownStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || error instanceof Error) return undefined
  const { status } = error as { status?: unknown }
  return typeof status === 'number' && ('location' in error || 'body' in error) ? status : undefined
}

/** The execution context of the Cloudflare and Netlify adapters */
function getWaitUntil(platform: unknown) {
  const { ctx, context = ctx } = (platform ?? {}) as Record<string, any>
  if (typeof context?.waitUntil !== 'function') return undefined
  return (promise: Promise<unknown>): void => context.waitUntil(promise)
}

/**
 * `handle` hook. Put it first in `sequence()`, so that the other hooks run in the context of the
 * request.
 */
export function loggerHandle(options: LoggerOptions) {
  return function handle<TEvent extends RequestEvent>({
    event,
    resolve,
  }: HandleInput<TEvent>): Promise<Response> {
    const { request, locals } = event
    const tracker = trackRequest(
      {
        method: request.method,
        url: event.url.href,
        requestId: request.headers.get(getHeaderName(options)),
      },
      options,
    )
    trackers.set(request, tracker)
    const { logger, requestId } = tracker.lifecycle
    Object.assign(locals, { logger, requestId })
    return tracker.respond(() => resolve(event), {
      signal: request.signal,
      getThrownStatus,
      waitUntil: getWaitUntil(event.platform),
    })
  }
}

/** SvelteKit 3 describes the error with `kind`, SvelteKit 2 with `status` */
function getErrorStatus(input: object, result: unknown): number {
  const { kind, error, status } = input as { kind?: string; error: any; status?: number }
  if (kind === undefined) return status ?? 500
  // The object returned from the hook overrides the status in SvelteKit 3
  const own = (result as { status?: unknown } | undefined)?.status
  if (typeof own === 'number') return own
  return kind === 'unknown' ? 500 : (error?.status ?? 500)
}

/**
 * `handleError` hook. SvelteKit answers the errors of routes itself and shows them only to this
 * hook, so without it `loggerHandle()` knows the status but not the error. `handler` is your own
 * hook, if you have one.
 */
export function loggerHandleError<TInput extends HandleErrorInput, TResult = undefined>(
  handler?: (input: TInput) => TResult,
): (input: TInput) => TResult {
  return (input) => {
    const { error, event } = input
    const tracker = trackers.get(event.request)
    const report = (result?: unknown) => {
      if (tracker) tracker.report(error, getErrorStatus(input, result))
      // What SvelteKit does without the hook
      else if (!handler) console.error(error)
    }
    let result: TResult
    try {
      result = handler?.(input) as TResult
    } catch (hookError) {
      report()
      throw hookError
    }
    if (result instanceof Promise) {
      return result.then(
        (value) => {
          report(value)
          return value
        },
        (hookError) => {
          report()
          throw hookError
        },
      ) as TResult
    }
    report(result)
    return result
  }
}
