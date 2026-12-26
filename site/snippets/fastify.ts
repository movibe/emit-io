// #region show
import { loggerPlugin } from 'emit-io-fastify'
import Fastify from 'fastify'
import { emit } from './setup'

const app = Fastify()
await app.register(loggerPlugin, { logger: emit })

app.get('/orders', async (req) => {
  req.log_.info('listing orders')
  return []
})
// #endregion
