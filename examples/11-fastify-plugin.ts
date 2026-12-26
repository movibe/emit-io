import Fastify from 'fastify'
import { loggerPlugin } from 'emit-io-fastify'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'

const app = Fastify({ disableRequestLogging: true })

const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

// loggerPlugin decorates every request with req.log_ — a child logger
// already bound with method, path and requestId — and logs the response time.
await app.register(loggerPlugin, { logger: emit })

app.get('/users/:id', async (req, reply) => {
  req.log_.info('fetching user', { userId: (req.params as { id: string }).id })

  // Simulate async work
  const user = { id: (req.params as { id: string }).id, name: 'Alice' }
  req.log_.debug('user fetched', { user })

  reply.send(user)
})

app.listen({ port: 3000 }, (err) => {
  if (err) {
    emit.fatal('Failed to start server', { err })
    process.exit(1)
  }
  emit.info('Server listening', { port: 3000 })
})
