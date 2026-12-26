// #region show
import * as Sentry from '@sentry/node'
import { EmitIoStrategy, JSONTransport } from 'emit-io-core'
import {
  PostHogProvider,
  SentryProvider,
} from 'emit-io-destinations'

Sentry.init({ dsn: process.env.SENTRY_DSN })

export const emit = new EmitIoStrategy({
  transports: [new JSONTransport()],
  providers: [
    new PostHogProvider({ apiKey: process.env.POSTHOG_KEY! }),
    new SentryProvider({ sentry: Sentry }),
  ],
})
// #endregion
