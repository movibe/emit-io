// Assumes OTel SDK is initialized by your application before this module loads.
// See https://opentelemetry.io/docs/instrumentation/js/getting-started/nodejs/
import { EmitIoStrategy } from 'emit-io-core'
import { OTelProvider, OTelTransport } from 'emit-io-otel'

// OTelProvider maps analytics calls to OTel spans.
// OTelTransport maps log-level entries to OTel logs.
const emit = new EmitIoStrategy({
  providers: [new OTelProvider()],
  transports: [new OTelTransport()],
})
// new OTelProvider({ signal: 'logs' }) records them as log-based events, correlated to the
// active span, instead of creating a span for each one.

// Analytics event -> OTel span named "analytics.checkout-started"
emit.event('checkout-started', { sku: 'item-abc', amount: 99 })

// captureError -> OTel span with status ERROR and the exception + log with severity ERROR
emit.captureError('Payment', 'charge-failed', true, new Error('card declined'))

// Log-level calls -> OTel log records with matching severity
emit.info('Order processed', { orderId: 'ord-1' })
emit.error('DB timeout', { table: 'orders', ms: 5000 })

// Before exiting: waits until the SDK has exported what it has buffered
await emit.flush()
