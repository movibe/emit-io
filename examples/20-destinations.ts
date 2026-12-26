import * as Sentry from '@sentry/node'
import { circuitBreaker, EmitIoStrategy, LogLevelEnum, runWithContext } from 'emit-io-core'
import { AxiomTransport, PostHogProvider, SentryProvider } from 'emit-io-destinations'
import { FileTransport } from 'emit-io-destinations/file'

Sentry.init({ dsn: process.env.SENTRY_DSN })

const emit = new EmitIoStrategy({
  transports: [
    // Read them with: npx emit-io-cli logs -f
    new FileTransport({ dir: 'logs', maxFiles: 14 }),
    new AxiomTransport({
      dataset: 'api',
      token: process.env.AXIOM_TOKEN ?? '',
      minLevel: LogLevelEnum.INFO,
    }),
  ],
  providers: [
    new PostHogProvider({ apiKey: process.env.POSTHOG_KEY ?? '' }),
    circuitBreaker(new SentryProvider({ sentry: Sentry })),
  ],
})

// On a server, the user of an event comes from the context of the request
await runWithContext({ userId: 'u-1' }, async () => {
  emit.info('order created', { orderId: 'o-1' }) // file and Axiom
  emit.event('purchase', { total: 99 }) // PostHog
  emit.captureError('checkout', 'payment', false, new Error('declined')) // all of them
})

await emit.close()
