// Cloudflare Worker without a framework. The same wrapper fits Bun, Deno and any other
// Web-standard fetch handler. Set the nodejs_compat flag in wrangler.toml: without it
// emit.info() inside the handler does not get the request context.
import { EmitIoStrategy, HTTPTransport, instrumentFetch, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new HTTPTransport({ url: 'https://logs.example.com/ingest', minLevel: LogLevelEnum.INFO }),
  ],
})

type WaitUntil = { waitUntil(promise: Promise<unknown>): void }

// Logs request_start and request_complete, or request_failed when the handler throws,
// and sets the x-request-id response header
const handle = instrumentFetch(
  async (request: Request) => {
    emit.info('request_received') // context: { requestId, method, path }
    return Response.json({ path: new URL(request.url).pathname })
  },
  { logger: emit },
)

export default {
  async fetch(request: Request, _env: unknown, ctx: WaitUntil): Promise<Response> {
    try {
      return await handle(request)
    } finally {
      // After the outcome was logged. Runs in the background, the response does not wait for it.
      ctx.waitUntil(emit.flush())
    }
  },
}
