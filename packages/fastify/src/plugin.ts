import { type EmitIoStrategy, type RequestLifecycle, startRequest } from 'emit-io-core'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import fp from 'fastify-plugin'

declare module 'fastify' {
  interface FastifyRequest {
    log_: EmitIoStrategy
    requestId: string
  }
}

export type LoggerPluginOptions = {
  logger: EmitIoStrategy
  /** Header name for request id, in any case (default 'x-request-id') */
  requestIdHeader?: string
  /** Auto log request start/end/abort (default true). Errors are always logged. */
  autoLog?: boolean
}

const pluginImpl: FastifyPluginAsync<LoggerPluginOptions> = async (fastify, opts) => {
  const headerName = (opts.requestIdHeader ?? 'x-request-id').toLowerCase()
  const lifecycles = new WeakMap<FastifyRequest, RequestLifecycle>()
  const { autoLog = true } = opts

  // Called by every hook: when an earlier plugin's onRequest hook replies or fails, Fastify skips
  // ours and goes straight to onError and onResponse.
  function lifecycleOf(req: FastifyRequest, reply: FastifyReply): RequestLifecycle {
    const existing = lifecycles.get(req)
    if (existing) return existing
    const lifecycle = startRequest(opts.logger, {
      method: req.method,
      url: req.url,
      requestId: req.headers[headerName],
      autoLog,
    })
    lifecycles.set(req, lifecycle)
    req.requestId = lifecycle.requestId
    req.log_ = lifecycle.logger
    reply.header(headerName, lifecycle.requestId)
    if (autoLog) {
      const startedAt = Date.now()
      // onResponse never runs when the client disconnects first
      let finished = false
      reply.raw.once('finish', () => {
        finished = true
      })
      reply.raw.once('close', () => {
        if (finished) return
        lifecycle.logger.info('request-aborted', { durationMs: Date.now() - startedAt })
      })
    }
    return lifecycle
  }

  fastify.decorateRequest('log_', null as any)
  fastify.decorateRequest('requestId', '')

  // Callback-style, because the rest of the request runs inside done()
  fastify.addHook('onRequest', (req, reply, done) => {
    lifecycleOf(req, reply).run(done)
  })

  fastify.addHook('onError', (req, reply, err, done) => {
    lifecycleOf(req, reply).fail(err)
    done()
  })

  fastify.addHook('onResponse', (req, reply, done) => {
    lifecycleOf(req, reply).complete(reply.statusCode)
    done()
  })
}

export const loggerPlugin = fp<LoggerPluginOptions>(pluginImpl, {
  name: 'emit-io-fastify',
  fastify: '4.x || 5.x',
})
