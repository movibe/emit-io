import type { EmitIoStrategy } from 'emit-io-core'
import type { NextRequest, NextResponse } from 'next/server'
import { trackRequest } from './track-request.js'

const REQUEST_ID_HEADER = 'x-request-id'

export type MiddlewareOptions = {
  logger: EmitIoStrategy
  /** Falls back to the x-request-id header when it returns null or undefined */
  extractRequestId?: (req: NextRequest) => string | null | undefined
  /** Auto-emit pageview event on GET (default true) */
  trackPageviews?: boolean
}

function withRequestId<T extends Response>(res: T, requestId: string): T {
  try {
    res.headers.set(REQUEST_ID_HEADER, requestId)
    return res
  } catch {
    // Responses from Response.redirect() and fetch() have immutable headers
  }
  try {
    const copy = new Response(res.body, res)
    copy.headers.set(REQUEST_ID_HEADER, requestId)
    return copy as T
  } catch {
    // Response.error() cannot be copied: deliver it without the header
    return res
  }
}

/** Wraps the function exported from `middleware.ts`, or from `proxy.ts` in Next.js 16. */
export function withLogger<TResponse extends Response = NextResponse>(
  handler: (req: NextRequest) => Promise<TResponse> | TResponse,
  options: MiddlewareOptions,
) {
  const { logger, extractRequestId, trackPageviews = true } = options

  return async (req: NextRequest): Promise<TResponse> =>
    trackRequest(
      req,
      {
        logger,
        requestId: extractRequestId?.(req) ?? req.headers.get(REQUEST_ID_HEADER),
        completed: 'request',
        failed: 'request-failed',
      },
      async (lifecycle) => {
        const res = withRequestId(await handler(req), lifecycle.requestId)
        if (trackPageviews && req.method === 'GET') {
          lifecycle.logger.event('pageview' as any, { path: lifecycle.path })
        }
        return res
      },
    )
}
