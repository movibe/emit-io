// #region show
import { instrumentFetch } from 'emit-io-core'
import { emit } from './setup'

export default {
  fetch: instrumentFetch(
    async () => {
      emit.info('listing orders')
      return Response.json([])
    },
    { logger: emit },
  ),
}
// #endregion
