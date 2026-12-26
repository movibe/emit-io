import type { IncomingMessage, ServerResponse } from 'node:http'
import { startRequest } from 'emit-io-core'
import type { EmitIoModuleOptions } from './options.js'

/** Express requests and, under Fastify, the raw ones, where @fastify/middie sets originalUrl */
type NestRequest = IncomingMessage & { originalUrl?: string }

export function createRequestMiddleware({
  logger,
  requestIdHeader = 'x-request-id',
  autoLog = true,
}: EmitIoModuleOptions) {
  return (req: NestRequest, res: ServerResponse, next: () => void): void => {
    const lifecycle = startRequest(logger, {
      method: req.method ?? '',
      // `url` is relative when the Nest application is mounted inside another Express application
      url: req.originalUrl ?? req.url ?? '',
      requestId: req.headers[requestIdHeader.toLowerCase()],
      autoLog,
    })
    const startedAt = Date.now()
    let ended = false

    res.setHeader(requestIdHeader, lifecycle.requestId)
    res.once('finish', () => {
      ended = true
      lifecycle.complete(res.statusCode)
    })
    res.once('close', () => {
      if (!ended && autoLog) {
        lifecycle.logger.info('request-aborted', { durationMs: Date.now() - startedAt })
      }
    })
    lifecycle.run(() => next())
  }
}
