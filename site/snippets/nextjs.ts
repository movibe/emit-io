// #region show
import {
  createOnRequestError,
  instrumentRoute,
} from 'emit-io-next'
import { emit } from './setup'

// app/api/orders/route.ts
export const GET = instrumentRoute(
  async () => Response.json([]),
  {
    logger: emit,
    eventName: 'orders_listed',
  },
)

// instrumentation.ts
export const onRequestError = createOnRequestError({
  logger: emit,
})
// #endregion
