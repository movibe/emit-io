import express, { type NextFunction, type Request, type Response } from 'express'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { errorMiddleware, loggerMiddleware } from 'emit-io-express'

const emit = new EmitIoStrategy({
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

const app = express()

// First, so that everything after it runs in the context of the request
app.use(loggerMiddleware({ logger: emit }))
app.use(express.json())

app.get('/users/:id', async (req, res) => {
  req.log_.info('fetching user', { userId: req.params.id })
  res.json(await findUser(req.params.id))
})

app.get('/boom', () => {
  throw new Error('unexpected')
})

// After the routes: logs request-failed with the stack, then passes the error on
app.use(errorMiddleware({ logger: emit }))
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  res.status(500).json({ requestId: req.requestId })
})

async function findUser(id: string) {
  // No req needed: the async context adds requestId, method and path
  emit.info('querying user')
  return { id, name: 'Alice' }
}

app.listen(3000)
