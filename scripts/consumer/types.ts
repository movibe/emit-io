// Compiled as ESM, as CommonJS and with the bundler and node10 resolutions.
import { createAI } from 'emit-io-ai'
import { createError, EmitIoStrategy } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'
import { errorMiddleware, loggerMiddleware as express } from 'emit-io-express'
import { loggerPlugin } from 'emit-io-fastify'
import { loggerMiddleware as hono } from 'emit-io-hono'
import { EmitIoModule } from 'emit-io-nestjs'
import { withLogger } from 'emit-io-next'
import { OTelTransport } from 'emit-io-otel'
import { useAnalytics } from 'emit-io-react'
import { withAnalytics } from 'emit-io-react/server'
import { useScreenTracking } from 'emit-io-react-native'

declare module 'emit-io-core' {
  interface EventRegistry {
    purchase: { total: number }
  }
}

const logger = new EmitIoStrategy({ transports: [new OTelTransport()] })
logger.event('purchase', { total: 1 })
// @ts-expect-error unknown event
logger.event('unknown')
// @ts-expect-error wrong payload
logger.event('purchase', { total: '1' })

export const ai = createAI({
  logger,
  prices: { m: { input: 1, output: 2 } },
  fetch: createAI({ logger }).fetch,
})
export const error: Error = createError({ message: 'x', why: 'y' })
export const isOpen: boolean = logger.set({ a: 1 })

export const adapters = [
  express({ logger }),
  errorMiddleware({ logger }),
  hono({ logger }),
  EmitIoModule.forRoot({ logger }),
  withLogger(() => new Response(), { logger }),
]
export { createTestEmitter, loggerPlugin, useAnalytics, useScreenTracking, withAnalytics }
