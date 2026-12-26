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
emit.debug('query executed', { sql: 'SELECT 1', ms: 3 })
emit.info('server started', { port: 3000 })
emit.warn('slow response', { ms: 1200 })
emit.error('db connection lost', { host: 'pg-primary' })
emit.fatal('out of memory')

// Pass an Error as `err` and every transport reports its stack
emit.error('query failed', { err, table: 'users' })

// Analytics error — writes to transport AND dispatches to providers
emit.captureError('Auth', 'login_failed', true, new Error('bad token'), { userId: 'u-1' })

// Analytics event
emit.event('purchase', { orderId: 'x', total: 99 })

// Feature info (analytics + transport)
emit.logFeature('Checkout', 'step_completed', { step: 2 })
```

## API

### `new EmitIoStrategy(config?)`

```typescript
interface EmitIoStrategyConfig {
  transports?: Transport[]
  providers?: AnalyticsProvider[]
  plugins?: Plugin[]
  consent?: { analytics?: boolean; errors?: boolean }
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
| `captureError(feature, name, critical, err, extra?)` | Error to transports, and to providers if the errors consent allows it |
| `event(name, properties?)` | Custom analytics event |
| `logFeature(feature, name, properties?)` | `INFO` entry to transports, subject to the analytics consent |
| `logScreen(name, params?)` | Screen / page view (`provider.screen`) |
| `setUser(user)` | Identify user (`provider.identify`, requires `id`) |

`setUserId`, `setUserProperty`, `setUserProperties`, `logBeginCheckout`, `logPaymentSuccess` and `network` only reach strategies passed through the deprecated constructor array. Providers do not receive them: use `setUser()` and `event()`.

### Other methods

| Method | Description |
|---|---|
| `child(bindings)` | Returns a new logger that merges `bindings` into every entry and shares everything else with its parent |
| `addTransport(t)` | Add a transport at runtime |
| `addPlugin(p)` | Add a plugin at runtime |
| `addProvider(p)` | Add a provider at runtime |
| `setConsent(state)` | Update consent flags |
| `getConsent()` | Read current consent state |
| `init()` | Initialize providers + flush pre-init buffer (once, for the logger and all its children) |
| `flush()` | Flush providers and transports; resolves when all have settled, waiting at most 5 seconds for the providers; never rejects |
| `close()` | `flush()`, then close every transport; never rejects |
| `reset()` | Reset user state on all providers |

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

## Plugins

Built-in plugins are plain `(entry: LogEntry) => LogEntry | null` functions. An entry is dropped when a plugin returns `null` or throws.

```typescript
import { redact, sample, rateLimit, normalizeStack } from 'emit-io-core'

redact({ paths: ['password', 'user.token', '*.secret'] })
sample({ rate: 0.05, levels: [LogLevelEnum.DEBUG] })
rateLimit({ max: 100, windowMs: 1000 })
normalizeStack({ maxFrames: 10 })
```

`redact` also covers analytics payloads: event properties, screen params, `captureError` extra, and `log`, `logFeature`, `network` and checkout properties. Paths are relative to the payload; pass `events: false` to opt out. It does **not** cover `setUser` and the other `setUser*` methods, which carry identity data you send on purpose.

The error of an entry is reached through `err` or `error`, for example `err.config.headers` or `err.cause.token`. When the `cause` of an error is a plain object, the paths also apply to it directly. The text of messages and stacks is never redacted.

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
    'purchase': { orderId: string; total: number }
    'page-view': { path: string }
  }
}

emit.event('purchase', { orderId: 'x', total: 99 })  // typed
emit.event('unknown', {})  // TS error
```

## Child Loggers + ALS Context

```typescript
const reqLog = emit.child({ requestId: 'abc-123' })
reqLog.info('request received')  // logs include requestId

import { runWithContext } from 'emit-io-core'
await runWithContext({ traceId: 'tx-1' }, async () => {
  reqLog.info('in trace')  // merges traceId from ALS + requestId from binding
})
```

`runWithContext` uses `AsyncLocalStorage`, available on Node, Bun, edge runtimes and Cloudflare Workers with the `nodejs_compat` flag. Elsewhere (browsers, React Native, Workers without the flag) the callback runs but the context is not propagated; child bindings always work.

## HTTP Requests

`instrumentFetch` wraps a Web-standard fetch handler (Workers, Bun, Deno, SvelteKit and similar) with a request id, a request context and `request-start` / `request-complete` / `request-failed` logs:

```typescript
import { instrumentFetch } from 'emit-io-core'

export default {
  fetch: instrumentFetch(
    async (request, env, ctx) => {
      emit.info('handling') // includes requestId, method and path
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

The query string is never logged. An incoming request id is used only when it has 1-128 characters from `A-Z a-z 0-9 . _ : / + = @ -`; otherwise a UUID is generated.

## Consent Gate

```typescript
emit.setConsent({ analytics: false })   // block events/identify/screen/logFeature
emit.setConsent({ analytics: true })    // re-enable after user consent
// Both default to true. Calls made while consent is denied are dropped, not sent later.
// Consent is shared with parent and child loggers, and checked again when the pre-init buffer is
// replayed: revoking it before init() discards the buffered events.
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

Only analytics calls are buffered, and only with `preInitBuffer`: without it they go to the providers right away. When the buffer is full the oldest call is dropped. Log levels and `captureError()` are never buffered. `init()` also sends an `app-open` event, unless `emitAppOpenOnInit` is `false`.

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
