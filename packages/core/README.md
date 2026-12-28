# emit-io-core

Core logging + analytics library for TypeScript — Node, browser, edge, React Native.

## Install

```bash
npm install emit-io-core
```

## Quick Start

```typescript
import {
  EmitIoStrategy,
  ConsoleTransport,
  JSONTransport,
  HTTPTransport,
  redact,
  sample,
  LogLevelEnum,
} from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG, pretty: true }),
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
  plugins: [
    redact({ paths: ['password', '*.secret'] }),
    sample({ rate: 0.1, levels: [LogLevelEnum.DEBUG] }),
  ],
  consent: { analytics: true, errors: true },
})

// Structured log levels
emit.debug('query_executed', { sql: 'SELECT 1', ms: 3 })
emit.info('server_started', { port: 3000 })
emit.warn('slow_response', { ms: 1200 })
emit.error('db_connection_lost', { host: 'pg-primary' })
emit.fatal('out_of_memory')

// Pass an Error as `err` and every transport reports its stack
emit.error('query_failed', { err, table: 'users' })

// Analytics error — writes to transport AND dispatches to providers
emit.captureError('auth', 'login_failed', true, new Error('bad token'), { userId: 'u-1' })

// Analytics event
emit.event('purchase', { orderId: 'x', total: 99 })

// Feature info (analytics + transport)
emit.logFeature('checkout', 'step_completed', { step: 2 })
```

## API

### `new EmitIoStrategy(config?)`

```typescript
interface EmitIoStrategyConfig {
  transports?: Transport[]
  providers?: AnalyticsProvider[]
  plugins?: Plugin[]
  consent?: { analytics?: boolean; errors?: boolean }
  mask?: boolean | MaskOptions // default true
  preInitBuffer?: { size?: number }
  emitAppOpenOnInit?: boolean
}
```

### Log level methods

| Method | Level | Description |
|---|---|---|
| `debug(msg, ctx?)` | DEBUG | Verbose debug output |
| `info(msg, ctx?)` | INFO | Informational |
| `warn(msg, ctx?)` | WARN | Warning |
| `error(msg, ctx?)` | ERROR | Structured error log |
| `fatal(msg, ctx?)` | FATAL | Fatal / process-ending |

`warn`, `error` and `fatal` move an `Error` passed as `ctx.err` to `entry.error`, so transports report its name, message, stack and cause.

### Analytics methods

| Method | Description |
|---|---|
| `captureError(feature, name, critical, err, extra?)` | Error to transports as `feature_name`, and to providers if the errors consent allows it |
| `event(name, properties?)` | Custom analytics event |
| `logFeature(feature, name, properties?)` | `INFO` entry `feature_name` to transports, subject to the analytics consent |
| `logScreen(name, params?)` | Screen / page view (`provider.screen`) |
| `setUser(user)` | Identify user (`provider.identify`, requires `id`) |

Names of logs and events are in English `snake_case`, such as `user_logged`. The core uses it for the ones it writes and sends yours as they are; `toSnakeCase(name)` converts one.

### Other methods

| Method | Description |
|---|---|
| `child(bindings)` | Returns a new logger that merges `bindings` into every entry and shares everything else with its parent |
| `set(fields)` | Add fields to the entry that ends the current request. Returns `false` outside a request |
| `audit(record)` | Write an audit record, see [Audit](#audit) |
| `getProvider(name)` | The provider with this name |
| `addTransport(t)` | Add a transport at runtime |
| `addPlugin(p)` | Add a plugin at runtime |
| `addProvider(p)` | Add a provider at runtime |
| `setConsent(state)` | Update consent flags |
| `getConsent()` | Read current consent state |
| `init()` | Initialize providers + flush pre-init buffer (once, for the logger and all its children) |
| `flush()` | Flush providers and transports; resolves when all have settled, waiting at most 5 seconds for the providers; never rejects |
| `close()` | `flush()`, then close every provider and transport; never rejects |
| `setContext(fields)` | Adds fields, such as `userId`, `sessionId` and `deviceId`, to every log, event, screen and error until `reset()`. For browsers and apps: on a server use `runWithContext()` |
| `reset()` | Forget the fields of `setContext()`, and the user on all providers |

A transport or provider that throws or rejects never affects your code or the other destinations: the failure is reported through `console.error`.

## Transports

All transports accept `enabled?: boolean` (default `true`). Set to `false` at construction or toggle at runtime to control delivery via feature flags.

### `ConsoleTransport`

```typescript
new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG, pretty: true })
// Disable console logging in production:
new ConsoleTransport({ enabled: process.env.NODE_ENV !== 'production' })
```

### `JSONTransport`

```typescript
new JSONTransport({ minLevel: LogLevelEnum.INFO })
// Custom write (e.g. file stream):
new JSONTransport({ write: (line) => fs.appendFileSync('app.log', line) })
```

### `HTTPTransport`

```typescript
new HTTPTransport({
  url: 'https://logs.example.com/ingest',
  minLevel: LogLevelEnum.WARN,
  enabled: process.env.NODE_ENV === 'production',
  batchSize: 50,
  flushIntervalMs: 5000,
  maxRetries: 3,
  retryBackoffMs: 1000,
  headers: { Authorization: 'Bearer token' },
  maxBufferSize: 10_000,
  onError: (error, droppedEntries) => {},
})
```

Network errors, timeouts, 408, 429 and 5xx are retried; other 4xx responses are not. At most `maxBufferSize` entries wait to be sent: beyond that the oldest are dropped and reported through `onError` and `console.error`.

### `DevToolsTransport`

```typescript
new DevToolsTransport({ url: 'ws://localhost:9999' })
// Only active in development:
new DevToolsTransport({ enabled: __DEV__ })
```

Connects via WebSocket to a devtools panel. Buffers entries while disconnected and drains on reconnect.

PostHog, OpenPanel, Sentry, Axiom, Datadog, Loki, ClickHouse, Better Stack and local files are in [`emit-io-destinations`](https://www.npmjs.com/package/emit-io-destinations).

## Plugins

### Masking

Secrets are masked in every log entry, after your plugins ran:

- the value of keys such as `password`, `token`, `apiKey`, `authorization`, `cookie` and `secret`
- in any text, including messages and stacks: private keys, JWTs, bearer tokens, the API keys of common providers, passwords in URLs, `token=...`, card numbers and emails

```typescript
new EmitIoStrategy({ mask: { email: false, keys: ['cpf'] } }) // keep emails, also mask cpf
new EmitIoStrategy({ mask: false })
```

It is a safety net that knows common formats, not a guarantee: a token of only small letters and dashes, for example, looks like words and stays, unless its key or an `Authorization:` before it gives it away. Analytics payloads are left as they are: use `redact` for them.

### Built-in plugins

Built-in plugins are plain `(entry: LogEntry) => LogEntry | null` functions. An entry is dropped when a plugin returns `null` or throws.

```typescript
import { redact, sample, rateLimit, normalizeStack } from 'emit-io-core'

redact({ paths: ['password', 'user.token', '*.secret'] })
sample({ rate: 0.05, levels: [LogLevelEnum.DEBUG] })
// Drops 90% of info, but never a slow request
sample({
  rate: 0.1,
  levels: [LogLevelEnum.INFO],
  keep: (entry) => Number(entry.context?.durationMs) > 1000,
})
rateLimit({ max: 100, windowMs: 1000 })
normalizeStack({ maxFrames: 10 })
```

`redact` also covers analytics payloads: event properties, screen params, `captureError` extra, and `logFeature` properties. Paths are relative to the payload; pass `events: false` to opt out. It does **not** cover `setUser`, which carries identity data you send on purpose.

The error of an entry is reached through `err` or `error`, for example `err.config.headers` or `err.cause.token`. When the `cause` of an error is a plain object, the paths also apply to it directly. `redact` does not look into the text of messages and stacks.

Your own plugins run on log entries only, unless they opt in:

```typescript
import type { Plugin } from 'emit-io-core'

const dropInternal: Plugin = (entry) => (entry.message.startsWith('_') ? null : entry)
dropInternal.events = true // entry.message is the event name, entry.context the payload
```

## Type-Safe Events

```typescript
declare module 'emit-io-core' {
  interface EventRegistry {
    purchase: { orderId: string; total: number }
    page_view: { path: string }
  }
}

emit.event('purchase', { orderId: 'x', total: 99 })  // typed
emit.event('unknown', {})  // TS error
```

## Child Loggers + ALS Context

```typescript
const reqLog = emit.child({ requestId: 'abc-123' })
reqLog.info('request_received')  // logs include requestId

import { runWithContext } from 'emit-io-core'
await runWithContext({ traceId: 'tx-1' }, async () => {
  reqLog.info('order_requested')  // merges traceId from ALS + requestId from binding
})
```

`runWithContext` uses `AsyncLocalStorage`, available on Node, Bun, edge runtimes and Cloudflare Workers with the `nodejs_compat` flag. `captureContext()` returns a function that runs a callback in the context of now, for work that ends in another one. Without `AsyncLocalStorage` (browsers, React Native, Workers without the flag) the callback runs but the context is not propagated; child bindings always work.

## HTTP Requests

`instrumentFetch` wraps a Web-standard fetch handler (Workers, Bun, Deno, SvelteKit and similar) with a request id, a request context and `request_start` / `request_complete` / `request_failed` logs:

```typescript
import { instrumentFetch } from 'emit-io-core'

export default {
  fetch: instrumentFetch(
    async (request, env, ctx) => {
      emit.info('request_received') // includes requestId, method and path
      return new Response('ok')
    },
    { logger: emit, requestIdHeader: 'x-request-id', autoLog: true },
  ),
}
```

`startRequest` is the building block, for frameworks without an adapter:

```typescript
const req = startRequest(emit, { method, url, requestId: headers['x-request-id'] })
try {
  await req.run(() => handle())
  req.complete(200)
} catch (err) {
  req.fail(err, 500)
}
```

### One entry for the whole request

`set()` collects what you learn along the way. It all goes into `request_complete`, or into the entry that says the request failed or was aborted:

```typescript
emit.set({ user: { id: 1 } })
emit.set({ user: { plan: 'pro' }, cart: { items: 3 } }) // plain objects are merged
emit.set((fields) => ({ queries: Number(fields.queries ?? 0) + 1 }))
```

It works in every emit-io adapter, on the base logger where the async context is available and always on the child logger of the request.

A `text/event-stream` response ends its request when the stream ends. On Workers, `instrumentFetch` keeps the Worker alive until then when the handler gets `ctx`, and then flushes the logger.

The query string is never logged. An incoming request id is used only when it has 1-128 characters from `A-Z a-z 0-9 . _ : / + = @ -`; otherwise a UUID is generated.

## Errors That Explain Themselves

```typescript
import { createError } from 'emit-io-core'

throw createError({
  message: 'Payment failed',
  code: 'PAYMENT_DECLINED',
  status: 402,
  why: 'The card was declined by the bank',
  fix: 'Ask for another payment method',
  link: 'https://example.com/runbooks/payments',
  cause: error,
})
```

The console, JSON, HTTP and OpenTelemetry outputs include these fields next to the message and the stack. All but `message` are optional.

## Audit

```typescript
emit.audit({
  action: 'invoice.refund',
  actor: { type: 'user', id: user.id },
  target: { type: 'invoice', id: 'inv_1' },
  changes: { before: { status: 'paid' }, after: { status: 'refunded' } },
})
```

Writes an `INFO` entry `audit` with the record in `context.audit`, plus an `id` and a time. `outcome` is `success` unless you say `failure` or `denied`. Plugins may change the record but not drop it, except when they throw, and consent does not apply. Masking does: use ids, not emails.

An entry of `info()` whose context only looks like a record does not reach `auditTrail()`.

`auditTrail(transport, { secret })` sends only these records to a transport, which must accept `INFO`. With a `secret` each record carries an HMAC-SHA-256 that covers it and the record before it. `verifyAuditTrail(records, secret)` returns the ones that were changed or that come after missing ones. There is one chain per process, and nothing in it tells that its last records were removed.

## Consent Gate

```typescript
emit.setConsent({ analytics: false })   // block events/identify/screen/logFeature
emit.setConsent({ analytics: true })    // re-enable after user consent
// Both default to true. Calls made while consent is denied are dropped, not sent later.
// Consent is shared with parent and child loggers, and checked again when the pre-init buffer is
// replayed: revoking it before or during init() discards the buffered events.
// errors: false → transport still receives the entry; providers do not
```

## Circuit Breaker

```typescript
import { circuitBreaker } from 'emit-io-core'

const safe = circuitBreaker(myProvider, {
  failureThreshold: 5,
  cooldownMs: 30_000,
  onStateChange: (state, name) => emit.warn('circuit', { state, name }),
})
new EmitIoStrategy({ providers: [safe] })
```

Throws and rejected promises both count as failures. After the cooldown a single trial call decides whether the circuit closes.

## Pre-Init Buffer

```typescript
const emit = new EmitIoStrategy({
  preInitBuffer: { size: 100 },
})

emit.event('signup')     // buffered

// Later, after async config is loaded:
emit.init()              // initializes the providers, then replays the buffer
```

Only analytics calls are buffered, and only with `preInitBuffer`: without it they go to the providers right away. When the buffer is full the oldest call is dropped. Log levels and `captureError()` are never buffered. `init()` also sends an `app_open` event, unless `emitAppOpenOnInit` is `false`.

## Test Helpers

```typescript
import { createTestEmitter } from 'emit-io-core/test'

const { emit, transport, provider } = createTestEmitter()
emit.info('hello', { x: 1 })
emit.event('purchase', { orderId: 'x' })
// transport.entries: LogEntry objects; provider.events: { name, properties } objects
```

## License

MIT
