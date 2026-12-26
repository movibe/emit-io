import { type EmitIoStrategy, type RequestLifecycle, startRequest } from 'emit-io-core'
import type { NextRequest } from 'next/server'

export function getErrorMessage(err: unknown): string {
  const message = (err as { message?: unknown } | null | undefined)?.message
  return typeof message === 'string' ? message : String(err)
}

export type TrackRequestOptions = {
  logger: EmitIoStrategy
  requestId: unknown
  /** Message logged when the request is handled */
  completed: string
  /** Message logged when the handler throws */
  failed: string
  /** Returns the status of the response Next.js builds from a thrown value that is not a failure */
  getThrownStatus?: (err: unknown) => number | undefined
}

/** Runs `handler` in the request context and logs its outcome with the messages given. */
export async function trackRequest<T extends Response>(
  req: NextRequest,
  options: TrackRequestOptions,
  handler: (lifecycle: RequestLifecycle) => T | Promise<T>,
): Promise<T> {
  const { method } = req
  const lifecycle = startRequest(options.logger, {
    method,
    url: req.nextUrl.pathname,
    requestId: options.requestId,
    // This package has its own message names, see below
    autoLog: false,
  })
  const { logger, path } = lifecycle
  const startedAt = Date.now()
  const outcome = (status: number) => ({
    method,
    path,
    status,
    durationMs: Date.now() - startedAt,
  })

  return lifecycle.run(async () => {
    try {
      const res = await handler(lifecycle)
      logger.info(options.completed, outcome(res.status))
      return res
    } catch (err) {
      const status = options.getThrownStatus?.(err)
      if (status !== undefined) logger.info(options.completed, outcome(status))
      else logger.error(options.failed, { ...outcome(500), error: getErrorMessage(err), err })
      throw err
    }
  })
}
