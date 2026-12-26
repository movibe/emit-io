import { EmitIoStrategy, HTTPTransport, runWithContext } from 'emit-io-core'

const entries = []
const emit = new EmitIoStrategy({
  transports: [{ name: 'memory', minLevel: 0, log: (entry) => void entries.push(entry) }],
})

const remote = new EmitIoStrategy({
  transports: [new HTTPTransport({ url: 'http://ingest.test/', flushIntervalMs: 60_000 })],
})

/** Sends one entry; with `abandon` the request ends without waiting for the delivery. */
function send(searchParams, ctx) {
  remote.info(searchParams.get('send'))
  const flushed = remote.flush()
  if (!searchParams.has('abandon')) ctx.waitUntil(flushed)
  return new Response('ok')
}

/** Logs after waiting `ms` inside the context of the request and returns the logged context. */
export default {
  async fetch(request, _env, ctx) {
    const { searchParams } = new URL(request.url)
    if (searchParams.has('send')) return send(searchParams, ctx)
    const id = searchParams.get('id')
    await runWithContext({ requestId: id }, async () => {
      await new Promise((resolve) => setTimeout(resolve, Number(searchParams.get('ms'))))
      emit.info(id)
    })
    return Response.json(entries.find((entry) => entry.message === id).context ?? {})
  },
}
