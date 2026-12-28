import { Hono } from 'hono'
import { loggerMiddleware } from 'emit-io-hono'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

type Variables = { logger: EmitIoStrategy; requestId: string }

const app = new Hono<{ Variables: Variables }>()

// loggerMiddleware attaches a child logger to the context for each request.
// Access it via c.get('logger') in route handlers.
app.use('*', loggerMiddleware({ logger: emit }))

app.get('/', (c) => {
  const log = c.get('logger')
  log.info('home_request_handled')
  return c.text('hello')
})

app.get('/items/:id', (c) => {
  const log = c.get('logger')
  log.info('item_requested', { itemId: c.req.param('id') })
  return c.json({ id: c.req.param('id'), name: 'Widget' })
})

export default app
