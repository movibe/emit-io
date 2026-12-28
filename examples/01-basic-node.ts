import { EmitIoStrategy, ConsoleTransport, JSONTransport, LogLevelEnum } from 'emit-io-core'

// Two transports in parallel: pretty console for dev, JSON for log aggregators
const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG, pretty: true }),
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

emit.debug('process_started', { env: process.env.NODE_ENV })
emit.info('server_started', { port: 3000 })
emit.warn('connection_retry', { attempts: 3 })
emit.error('database_error', { query: 'SELECT *', ms: 5000 })
emit.fatal('out_of_memory')

// Pass an Error as `err` to report its stack (warn, error and fatal)
emit.error('query_failed', { err: new Error('timeout'), table: 'users' })

// Flush transports and close gracefully
await emit.close()
