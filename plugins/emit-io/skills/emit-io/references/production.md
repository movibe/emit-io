# In production: queue, failures and shutdown

Read this before the first deploy, or when logs are missing or a tool is slow.

What goes to a vendor waits in a queue in memory and leaves in groups, also the events of `PostHogProvider` on a server. `OpenPanelProvider` sends one event per request. A good start for a server that answers requests:

```typescript
import { EmitIoStrategy, LogLevelEnum } from 'emit-io-core'
import { DatadogTransport } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [
    new DatadogTransport({
      apiKey: process.env.DD_API_KEY!,
      service: 'shop',
      minLevel: LogLevelEnum.INFO,
      batchSize: 50,
      flushIntervalMs: 5_000,
      timeoutMs: 2_000, // the default is 10 seconds
      maxRetries: 3,
      maxBufferSize: 10_000, // then the oldest are dropped
      onError: (error, dropped) => console.error(`lost ${dropped.length} log entries`, error),
    }),
  ],
})
```

- A failing tool never throws into the code of the app. It is reported on the console and in `onError`.
- A 408, a 429, a 5xx or no answer is tried again. Any other 4xx, such as a wrong key, is not.
- What waits in memory is lost in a crash. Use the database for money and orders, and `emit.audit()` with `auditTrail()` for who did what.

## Stop without losing entries

| Where | What to do |
|---|---|
| Node.js server | On `SIGTERM`, stop accepting requests, then `await emit.close()` |
| Workers | `ctx.waitUntil(emit.flush())` |
| Next.js 15.1 or later | `after(() => emit.flush())` |
| AWS Lambda | `await emit.flush()` before the return |
| React Native | `emit.flush()` when the app goes to the background |

## Volume

Drop what nobody reads, but keep failures and slow requests:

```typescript
import { LogLevelEnum, sample } from 'emit-io-core'

export const keepUseful = sample({
  rate: 0.1,
  levels: [LogLevelEnum.INFO],
  keep: (entry) => Number(entry.context?.durationMs) > 1000,
})
```

Pass it in `plugins`. Each entry is chosen alone, so tell the user that a request may keep only some of its lines.
