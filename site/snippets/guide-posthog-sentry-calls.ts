import { emit } from './emit'

declare const user: { id: string }
declare function charge(): Promise<{ id: string }>

// #region show
import { runWithContext } from 'emit-io-core'

await runWithContext({ userId: user.id }, async () => {
  try {
    const order = await charge()
    // PostHog gets an event of this user
    emit.event('purchase', { orderId: order.id, total: 99 })
    // Only the logs get this one
    emit.info('order_created', { orderId: order.id })
  } catch (error) {
    // Sentry gets an issue, PostHog an exception
    emit.captureError(
      'checkout',
      'payment',
      true,
      error as Error,
    )
  }
})
// #endregion
