// #region show
import type { EmitIoStrategy } from 'emit-io-core'
import { loggerMiddleware } from 'emit-io-hono'
import { Hono } from 'hono'
import { emit } from './setup'

const app = new Hono<{
  Variables: { logger: EmitIoStrategy; requestId: string }
}>()
app.use('*', loggerMiddleware({ logger: emit }))

app.get('/orders', (c) => {
  c.get('logger').info('orders_listed')
  return c.json([])
})
// #endregion
