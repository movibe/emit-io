import * as Sentry from '@sentry/node'
// #region show
import {
  ConsoleTransport,
  EmitIoStrategy,
} from 'emit-io-core'
import {
  AxiomTransport,
  PostHogProvider,
  SentryProvider,
} from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport(),
    new AxiomTransport({
      dataset: 'api',
      token: process.env.AXIOM_TOKEN!,
    }),
  ],
  providers: [
    new PostHogProvider({ apiKey: process.env.POSTHOG_KEY! }),
    new SentryProvider({ sentry: Sentry }),
  ],
})
// #endregion
