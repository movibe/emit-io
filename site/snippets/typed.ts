import type { EmitIoStrategy } from 'emit-io-core'

declare const emit: EmitIoStrategy
// #region show
declare module 'emit-io-core' {
  interface EventRegistry {
    purchase: { orderId: string; total: number }
  }
}

emit.event('purchase', { orderId: 'o_1', total: 99 })
// @ts-expect-error
emit.event('purchse', { orderId: 'o_1', total: 99 })
// #endregion
