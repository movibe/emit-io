declare function createOrder(
  cartId: string,
): Promise<{ id: string; total: number }>

// #region show
// app/api/checkout/route.ts
import { instrumentRoute } from 'emit-io-next'
import { after } from 'next/server'
import { emit } from '../../../lib/emit'

export const POST = instrumentRoute(
  async (request) => {
    // Events and logs leave after the response does
    after(() => emit.flush())

    const { cartId } = await request.json()
    const order = await createOrder(cartId)

    emit.set({ order: { id: order.id, total: order.total } })
    emit.event('purchase', {
      orderId: order.id,
      total: order.total,
    })
    return Response.json({ id: order.id })
  },
  { logger: emit, eventName: 'checkout' },
)
// #endregion
