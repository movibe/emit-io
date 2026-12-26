# emit-io-next

Next.js bindings for [emit-io-core](https://github.com/movibe/emit-io) — middleware logging and App Router route handler instrumentation.

## Install

```bash
npm install emit-io-core emit-io-next
```

## Quick Start

```typescript
// lib/emit.ts
import { EmitIoStrategy, JSONTransport, LogLevelEnum } from 'emit-io-core'

export const emit = new EmitIoStrategy({
  transports: [new JSONTransport({ minLevel: LogLevelEnum.INFO })],
})
```

```typescript
// middleware.ts
import { withLogger } from 'emit-io-next'
import { NextResponse } from 'next/server'
import { emit } from './lib/emit'

export default withLogger(
  async (req) => NextResponse.next(),
  { logger: emit, trackPageviews: true }
)

export const config = { matcher: ['/((?!_next|favicon).*)'] }
```

In Next.js 16 put the same code in `proxy.ts`.

```typescript
// instrumentation.ts (Next.js 15 and later)
import { createOnRequestError } from 'emit-io-next'
import { emit } from './lib/emit'

export const onRequestError = createOnRequestError({ logger: emit })
```

```typescript
// app/api/orders/route.ts
import { instrumentRoute } from 'emit-io-next'
import { emit } from '../../../lib/emit'

export const GET = instrumentRoute(
  async (req) => Response.json({ orders: [] }),
  { logger: emit, eventName: 'get-orders' }
)
```

## API

### `withLogger(handler, options)`

Wraps the function exported from `middleware.ts` or `proxy.ts`. Adds:
- `requestId` from `extractRequestId` or the `x-request-id` header. An ID that is not 1-128 letters, digits or `. _ : / + = @ -` is replaced with a UUID.
- ALS context with `{ requestId, path, method }` for the duration of the request
- Logs `request` with `{ method, path, status, durationMs }`, or `request-failed` with the error and its stack
- Sets the `x-request-id` response header, also on `Response.redirect()`
- Optional `pageview` analytics event on GET requests

```typescript
import { withLogger } from 'emit-io-next'
import type { MiddlewareOptions } from 'emit-io-next'

const options: MiddlewareOptions = {
  logger: emit,
  extractRequestId: (req) => req.headers.get('x-trace-id') ?? undefined,
  trackPageviews: true,   // default: true
}

export default withLogger(myHandler, options)
```

### `instrumentRoute(handler, options)`

Wraps an App Router route handler (`GET`, `POST`, etc.). Adds:
- `requestId` + ALS context with `{ requestId, path, method }`
- Logs `eventName` (default `route-handled`) with `{ method, path, status, durationMs }`
- Logs `route-failed` with the same fields plus the error and its stack, then re-throws
- `redirect()`, `notFound()` and similar count as handled, with the status Next.js answers

```typescript
import { instrumentRoute } from 'emit-io-next'
import type { RouteHandlerOptions } from 'emit-io-next'

// app/api/orders/[id]/route.ts
export const POST = instrumentRoute<{ id: string }>(
  async (req, ctx) => {
    const { id } = await ctx.params
    return Response.json({ id })
  },
  { logger: emit, eventName: 'create-order' }
)
```

### `createOnRequestError(options)`

Creates the `onRequestError` hook of `instrumentation.ts`. It covers what the wrappers do not, such as errors in pages and server actions. Each error is logged as `request-failed` with `{ method, path, routerKind, routePath, routeType, renderSource, revalidateReason, error }` and its stack, then the logger is flushed. Request headers and the query string are never logged.

An error thrown in a route wrapped with `instrumentRoute` reaches both: it is logged as `route-failed` and as `request-failed`.

## ALS Context in Route Handlers

Both `withLogger` and `instrumentRoute` use `runWithContext` internally. Any log calls made within the handler automatically include `requestId` and other bound fields without manual threading.

```typescript
// Inside a route wrapped with instrumentRoute:
emit.info('processing order', { orderId: '123' })
// → { msg: 'processing order', context: { requestId: 'uuid', path: '/api/orders', method: 'POST', orderId: '123' } }
```

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `next` | `^14.0.0 \|\| ^15.0.0 \|\| ^16.0.0` |

## License

MIT
