# emit-io-fastify

Fastify plugin for [emit-io-core](https://github.com/movibe/emit-io) — per-request child logger, request ID, and automatic hook timings.

## Install

```bash
npm install emit-io-core emit-io-fastify
```

`fastify-plugin` is a direct dependency and installed automatically.

## Quick Start

```typescript
import Fastify from 'fastify'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { loggerPlugin } from 'emit-io-fastify'

const emit = new EmitIoStrategy({
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

const app = Fastify({ logger: false })

await app.register(loggerPlugin, { logger: emit })

app.get('/orders', async (req) => {
  req.log_.info('fetching orders')
  // req.log_ is a child logger with { requestId, method, path } already bound
  return { orders: [] }
})

await app.listen({ port: 3000 })
```

## API

### `loggerPlugin`

A `fastify-plugin` compatible with Fastify 4.x and 5.x.

```typescript
import { loggerPlugin } from 'emit-io-fastify'
import type { LoggerPluginOptions } from 'emit-io-fastify'

await app.register(loggerPlugin, {
  logger: emit, // required: EmitIoStrategy instance
  requestIdHeader: 'x-request-id', // default: 'x-request-id'
  autoLog: true,                   // default: true — logs request-start and request-complete
})
```

### Request Decorators

After registration, every request has:

| Decorator | Type | Description |
|---|---|---|
| `req.log_` | `EmitIoStrategy` | Child logger bound with `{ requestId, method, path }` |
| `req.requestId` | `string` | Request ID from header or generated UUID |

```typescript
app.get('/users/:id', async (req) => {
  const { id } = req.params as { id: string }
  req.log_.info('get user', { userId: id })
  req.log_.captureError('Users', 'not_found', false, new Error('404'), { id })
  return { user: null }
})
```

### Hook Behaviour

When `autoLog: true` (default):

- `onRequest` — logs `request-start` with `{ method, path }`
- `onError` — logs `request-failed` at ERROR with `{ method, path, durationMs, error }`, and the error with its stack as `entry.error`. Also with `autoLog: false`.
- `onResponse` — logs `request-complete` with `{ status, durationMs }`, also after an error
- When the client disconnects before the response, `request-aborted` with `{ durationMs }` is logged instead

`path` never contains the query string.

The request ID header is matched in any case and echoed back in the response. A value that is not 1-128 letters, digits or `. _ : / + = @ -` is replaced with a UUID.

### Async Context

The rest of the request, from the hooks registered after the plugin to the handler, runs in the request context. Every entry logged there, also through the base logger, has `requestId`, `method` and `path`:

```typescript
app.get('/orders', async () => {
  await processOrder()
  return { ok: true }
})

async function processOrder() {
  emit.info('order processed') // context: { requestId, method, path }
}
```

### TypeScript Augmentation

The plugin augments Fastify's types automatically:

```typescript
// No import needed — available after app.register(loggerPlugin, ...)
app.get('/', async (req) => {
  req.log_    // EmitIoStrategy
  req.requestId  // string
})
```

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `fastify` | `^4.0.0 \|\| ^5.0.0` |

## License

MIT
