import Fastify from 'fastify'
import { loggerPlugin } from 'emit-io-fastify'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'

const app = Fastify()

const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

// loggerPlugin decorates every request with req.log_ — a child logger
// already bound with method, path and requestId — and logs the response time.
await app.register(loggerPlugin, { logger: emit })

app.get('/users/:id', async (req, reply) => {
  req.log_.info('user_requested', { userId: (req.params as { id: string }).id })

  // Simulate async work
  const user = { id: (req.params as { id: string }).id, name: 'Alice' }
  req.log_.debug('user_fetched', { user })

  reply.send(user)
})

app.listen({ port: 3000 }, (err) => {
  if (err) {
    emit.fatal('failed_to_start_server', { err })
    process.exit(1)
  }
  emit.info('server_listening', { port: 3000 })
})
