import type { EmitIoStrategy } from 'emit-io-core'
import { getErrorMessage } from './track-request.js'

export type OnRequestErrorOptions = {
  logger: EmitIoStrategy
}

// Declared here because Next.js 14 has no such types, and 15 and 16 disagree on `routeType`
export type RequestErrorRequest = {
  readonly path: string
  readonly method: string
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>
}

export type RequestErrorContext = {
  readonly routerKind: string
  readonly routePath: string
  readonly routeType: string
  readonly renderSource?: string
  readonly revalidateReason?: string
}

export type OnRequestError = (
  error: unknown,
  request: RequestErrorRequest,
  context: RequestErrorContext,
) => Promise<void>

/**
 * Creates the `onRequestError` hook of `instrumentation.ts` (Next.js 15 and later). It logs every
 * server error Next.js catches as `request-failed` and flushes the logger.
 *
 * ```ts
 * export const onRequestError = createOnRequestError({ logger })
 * ```
 */
export function createOnRequestError({ logger }: OnRequestErrorOptions): OnRequestError {
  return async (error, request, context) => {
    const { routerKind, routePath, routeType, renderSource, revalidateReason } = context
    logger.error('request-failed', {
      method: request.method,
      path: request.path.replace(/[?#].*$/s, ''),
      routerKind,
      routePath,
      routeType,
      renderSource,
      revalidateReason,
      error: getErrorMessage(error),
      err: error,
    })
    // A serverless function may be frozen as soon as this resolves
    await logger.flush()
  }
}
