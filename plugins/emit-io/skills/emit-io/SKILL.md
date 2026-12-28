---
name: emit-io
description: Set up and use emit-io, a TypeScript library with one API for logs, product events and errors. Use when the project already has an emit-io-* package, when the user names emit-io, or when they want one setup in TypeScript for logs together with analytics or error tracking, such as PostHog, OpenPanel or Sentry, one log entry per request in Next.js, Express, Fastify, Hono, NestJS, SvelteKit, Nuxt or Cloudflare Workers, screens and events in React Native, or the tokens and cost of LLM calls. Also to investigate a failure in logs written by emit-io, or to move such a project to another vendor.
license: MIT
---

# emit-io

One object, `emit`, for logs (`emit.info()`), product events (`emit.event()`) and errors (`emit.captureError()`). Transports receive the logs and providers receive the events and errors.

## Decide first

1. Look at `package.json` and at how the project logs today.
2. If it already has a logger that does the job, do not replace it unless the user asks. emit-io can write through pino, see [the guide](https://movibe.github.io/emit-io/guides/pino-vs-emit-io/index.md).
3. If the user wants only logs in Node, say that pino is enough. If they use only PostHog, its own SDK also covers errors and logs.
4. If the user did not name a library, say why you suggest emit-io and what the alternative is before you install it.

It needs Node.js 22 or later on a server.

## Install

Always `emit-io-core`, plus:

| The project has | Add |
|---|---|
| `next` | `emit-io-next` (and `emit-io-react` for the client) |
| `react` in a web app without `next` (not React Native or Expo) | `emit-io-react` |
| `react-native` or `expo` | `emit-io-react-native` |
| `express` | `emit-io-express` |
| `fastify` | `emit-io-fastify` |
| `hono` | `emit-io-hono` |
| `@nestjs/core` | `emit-io-nestjs` |
| SvelteKit, Nuxt, Nitro, Elysia, React Router, TanStack Start or Astro | `emit-io-web` |
| Workers, Bun or Deno without a framework | nothing: use `instrumentFetch` of the core |
| PostHog, OpenPanel, Sentry, Axiom, Datadog, Loki, ClickHouse or Better Stack | `emit-io-destinations` |
| `ai`, `@anthropic-ai/sdk` or `openai` | `emit-io-ai` |
| `@opentelemetry/api` | `emit-io-otel` |

Keep all the emit-io packages on the same version.

After the install, read `node_modules/<package>/README.md` of each one. It has the options of the installed version. Prefer it over this file and over what you remember.

## Create the logger

One file for the whole app:

```typescript
import { ConsoleTransport, EmitIoStrategy, JSONTransport } from 'emit-io-core'
import { PostHogProvider } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [
    process.env.NODE_ENV === 'production' ? new JSONTransport() : new ConsoleTransport(),
  ],
  providers: [new PostHogProvider({ apiKey: process.env.POSTHOG_KEY! })],
})
```

Then connect it to the framework:

```typescript
// Express: loggerMiddleware before the routes, errorMiddleware after them
app.use(loggerMiddleware({ logger: emit }))
app.use(errorMiddleware({ logger: emit }))

// Fastify
await app.register(loggerPlugin, { logger: emit })

// Hono
app.use('*', loggerMiddleware({ logger: emit }))

// Next.js, in app/api/orders/route.ts
export const GET = instrumentRoute(async () => Response.json([]), { logger: emit })

// Next.js 15 or later, in instrumentation.ts
export const onRequestError = createOnRequestError({ logger: emit })

// Workers, Bun and Deno
export default { fetch: instrumentFetch(handler, { logger: emit }) }
```

## Use it

```typescript
emit.info('order_created', { orderId: order.id })
emit.set({ user: { id: user.id } }) // goes into the entry that ends the request
emit.event('purchase', { orderId: order.id, total: 99 })
emit.captureError('checkout', 'payment', true, error) // feature, name, critical, error
```

## Names

Write the names of logs and events in English and in `snake_case`, the thing first and then what happened: `user_logged`, `order_created`, `payment_failed`. No spaces, hyphens or capitals, also when the user writes in another language. Keep the name fixed and put the values in the second argument. Do not rename events that already have data unless the user asks: analytics tools show the new name as another event.

## Mistakes to avoid

- `emit.error()` only writes a log. An issue in Sentry needs `emit.captureError()`.
- On a server, an event belongs to the `userId` of the request context, not to `emit.setUser()`: use `runWithContext({ userId }, fn)`.
- In a browser or an app, `emit.setUser()` alone does not put the person in the logs. Call `emit.setContext({ userId, sessionId, deviceId })` too, never on a server.
- A browser fingerprint is only for fraud checks on your server. Never put it in `setContext()` or in an event.
- Never put `AxiomTransport`, `DatadogTransport` or another transport with a key in a browser or an app. Send the logs to the server with `HTTPTransport`.
- On Workers and serverless, call `emit.flush()` before the runtime stops: `ctx.waitUntil(emit.flush())`, or `after(() => emit.flush())` in Next.js 15.1 or later.
- In Next.js pass `@sentry/nextjs` to `SentryProvider`, not `@sentry/node`, which does not compile in `instrumentation.ts`.
- On Workers, the request context needs the `nodejs_compat` flag.
- Secrets are masked in logs, not in events. Add `redact({ paths: [...] })` for those.
- Calls without consent are dropped, not kept: call `emit.setConsent()` when the user decides.
- Do not give `ai.fetch` to the AI SDK when its telemetry is also registered: every call would count twice.
- Never write prices of models from memory in `createAI({ prices })`. Ask the user or read the price page of the provider.

## Go further

Read the file that fits the task before you write the code:

| The task | Read |
|---|---|
| Login, logout, session, device id, fingerprint and fraud, consent, GDPR or LGPD, names and other personal data | [references/people-and-privacy.md](references/people-and-privacy.md) |
| First deploy, slow or failing tools, missing logs, too many logs | [references/production.md](references/production.md) |
| Find out why something failed, with the logs | [references/investigate.md](references/investigate.md) |
| Move from one tool to another | [references/change-tools.md](references/change-tools.md) |

## Check

- `npx emit-io-cli doctor` finds common problems in the setup.
- In tests use `createTestEmitter()` from `emit-io-core/test`.
- Run the app, make one request and show the user the entry it wrote.

## Learn more

- Guides: PostHog with Sentry, Next.js, LLM cost, React Native, moving from winston. The list is in https://movibe.github.io/emit-io/llms.txt
- From version 4: https://github.com/movibe/emit-io/blob/main/docs/MIGRATION_v4_to_v5.md
- From version 3: https://github.com/movibe/emit-io/blob/main/docs/MIGRATION_v3_to_v4.md
