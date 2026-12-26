# emit-io-hono

Hono middleware for [emit-io-core](https://github.com/movibe/emit-io) — request ID, child logger, timings, and ALS context propagation.

## Install

```bash
npm install emit-io-core emit-io-hono
```

## Quick Start

```typescript
import { Hono } from 'hono'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { loggerMiddleware } from 'emit-io-hono'

const emit = new EmitIoStrategy({
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

type Variables = { logger: EmitIoStrategy; requestId: string }

const app = new Hono<{ Variables: Variables }>()

app.use('*', loggerMiddleware({ logger: emit }))

app.get('/orders', (c) => {
  const log = c.get('logger')   // child EmitIoStrategy with { requestId, method, path }
  const requestId = c.get('requestId')

  log.info('fetching orders')
  return c.json({ orders: [] })
})

export default app
```

## API

### `loggerMiddleware(options)`

```typescript
import { loggerMiddleware } from 'emit-io-hono'
import type { LoggerMiddlewareOptions } from 'emit-io-hono'

const options: LoggerMiddlewareOptions = {
  logger: emit, // required: EmitIoStrategy instance
  requestIdHeader: 'x-request-id', // default: 'x-request-id'
  autoLog: true,                   // default: true
  contextKey: 'logger',            // default: 'logger' — key for c.get()
}

app.use('*', loggerMiddleware(options))
```

### Context Values

After the middleware runs, the Hono context exposes:

| Key | Type | Description |
|---|---|---|
| `c.get('logger')` | `EmitIoStrategy` | Child logger with `{ requestId, method, path }` |
| `c.get('requestId')` | `string` | Request ID from header or generated UUID |

### Behaviour

- Logs `request-start` with `{ method, path }` when `autoLog: true`
- Logs `request-complete` with `{ status, durationMs }` when `autoLog: true`. An error answered below 500, such as `HTTPException(401)`, counts as complete.
- Logs `request-failed` at ERROR with `{ method, path, status, durationMs, error }` when a thrown error is answered with 500 or more, with or without `app.onError`. The error and its stack are in `entry.error`. Also with `autoLog: false`.
- Sets the `x-request-id` response header, unless the handler already did. An incoming ID that is not 1-128 letters, digits or `. _ : / + = @ -` is replaced with a UUID.
- Runs the downstream handler inside `runWithContext({ requestId, path, method })` so all nested log calls automatically include the request context

### ALS Context Example

```typescript
app.get('/checkout', async (c) => {
  const log = c.get('logger')

  // All logger calls inside this handler (and any async callees)
  // automatically include requestId from ALS — no manual threading needed.
  await processOrder()

  return c.json({ ok: true })
})

async function processOrder() {
  // emit.info here also picks up requestId from ALS context
  emit.info('order processed')
}
```

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `hono` | `^4.0.0 \|\| ^5.0.0` |

## License

MIT
