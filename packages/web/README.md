# emit-io-web

Request logging with [emit-io-core](https://github.com/movibe/emit-io) for SvelteKit, Nuxt, Nitro, Elysia, React Router, TanStack Start and Astro.

| Framework | Import | Versions |
| --- | --- | --- |
| [SvelteKit](#sveltekit) | `emit-io-web/sveltekit` | 2, 3 |
| [Nuxt and Nitro](#nuxt-and-nitro) | `emit-io-web/nitro` | Nuxt 4, Nitro 2 and 3 |
| [Elysia](#elysia) | `emit-io-web/elysia` | 1.4 |
| [React Router](#react-router) | `emit-io-web/react-router` | 7.9+, 8 (framework mode) |
| [TanStack Start](#tanstack-start) | `emit-io-web/tanstack-start` | 1 (React) |
| [Astro](#astro) | `emit-io-web/astro` | on-demand rendering |

For Hono, Express, Fastify, NestJS and Next.js there are packages of their own.

## Install

```bash
npm install emit-io-core emit-io-web
```

The examples below import this logger:

```ts
import { EmitIoStrategy, JSONTransport } from 'emit-io-core'

export const emit = new EmitIoStrategy({ transports: [new JSONTransport()] })
```

## What it logs

Every request logs `request-start`, and then one of:

| Entry | When | Fields |
| --- | --- | --- |
| `request-complete` | It was answered, also with a redirect or a 4xx | `status`, `durationMs` |
| `request-failed` | Something threw an unexpected error | `status`, `durationMs`, and the error with its stack |
| `request-aborted` | The client left before the response ended | `durationMs` |

- The code that handles the request runs in its context. Entries logged there with any logger carry `requestId`, `method` and `path`, and `emit.set()` adds fields to the last entry.
- The request id is taken from the request header or generated, and is set on the response.
- A `text/event-stream` response ends the request when the stream ends.

All adapters take the same options:

```ts
loggerPlugin({
  logger: emit,                    // required
  requestIdHeader: 'x-request-id', // default
  autoLog: true,                   // default. false: only request-failed is logged
})
```

## SvelteKit

```ts
// src/hooks.server.ts
import { loggerHandle, loggerHandleError } from 'emit-io-web/sveltekit'
import { emit } from './emit'

export const handle = loggerHandle({ logger: emit })
export const handleError = loggerHandleError()
```

```ts
// src/routes/orders/+server.ts
export const GET = ({ locals }) => {
  locals.logger.info('fetching orders')
  return Response.json({ requestId: locals.requestId })
}
```

- SvelteKit shows the errors of routes only to `handleError`. Without `loggerHandleError()` they are logged as `request-complete` with status 500, without the error.
- With your own hook: `loggerHandleError(({ error }) => ({ message: 'Sorry' }))`.
- With more hooks, put it first: `sequence(loggerHandle({ logger: emit }), auth)`. A redirect that a later hook throws is logged, but has no request id header.
- `locals.logger` and `locals.requestId` are typed by the import. Do not declare them again in `app.d.ts`.

## Nuxt and Nitro

```ts
// Nuxt: server/plugins/emit-io.ts
import { loggerPlugin } from 'emit-io-web/nitro'
import { emit } from '../utils/emit'

export default defineNitroPlugin(loggerPlugin({ logger: emit }))
```

```ts
// Nitro 3: plugins/emit-io.ts
import { loggerPlugin } from 'emit-io-web/nitro'
import { definePlugin } from 'nitro'
import { emit } from '../utils/emit'

export default definePlugin(loggerPlugin({ logger: emit }))
```

```ts
export default defineEventHandler((event) => {
  event.context.logger.info('fetching orders')
  return { requestId: event.context.requestId }
})
```

- Requests that the app makes to itself, such as `useFetch('/api/orders')` while rendering, are logged too, with the id of the page request.
- Nitro 3: WebSocket upgrades are not logged.

## Elysia

```ts
import { Elysia } from 'elysia'
import { loggerPlugin } from 'emit-io-web/elysia'
import { emit } from './emit'

new Elysia()
  .use(loggerPlugin({ logger: emit }))
  .get('/orders', ({ logger, requestId }) => {
    logger.info('fetching orders')
    return { requestId }
  })
  .listen(3000)
```

- Use it before your routes and before your own `onError`: when an `onError` returns a response, Elysia skips the ones after it.
- An error that you answer with a status below 500 is `request-complete`.
- It does not work with `aot: false`, and says so when the app starts. Use `instrumentFetch()` of emit-io-core around `app.fetch` there.

## React Router

```tsx
// app/root.tsx
import { loggerMiddleware } from 'emit-io-web/react-router'
import { emit } from './emit.server'

export const middleware = [loggerMiddleware({ logger: emit })]
```

```tsx
// app/entry.server.tsx (create it with `npx react-router reveal`)
import { loggerHandleError } from 'emit-io-web/react-router'

export const handleError = loggerHandleError()
```

```ts
import { loggerContext, requestIdContext } from 'emit-io-web/react-router'

export const loader = ({ context }: Route.LoaderArgs) => {
  context.get(loggerContext).info('fetching orders')
  return { requestId: context.get(requestIdContext) }
}
```

- React Router 7 needs `future: { v8_middleware: true }` in `react-router.config.ts`.
- React Router shows the errors of loaders, actions and components only to `handleError`. Without `loggerHandleError()` they are logged as `request-complete` with status 500, without the error. Pass your own function as `loggerHandleError(handler)`.
- Middleware does not run for a URL that matches no route. To log those, add a catch-all route: `route('*', 'routes/not-found.tsx')`.

## TanStack Start

```ts
// src/start.ts
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { loggerFunctionMiddleware, loggerMiddleware } from 'emit-io-web/tanstack-start'
import { emit } from './emit'

export const requestLogger = createMiddleware().server(loggerMiddleware({ logger: emit }))
const functionLogger = createMiddleware({ type: 'function' }).server(loggerFunctionMiddleware())

export const startInstance = createStart(() => ({
  requestMiddleware: [
    requestLogger,
    createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' }),
  ],
  functionMiddleware: [functionLogger],
}))
```

Server routes, and middleware that depends on `requestLogger`, get `context.logger` and `context.requestId`.

- With your own `requestMiddleware`, TanStack Start no longer adds its CSRF protection for server functions. That is why it is in the example.
- `loggerFunctionMiddleware()` logs the errors of server functions. Without it they are logged as `request-complete`.
- An error thrown in a route `loader` itself, not in a server function that it calls, is `request-complete` with status 500, without the error. Log it in `onError` of the route.
- When a server route throws, TanStack Start builds the 500 response later, so it has no request id header.

## Astro

```ts
// src/middleware.ts
import { loggerMiddleware } from 'emit-io-web/astro'
import { emit } from './emit'

export const onRequest = loggerMiddleware({ logger: emit })
```

```astro
---
Astro.locals.logger.info('fetching orders')
---
<p>{Astro.locals.requestId}</p>
```

- With more middleware, put it first: `sequence(loggerMiddleware({ logger: emit }), auth)`.
- Astro runs middleware only for pages rendered on demand. Prerendered pages are not logged, and neither is a URL that matches no route unless the app has a `404.astro` rendered on demand.
- Astro streams pages. An error in a component that renders after the first part was sent comes after `request-complete` and is not logged.
- `locals.logger` and `locals.requestId` are typed by the import. Do not declare them again in `env.d.ts`.

## License

MIT
