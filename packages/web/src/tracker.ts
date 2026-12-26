import {
  type EmitIoStrategy,
  getContext,
  type RequestLifecycle,
  startRequest,
  whenResponseEnds,
  withHeader,
} from 'emit-io-core'

export type LoggerOptions = {
  logger: EmitIoStrategy<any, any>
  /** Header read from the request and set on the response (default 'x-request-id') */
  requestIdHeader?: string
  /** Log request-start and request-complete (default true). Failures are always logged. */
  autoLog?: boolean
}

export type RequestTracker = {
  readonly lifecycle: RequestLifecycle
  /**
   * Records an error that the framework answers itself, so that the request ends as failed.
   * Without a status it only counts when the response is a 5xx: the app may have handled the error.
   */
  report(error: unknown, status?: number): void
  end(status: number): void
  abort(): void
  /** Runs `next` in the context of the request and ends the request with its response */
  respond(next: () => Response | Promise<Response>, options?: RespondOptions): Promise<Response>
}

export type RespondOptions = {
  signal?: AbortSignal
  /** Status of the response that the framework builds from a thrown redirect or HTTP error */
  getThrownStatus?(error: unknown): number | undefined
  waitUntil?(promise: Promise<unknown>): void
}

export function getHeaderName(options: LoggerOptions): string {
  return options.requestIdHeader ?? 'x-request-id'
}

export function trackRequest(
  request: { method: string; url: string; requestId?: unknown },
  options: LoggerOptions,
): RequestTracker {
  const { logger, autoLog } = options
  const lifecycle = startRequest(logger, {
    method: request.method,
    url: request.url,
    // A request the app makes to itself while it handles another one shares its id
    requestId: getContext()?.requestId ?? request.requestId,
    autoLog,
  })
  const errors = new Map<unknown, number | undefined>()
  let ended = false

  const finish = (status: number | undefined, otherwise: () => void) => {
    if (ended) return
    ended = true
    const failures = [...errors].filter(([, own]) => (own ?? status ?? 0) >= 500)
    for (const [error, own] of failures) lifecycle.fail(error, own ?? status)
    if (failures.length === 0) otherwise()
  }

  const tracker: RequestTracker = {
    lifecycle,
    report(error, status) {
      if (errors.has(error)) return
      errors.set(error, status)
      if (ended && status !== undefined) lifecycle.fail(error, status)
    },
    end: (status) => finish(status, () => lifecycle.complete(status)),
    abort: () => finish(undefined, lifecycle.abort),
    async respond(next, { signal, getThrownStatus, waitUntil } = {}) {
      let response: Response
      try {
        response = await lifecycle.run(next)
      } catch (error) {
        const status = getThrownStatus?.(error)
        if (signal?.aborted && error === signal.reason) tracker.abort()
        else if (status !== undefined && status < 500) tracker.end(status)
        else {
          tracker.report(error, status ?? 500)
          tracker.end(status ?? 500)
        }
        throw error
      }

      const { status } = response
      const sent = whenResponseEnds(
        response,
        ({ aborted, error }) => {
          if (aborted) return tracker.abort()
          // The status was sent before the stream broke
          if (error !== undefined) finish(status, () => lifecycle.fail(error, status))
          else tracker.end(status)
        },
        {
          method: request.method,
          onStream: (stream) => waitUntil?.(stream.then(() => logger.flush())),
        },
      )
      return withHeader(sent, getHeaderName(options), lifecycle.requestId)
    },
  }
  return tracker
}
