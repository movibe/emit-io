import type { EmitIoStrategy } from 'emit-io-core'
import type { NextRequest } from 'next/server'
import { trackRequest } from './track-request.js'

export type RouteHandlerOptions = {
  logger: EmitIoStrategy
  /** Message logged when the request is handled (default 'route_handled') */
  eventName?: string
}

export type RouteHandler<TParams = unknown> = (
  req: NextRequest,
  ctx: { params: Promise<TParams> },
) => Promise<Response> | Response

/**
 * redirect(), notFound(), forbidden() and unauthorized() throw an error that Next.js turns into a
 * response, only in route handlers and pages: thrown in middleware or proxy it is a plain 500.
 * Returns the status of that response, or undefined for any other error.
 */
function getControlFlowStatus(err: unknown): number | undefined {
  const digest = (err as { digest?: unknown } | null | undefined)?.digest
  if (typeof digest !== 'string') return undefined
  const parts = digest.split(';')
  switch (parts[0]) {
    case 'NEXT_REDIRECT': // NEXT_REDIRECT;<type>;<url>;<status>;
      return Number(parts.at(-2)) || 307
    case 'NEXT_HTTP_ERROR_FALLBACK': // NEXT_HTTP_ERROR_FALLBACK;<status>
      return Number(parts[1]) || 404
    case 'NEXT_NOT_FOUND': // Next.js 14
      return 404
    default:
      return undefined
  }
}

export function instrumentRoute<TParams>(
  handler: RouteHandler<TParams>,
  options: RouteHandlerOptions,
): RouteHandler<TParams> {
  return async (req, ctx) =>
    trackRequest(
      req,
      {
        logger: options.logger,
        requestId: req.headers.get('x-request-id'),
        completed: options.eventName ?? 'route_handled',
        failed: 'route_failed',
        getThrownStatus: getControlFlowStatus,
      },
      () => handler(req, ctx),
    )
}
