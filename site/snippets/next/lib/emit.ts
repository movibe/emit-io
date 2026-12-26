// #region show
// lib/emit.ts
import { EmitIoStrategy, JSONTransport } from 'emit-io-core'
import { PostHogProvider } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [new JSONTransport()],
  providers: [
    new PostHogProvider({ apiKey: process.env.POSTHOG_KEY! }),
  ],
})
// #endregion
