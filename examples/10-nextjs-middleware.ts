// middleware.ts — placed at the root of your Next.js project.
// In Next.js 16 name the file proxy.ts and export `proxy` instead of `middleware`.
import { NextResponse } from 'next/server'
import { withLogger } from 'emit-io-next'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

// withLogger logs every request with status and duration, sets the x-request-id
// response header, and optionally tracks pageviews.
export const middleware = withLogger(
  async (req) => {
    // Runs in the request context: requestId, method and path are added to this entry
    emit.info('checking session', { hasCookie: req.cookies.has('session') })
    return NextResponse.next()
  },
  {
    logger: emit,
    trackPageviews: true,
  }
)

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
