// #region show
import { instrumentFetch } from 'emit-io-core'
import { emit } from './setup'

const handle = instrumentFetch(
  async () => {
    emit.info('listing orders')
    return Response.json([])
  },
  { logger: emit },
)

type Context = { waitUntil(work: Promise<unknown>): void }

export default {
  async fetch(request: Request, _: unknown, ctx: Context) {
    try {
      return await handle(request)
    } finally {
      // The entries leave after the response does
      ctx.waitUntil(emit.flush())
    }
  },
}
// #endregion
