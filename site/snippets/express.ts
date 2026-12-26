// #region show
import {
  errorMiddleware,
  loggerMiddleware,
} from 'emit-io-express'
import express from 'express'
import { emit } from './setup'

const app = express()
app.use(loggerMiddleware({ logger: emit }))
app.get('/orders', (req, res) => {
  req.log_.info('listing orders')
  res.json([])
})
app.use(errorMiddleware({ logger: emit }))
// #endregion
