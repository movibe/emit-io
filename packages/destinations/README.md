# emit-io-destinations

Where [emit-io-core](https://github.com/movibe/emit-io) sends logs, events and errors: PostHog, OpenPanel, Sentry, Axiom, Datadog, Grafana Loki, ClickHouse, Better Stack and local files. No runtime dependencies.

## Install

```bash
npm install emit-io-core emit-io-destinations
```

## Logs

```typescript
import { EmitIoStrategy } from 'emit-io-core'
import { AxiomTransport } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [new AxiomTransport({ dataset: 'api', token: process.env.AXIOM_TOKEN! })],
})
```

| Transport | Required | Also |
|-----------|----------|------|
| `AxiomTransport` | `dataset`, `token` | `url` |
| `BetterStackTransport` | `sourceToken` | `url`, the ingesting host of the source |
| `DatadogTransport` | `apiKey` | `site`, `service`, `tags` |
| `LokiTransport` | `url` | `labels`, `username`, `password`, `tenantId` |
| `ClickHouseTransport` | `url` | `table`, `database`, `username`, `password`, `toRow` |
| `SentryTransport` | `sentry` | `minLevel` (default `INFO`) |

All but Sentry are an `HTTPTransport` and take its options too: `batchSize`, `flushIntervalMs`, `maxRetries`, `minLevel`, `onError`... They run on Node, Bun, Deno and Workers. On Workers and in functions, call `emit.flush()` before the request ends (`ctx.waitUntil(emit.flush())`).

Do not use them in a browser: the key would be public. Send the logs to your server instead.

The fields of an entry are in `context`, so a query reads `context.requestId`. In Loki they are part of the line:

```logql
{service_name="api", level="error"} | json | context_requestId="abc"
```

### ClickHouse

The table `logs` has these columns. Pass `toRow` for others. An entry for which it throws is reported through `onError` and left out.

```sql
CREATE TABLE logs (
  timestamp DateTime64(3, 'UTC'),
  level LowCardinality(String),
  message String,
  context String, -- JSON
  error String    -- JSON
) ENGINE = MergeTree ORDER BY timestamp
TTL toDateTime(timestamp) + INTERVAL 30 DAY
```

### Files

Node, Bun and Deno only, so it has its own path:

```typescript
import { FileTransport } from 'emit-io-destinations/file'

new FileTransport({ dir: 'logs', maxFiles: 14 }) // logs/2026-01-31.ndjson
```

One file per day (UTC). Call `emit.close()` before the process exits, or the last lines may be lost. Read them with `npx emit-io-cli logs`.

## PostHog

On a server, with the project API key:

```typescript
import { PostHogProvider } from 'emit-io-destinations'

new EmitIoStrategy({
  providers: [new PostHogProvider({ apiKey: process.env.POSTHOG_KEY!, host: 'https://eu.i.posthog.com' })],
})
```

An event belongs to the `userId` of the request context, or to what `distinctId()` returns. Without either it is anonymous. `setUser()` updates that person in PostHog but does not change who later events belong to, because a server handles many users at once:

```typescript
runWithContext({ userId: user.id }, () => emit.event('purchase', { total: 10 }))
```

To connect the events of the server to the session in the browser, send `posthog.get_session_id()` in a header, put it in the same context, and tell the provider where it is:

```typescript
new PostHogProvider({ apiKey, sessionId: () => getContext()?.sessionId as string | undefined })
```

In a browser or app, pass your instance, which knows the current user:

```typescript
import posthog from 'posthog-js'

new PostHogProvider({ client: posthog })
```

`captureError()` becomes an `$exception` event. With [emit-io-ai](../ai) and its `event` option, every run becomes an `$ai_generation` or `$ai_embedding` event, which PostHog shows in its AI dashboards with model, tokens, cost and latency. The trace id is the request id. Prompts and answers are not sent.

## OpenPanel

On a server, with a client that has a secret:

```typescript
import { OpenPanelProvider } from 'emit-io-destinations'

new EmitIoStrategy({
  providers: [
    new OpenPanelProvider({
      clientId: process.env.OPENPANEL_CLIENT_ID!,
      clientSecret: process.env.OPENPANEL_CLIENT_SECRET!,
      // apiUrl: 'https://analytics.example.com/api', for a server of your own
    }),
  ],
})
```

In a browser, pass your instance:

```typescript
import { OpenPanel } from '@openpanel/web'

new OpenPanelProvider({ client: new OpenPanel({ clientId: '...' }) })
```

In React Native, the same with the native SDK:

```bash
npm install @openpanel/react-native
npx expo install expo-application expo-constants
```

```typescript
import { OpenPanel } from '@openpanel/react-native'

new OpenPanelProvider({
  client: new OpenPanel({
    clientId: '...',
    clientSecret: '...',
    // storage: AsyncStorage,  keeps the events of an offline device
    // networkInfo: NetInfo,   sends them when the connection is back
  }),
})
```

- An app has no web origin, so OpenPanel wants the secret. Anyone can read it from the app: use a client that can only write.
- `useScreenTracking()`, `useNavigationTracking()` and `useExpoRouterTracking()` of `emit-io-react-native` send the screens. Do not call `screenView()` too.
- The provider sends through your instance, so `flush()` does not wait for the delivery. The SDK retries by itself.
- `@openpanel/react-native` 1.5 does not list the newest Expo versions as peers. It works with Expo 58, but npm needs `--legacy-peer-deps`.

Users work as with PostHog: an event on a server belongs to the `userId` of the request context, or to what `profileId()` returns. Such an event has no location, unless you pass the address of the visitor as the property `__ip`.

With [emit-io-ai](../ai) and its `event` option, every run becomes an AI generation or embedding, without prompts and answers. Unknown token counts are sent as 0, because OpenPanel requires them. It has no error tracking: `captureError()` does not reach it.

## Sentry

Set up your Sentry SDK as usual and pass it in:

```typescript
import * as Sentry from '@sentry/node'
import { SentryProvider, SentryTransport } from 'emit-io-destinations'

Sentry.init({ dsn: process.env.SENTRY_DSN })

new EmitIoStrategy({
  providers: [new SentryProvider({ sentry: Sentry })], // issues
  transports: [new SentryTransport({ sentry: Sentry })], // logs
})
```

- `captureError()` creates an issue: `critical` is its level, `feature` and `name` are tags, and the latest events and screens are breadcrumbs.
- `logger.error()` only writes a log. It creates no issue.
- Logs need Sentry 9.41 or later. Versions 9 and 10 also need `enableLogs: true` in `Sentry.init()`.
- `@sentry/node` keeps console lines as breadcrumbs by default, so with a `ConsoleTransport` your logs, already masked, reach Sentry that way too. To turn it off: `Sentry.init({ integrations: (defaults) => defaults.filter(({ name }) => name !== 'Console') })`.

## Consent and masking

Events, users and errors follow `setConsent()`; logs do not depend on it. Secrets are masked in log entries, not in events: use `redact()` for those.

## License

MIT
