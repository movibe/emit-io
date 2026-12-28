import { Elysia } from 'elysia'
import { ConsoleTransport, EmitIoStrategy } from 'emit-io-core'
import { loggerMiddleware } from 'emit-io-web/astro'
import { loggerPlugin as elysiaLogger } from 'emit-io-web/elysia'
import { loggerPlugin as nitroLogger } from 'emit-io-web/nitro'
import { loggerHandle, loggerHandleError } from 'emit-io-web/sveltekit'

const emit = new EmitIoStrategy({ transports: [new ConsoleTransport()] })

// SvelteKit: src/hooks.server.ts
export const handle = loggerHandle({ logger: emit })
export const handleError = loggerHandleError()

// Nuxt: server/plugins/emit-io.ts, inside defineNitroPlugin()
export const plugin = nitroLogger({ logger: emit })

// Astro: src/middleware.ts
export const onRequest = loggerMiddleware({ logger: emit })

// Elysia: before the routes
export const app = new Elysia()
  .use(elysiaLogger({ logger: emit }))
  .get('/orders/:id', ({ params, logger, requestId }) => {
    logger.info('order_requested', { id: params.id })
    emit.set({ orderId: params.id }) // part of request_complete
    return { requestId }
  })
