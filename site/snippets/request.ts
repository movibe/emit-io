import { createError } from 'emit-io-core'
import { emit } from './setup'

type User = { id: string; plan: string }
type Cart = { items: unknown[]; total: number }
declare function charge(
  cart: Cart,
): Promise<{ declined: boolean; orderId: string }>

// #region show
export async function checkout(user: User, cart: Cart) {
  emit.set({ user: { id: user.id, plan: user.plan } })
  emit.set({
    cart: {
      items: cart.items.length,
      total: cart.total,
    },
  })

  const payment = await charge(cart)
  if (payment.declined) {
    throw createError({
      message: 'Card declined',
      code: 'CARD_DECLINED',
      status: 402,
      why: 'The bank refused the charge',
      fix: 'Ask for another card',
    })
  }
  return payment.orderId
}
// #endregion
