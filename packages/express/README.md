# emit-io-express

Express middleware for [emit-io-core](https://github.com/movibe/emit-io) — request ID, per-request child logger, async context, and error logging.

## Install

```bash
npm install emit-io-core emit-io-express
```

TypeScript projects also need `@types/express`.

## Quick Start

```typescript
import express from 'express'
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'
import { errorMiddleware, loggerMiddleware } from 'emit-io-express'

const emit = new EmitIoStrategy({
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})

const app = express()

app.use(loggerMiddleware({ logger: emit })) // first, before body parsers
app.use(express.json())

app.get('/orders', (req, res) => {
  req.log_.info('orders_listed')
  // req.log_ is a child logger with { requestId, method, path } already bound
  res.json({ orders: [] })
})

app.use(errorMiddleware({ logger: emit })) // after the routes, before your own error handler

app.listen(3000)
```

## API

### `loggerMiddleware`

Compatible with Express 4.x and 5.x.

```typescript
import { loggerMiddleware } from 'emit-io-express'
import type { LoggerMiddlewareOptions } from 'emit-io-express'

app.use(loggerMiddleware({
  logger: emit, // required: EmitIoStrategy instance
  requestIdHeader: 'x-request-id', // default: 'x-request-id'
  autoLog: true,                   // default: true — logs request_start and request_complete
}))
```

Every request that passes through it has:

| Property | Type | Description |
|---|---|---|
| `req.log_` | `EmitIoStrategy` | Child logger bound with `{ requestId, method, path }` |
| `req.requestId` | `string` | Request ID from header or generated UUID |

An incoming ID is used when it has 1 to 128 letters, digits, or `. _ : / + = @ -`. The ID is echoed back in the same response header.

Everything after the middleware runs in the async context of the request, so the base logger adds the same fields without access to `req`:

```typescript
async function findOrders() {
  emit.info('orders_queried') // { requestId, method, path }
}
```

### `errorMiddleware`

Logs errors that reach it as `request_failed`, then passes them on unchanged. It does not send a response.

```typescript
import type { NextFunction, Request, Response } from 'express'

app.use(errorMiddleware({ logger: emit }))
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  res.status(500).json({ requestId: req.requestId })
})
```

It logs every error at `ERROR`, including 4xx errors from libraries such as `http-errors`. To keep expected errors out, answer them in an error handler mounted before it.

### Entries

| Entry | Level | When | Fields |
|---|---|---|---|
| `request_start` | INFO | The request arrives | `method, path` |
| `request_complete` | INFO | The response was sent | `status, durationMs` |
| `request_aborted` | INFO | The connection closed before the response was sent | `durationMs` |
| `request_failed` | ERROR | The response ended after an error reached `errorMiddleware` | `method, path, status, durationMs, error` |

A request ends with only one of the last three. The exception is an error raised after the response was sent, which adds a `request_failed` entry.

`path` comes from `req.originalUrl`, so it is complete inside mounted routers. The query string is never logged. `autoLog: false` silences everything except `request_failed`.

## Limits

- Requests answered by middleware mounted before `loggerMiddleware` are not logged.
- An error raised before `loggerMiddleware` is still logged by `errorMiddleware`, but the response has no request ID header and `durationMs` starts at the error.
- Express 4 does not forward rejected promises to error middleware. Call `next(err)` in async handlers.

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `express` | `^4.0.0 \|\| ^5.0.0` |

## License

MIT
