<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-dark.svg">
    <img src="./assets/logo.svg" alt="emit-io" width="420">
  </picture>
</h1>

<h3 align="center">One type-safe API for logs, analytics and errors, everywhere your TypeScript runs.</h3>

<p align="center">
  Write one typed call and emit-io delivers it to the tools you already use,<br/>
  in Node.js, on Cloudflare Workers, in the browser and in React Native.
</p>

<p align="center">
  <a href="https://movibe.github.io/emit-io/"><strong>Website</strong></a> &nbsp;|&nbsp;
  <a href="https://movibe.github.io/emit-io/pt/"><strong>Site em português</strong></a> &nbsp;|&nbsp;
  <a href="#quick-start"><strong>Quick start</strong></a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/emit-io-core"><img alt="npm version" src="https://img.shields.io/npm/v/emit-io-core"/></a>
  <a href="https://www.npmjs.com/package/emit-io-core"><img alt="npm downloads" src="https://img.shields.io/npm/dm/emit-io-core"/></a>
  <a href="https://bundlephobia.com/package/emit-io-core"><img alt="bundle size" src="https://img.shields.io/bundlephobia/minzip/emit-io-core"/></a>
  <a href="https://www.npmjs.com/package/emit-io-core"><img alt="TypeScript" src="https://img.shields.io/npm/types/emit-io-core"/></a>
  <a href="https://github.com/movibe/emit-io/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/movibe/emit-io/actions/workflows/ci.yml/badge.svg"/></a>
  <a href="https://codecov.io/gh/movibe/emit-io"><img alt="codecov" src="https://codecov.io/gh/movibe/emit-io/branch/main/graph/badge.svg"/></a>
  <a href="./LICENSE"><img alt="license" src="https://img.shields.io/npm/l/emit-io-core"/></a>
</p>

---

- **One API instead of three** — logs, product events and errors go through one typed object, which forwards them to the transports and providers you plug in.
- **Same API on every runtime** — Node.js, Cloudflare Workers, browser, and React Native.
- **Catch event typos at compile time** — `EventRegistry` augmentation makes every `emit.event()` call type-checked.
- **Consent gate** — with `consent: { analytics: false, errors: false }` no analytics call reaches a provider until you call `setConsent()`. Calls made while consent is denied are dropped, not queued.
- **One entry per request** — everything you learn during a request ends up in one searchable entry, and errors say [why they happened and how to fix them](#one-entry-per-request).
- **AI calls with their cost** — tokens, tools and time of every answer, and its cost once you list your prices, from the AI SDK, Anthropic or OpenAI ([`emit-io-ai`](#ai)).
- **Secrets masked by default** — passwords, tokens, API keys, cards and emails are recognized by field name or format and masked in your logs. Add [your own fields](#plugins): no filter knows every secret.
- **Governed analytics events** — define events in YAML, generate a typed tracker, detect schema drift in CI.

```bash
npm install emit-io-core
```

New here? Start with the [quick start](#quick-start) or the [comparison with other libraries](#why-emit-io). Coming from version 4? Read the [migration guide](./docs/MIGRATION_v4_to_v5.md).

---

## Table of Contents

- [Why emit-io?](#why-emit-io)
- [Ecosystem](#ecosystem)
- [Packages](#packages)
- [Features](#features)
- [Quick Start](#quick-start)
  - [Core](#core)
  - [React](#react)
  - [Next.js](#nextjs)
  - [React Native](#react-native)
  - [Express](#express)
  - [NestJS](#nestjs)
  - [Fetch handlers](#fetch-handlers)
  - [AI](#ai)
  - [SvelteKit, Nuxt, Astro and others](#sveltekit-nuxt-astro-and-others)
- [One Entry per Request](#one-entry-per-request)
- [Transports](#transports)
- [Destinations](#destinations)
- [Audit](#audit)
- [Plugins](#plugins)
- [Codegen](#codegen)
- [OpenTelemetry](#opentelemetry)
- [Names](#names)
- [Type-Safe Events](#type-safe-events)
- [Child Loggers + ALS Context](#child-loggers--als-context)
- [User, Session and Device](#user-session-and-device)
- [Consent Gate](#consent-gate)
- [Circuit Breaker](#circuit-breaker)
- [Examples](#examples)
- [Benchmarks](#benchmarks)
- [Command line](#command-line)
- [Migration](#migration)
- [Guides](#guides)
- [Use It with a Coding Agent](#use-it-with-a-coding-agent)
- [Contributing](#contributing)
- [License](#license)

---

## Why emit-io?

**The usual pattern: one library for logs, another for product events, another for errors.** Three SDK versions to track, three consent flows to wire up, three runtime compatibility matrices to worry about — and a Sentry `dsn`, a Segment `writeKey`, and a pino `instance` living as separate globals across your codebase.

Most TypeScript stacks bolt together **three separate systems**: a logger (pino/winston) for structured logs, an analytics SDK (Segment/PostHog/GA4) for product events, and an error tracker (Sentry) for crashes — each with its own API, configuration, consent model, and runtime compatibility matrix.

**emit-io puts all three behind one type-safe API** on Node.js, Cloudflare Workers, browser, and React Native:

| | pino | winston | Sentry | Segment | **emit-io** |
|---|:---:|:---:|:---:|:---:|:---:|
| Structured logs | ✅ | ✅ | ✅ | — | ✅ |
| Product analytics events | — | — | — | ✅ | ✅ |
| Error capture | — | — | ✅ | — | ✅ |
| Typed event code generated from a schema | — | — | — | ✅ (Typewriter) | ✅ (YAML) |
| Zero runtime dependencies | — | — | — | — | ✅ (core) |

> **Note:** pino and winston are best-in-class loggers; Sentry and Segment are category leaders in error tracking and analytics, with their own backends. emit-io has no backend: it delivers to the transports and providers you configure, which can include any of these.

```typescript
import { EmitIoStrategy, JSONTransport, ConsoleTransport, redact, sample, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG, pretty: true }),
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
  plugins: [
    redact({ paths: ['password', 'user.token', '*.secret'] }),
    sample({ rate: 0.1, levels: [LogLevelEnum.DEBUG] }),
  ],
  consent: { analytics: true, errors: true },
})

emit.info('server_started', { port: 3000 })
emit.warn('slow_query', { ms: 1200 })
emit.error('query_failed', { err: new Error('timeout'), table: 'users' })  // stack is reported
emit.captureError('auth', 'login_failed', false, new Error('bad token'))

const reqLog = emit.child({ requestId: 'abc-123' })
reqLog.info('request_received')

import { runWithContext } from 'emit-io-core'
await runWithContext({ traceId: 'tx' }, async () => {
  reqLog.info('order_requested')  // context auto-merged
})
```

---

## Ecosystem

```
emit-io-core          ← zero-dep core: transports, plugins, providers, ALS context
├── emit-io-react          React hooks + AnalyticsProvider + server actions
├── emit-io-react-native   Expo/RN hooks + AppState + navigation tracking
├── emit-io-next           Next.js middleware/proxy + instrumentRoute + onRequestError
├── emit-io-nestjs         NestJS module: Nest logger, request context, error capture
├── emit-io-express        Express middleware + error middleware
├── emit-io-fastify        Fastify plugin + per-request child logger
├── emit-io-hono           Hono middleware + ALS propagation
├── emit-io-web            SvelteKit, Nuxt/Nitro, Elysia, React Router, TanStack Start, Astro
├── emit-io-ai             LLM calls: tokens, cost, tools, latency (AI SDK, Anthropic, OpenAI)
├── emit-io-destinations   PostHog, OpenPanel, Sentry, Axiom, Datadog, Loki, ClickHouse, Better Stack, files
├── emit-io-otel           OTel spans (OTelProvider) + OTel logs (OTelTransport)
├── emit-io-codegen        CLI: YAML events → typed TS tracker + drift detection
└── emit-io-cli            CLI: check the setup, read log files, verify audit trails
```

All 14 packages are released together under one version.

---

## Packages

| Package | Use | npm |
|---|---|---|
| `emit-io-core` | Core: logs, transports, plugins, providers | [![npm](https://img.shields.io/npm/v/emit-io-core)](https://www.npmjs.com/package/emit-io-core) |
| `emit-io-react` | React (DOM/RSC): hooks, provider, server actions | [![npm](https://img.shields.io/npm/v/emit-io-react)](https://www.npmjs.com/package/emit-io-react) |
| `emit-io-react-native` | React Native: AppState, navigation, hooks | [![npm](https://img.shields.io/npm/v/emit-io-react-native)](https://www.npmjs.com/package/emit-io-react-native) |
| `emit-io-next` | Next.js: middleware/proxy, route handlers, `onRequestError` | [![npm](https://img.shields.io/npm/v/emit-io-next)](https://www.npmjs.com/package/emit-io-next) |
| `emit-io-nestjs` | NestJS: Nest logger, request id, async context, error capture | [![npm](https://img.shields.io/npm/v/emit-io-nestjs)](https://www.npmjs.com/package/emit-io-nestjs) |
| `emit-io-express` | Express: middleware, request id, child logger per request | [![npm](https://img.shields.io/npm/v/emit-io-express)](https://www.npmjs.com/package/emit-io-express) |
| `emit-io-fastify` | Fastify: plugin, request id, child logger per request | [![npm](https://img.shields.io/npm/v/emit-io-fastify)](https://www.npmjs.com/package/emit-io-fastify) |
| `emit-io-hono` | Hono: middleware with context propagation | [![npm](https://img.shields.io/npm/v/emit-io-hono)](https://www.npmjs.com/package/emit-io-hono) |
| `emit-io-web` | SvelteKit, Nuxt/Nitro, Elysia, React Router, TanStack Start and Astro | [![npm](https://img.shields.io/npm/v/emit-io-web)](https://www.npmjs.com/package/emit-io-web) |
| `emit-io-ai` | AI: tokens, cost, tools and latency of LLM calls | [![npm](https://img.shields.io/npm/v/emit-io-ai)](https://www.npmjs.com/package/emit-io-ai) |
| `emit-io-destinations` | PostHog, OpenPanel, Sentry, Axiom, Datadog, Loki, ClickHouse, Better Stack and files | [![npm](https://img.shields.io/npm/v/emit-io-destinations)](https://www.npmjs.com/package/emit-io-destinations) |
| `emit-io-otel` | OpenTelemetry: spans + logs bridge | [![npm](https://img.shields.io/npm/v/emit-io-otel)](https://www.npmjs.com/package/emit-io-otel) |
| `emit-io-codegen` | Codegen: YAML schema → TS types, drift detection, JSON Schema/Avro | [![npm](https://img.shields.io/npm/v/emit-io-codegen)](https://www.npmjs.com/package/emit-io-codegen) |
| `emit-io-cli` | Command line: `doctor`, `logs`, `audit verify` | [![npm](https://img.shields.io/npm/v/emit-io-cli)](https://www.npmjs.com/package/emit-io-cli) |

## Features

**Logging**

- **Log levels** — DEBUG, INFO, WARN, ERROR, FATAL with per-transport `minLevel` filtering
- **Transport system** — `ConsoleTransport`, `JSONTransport`, `HTTPTransport` (batched, retried), `DevToolsTransport`; fully pluggable
- **Plugin pipeline** — `(entry) => entry | null` functions run before every transport: `redact`, `sample`, `rateLimit`, `normalizeStack`. `redact` also covers analytics payloads
- **Child loggers** — `emit.child({ requestId })` adds bindings to every log entry and shares everything else with its parent
- **AsyncLocalStorage context** — `runWithContext` adds trace data to every log call in scope ([where it works](#child-loggers--als-context))
- **Request logging** — request id, timings and failures for Next.js, NestJS, Express, Fastify, Hono, SvelteKit, Nuxt/Nitro, Elysia, React Router, TanStack Start, Astro and any Web-standard fetch handler
- **One entry per request** — `emit.set({ user })` adds fields to the entry that ends the request
- **AI calls** — tokens, cost, tools and latency of the AI SDK 7, Anthropic and OpenAI, per call and per request ([`emit-io-ai`](#ai))
- **Audit records** — `emit.audit()` writes who did what to what, never sampled out, optionally sealed against changes ([details](#audit))
- **Secrets masked by default** — passwords, tokens, API keys, cards and emails, recognized by field name or format ([details](#plugins))
- **Fault isolation** — a transport or provider that throws or rejects never affects your code or the other destinations
- **Zero runtime dependencies** in `emit-io-core`

**Analytics & errors**

- **Providers** — PostHog, OpenPanel and Sentry are ready in [`emit-io-destinations`](#destinations). Implement the `AnalyticsProvider` interface for any other, and emit-io fans out to all of them via `event()`, `logScreen()`, `setUser()`, `captureError()`
- **Type-safe events** — `EventRegistry` module augmentation gives compile-time-checked event names + payloads; falls back to loose strings without augmentation
- **`captureError`** — always writes to transports, and calls the providers unless `consent.errors` is `false`
- **Consent gate** — `setConsent({ analytics, errors })` blocks provider calls; what is denied is dropped, never replayed
- **Pre-init buffer** — with `preInitBuffer: { size }`, analytics calls wait until `init()` and then go through the consent gate again
- **Circuit breaker** — wraps any flaky provider; opens after N consecutive failures, tries again after a cooldown

## Quick Start

### Install

```bash
npm install emit-io-core
```

Requires Node.js 22 or later on the server. See [npm package page](https://www.npmjs.com/package/emit-io-core) for versions and stats.

### Core

```typescript
import { EmitIoStrategy, ConsoleTransport, JSONTransport, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG }),
    new JSONTransport({ minLevel: LogLevelEnum.INFO }),
  ],
})

emit.debug('query', { sql: 'SELECT 1' })
emit.info('started', { port: 3000 })
emit.warn('retrying', { attempt: 2 })
emit.error('db_down', { host: 'pg-primary' })
emit.fatal('out_of_memory')

// Pass an Error as `err` to report its stack (warn, error and fatal)
emit.error('query_failed', { err: new Error('timeout'), table: 'users' })

// Analytics error (calls providers + writes to transports)
emit.captureError('payments', 'charge_failed', true, new Error('declined'), { orderId: 'x' })

// Analytics event
emit.event('purchase', { total: 99 })

// Feature info (transports, subject to the analytics consent)
emit.logFeature('auth', 'user_logged', { method: 'oauth' })
```

### React

```bash
npm install emit-io-core emit-io-react
```

```tsx
import { AnalyticsProvider, useAnalytics, usePageTracking } from 'emit-io-react'
import { EmitIoStrategy } from 'emit-io-core'

const emit = new EmitIoStrategy({ /* ... */ })

export function App() {
  return (
    <AnalyticsProvider client={emit} autoTrack>
      <Routes />
    </AnalyticsProvider>
  )
}

function ProductPage() {
  usePageTracking('/products')
  const { event } = useAnalytics()
  return <button onClick={() => event('add_to_cart', { id: '1' })}>Add</button>
}
```

### Next.js

```bash
npm install emit-io-core emit-io-next
```

```typescript
// middleware.ts — in Next.js 16, put the same code in proxy.ts
import { withLogger } from 'emit-io-next'
import { NextResponse } from 'next/server'
import { emit } from './lib/emit'

export default withLogger(
  async (req) => NextResponse.next(),
  { logger: emit, trackPageviews: true }
)

// app/api/orders/route.ts
import { instrumentRoute } from 'emit-io-next'
import { emit } from '../../../lib/emit'

export const GET = instrumentRoute(
  async (req) => Response.json({ ok: true }),
  { logger: emit, eventName: 'orders_listed' }
)

// instrumentation.ts — Next.js 15 and later: errors in pages, server actions and routes
import { createOnRequestError } from 'emit-io-next'
import { emit } from './lib/emit'

export const onRequestError = createOnRequestError({ logger: emit })
```

### React Native

```bash
npm install emit-io-core emit-io-react-native
```

```tsx
import { Button } from 'react-native'
import { AnalyticsProvider, useAnalytics, useScreenTracking } from 'emit-io-react-native'
import { EmitIoStrategy } from 'emit-io-core'

const emit = new EmitIoStrategy({ /* ... */ })

export default function App() {
  return (
    <AnalyticsProvider client={emit} trackAppState>
      <RootStack />
    </AnalyticsProvider>
  )
}

function HomeScreen() {
  const { event } = useAnalytics()
  useScreenTracking('Home')
  return <Button onPress={() => event('cta-click')} title="Go" />
}
```

To send events, screens and users to [OpenPanel](./packages/destinations/README.md#openpanel), give its native SDK to the provider:

```bash
npm install emit-io-destinations @openpanel/react-native
npx expo install expo-application expo-constants
```

```typescript
import { OpenPanel } from '@openpanel/react-native'
import { OpenPanelProvider } from 'emit-io-destinations'

const emit = new EmitIoStrategy({
  providers: [
    new OpenPanelProvider({ client: new OpenPanel({ clientId: '...', clientSecret: '...' }) }),
  ],
})
```

The secret can be read from the app, so use a client that can only write. With Expo 56 or later, npm needs `--legacy-peer-deps` until the SDK lists those versions.

### Express

```bash
npm install emit-io-core emit-io-express
```

```typescript
import express from 'express'
import { ConsoleTransport, EmitIoStrategy } from 'emit-io-core'
import { errorMiddleware, loggerMiddleware } from 'emit-io-express'

const emit = new EmitIoStrategy({ transports: [new ConsoleTransport()] })
const app = express()

app.use(loggerMiddleware({ logger: emit }))  // first, before body parsers
app.get('/orders', (req, res) => {
  req.log_.info('orders_listed')  // context: { requestId, method, path }
  res.json([])
})
app.use(errorMiddleware({ logger: emit }))   // after the routes

app.listen(3000)
```

### NestJS

```bash
npm install emit-io-core emit-io-nestjs
```

```typescript
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { ConsoleTransport, EmitIoStrategy } from 'emit-io-core'
import { EmitIoLogger, EmitIoModule } from 'emit-io-nestjs'

const emit = new EmitIoStrategy({ transports: [new ConsoleTransport()] })

@Module({ imports: [EmitIoModule.forRoot({ logger: emit })] })
class AppModule {}

const app = await NestFactory.create(AppModule, { bufferLogs: true })
app.useLogger(app.get(EmitIoLogger))  // Nest's own logs go through emit-io
app.enableShutdownHooks()             // flushes on SIGTERM
await app.listen(3000)
```

Inject the emitter with `@InjectEmitIo()`. See the [package README](./packages/nestjs/README.md) for async configuration, error capture, gateways and microservices.

### Fetch handlers

`instrumentFetch` is part of `emit-io-core` and wraps any Web-standard fetch handler (Workers, Bun, Deno and similar):

```typescript
import { ConsoleTransport, EmitIoStrategy, instrumentFetch } from 'emit-io-core'

const emit = new EmitIoStrategy({ transports: [new ConsoleTransport()] })

export default {
  fetch: instrumentFetch(
    async (request: Request) => {
      emit.info('request_received')  // context: { requestId, method, path }
      return new Response('ok')
    },
    { logger: emit },
  ),
}
```

### AI

```bash
npm install emit-io-ai
```

```typescript
import { registerTelemetry } from 'ai'
import { createAI } from 'emit-io-ai'

const ai = createAI({
  logger: emit,
  prices: { 'my-model': { input: 3, output: 15 } },  // USD per million tokens
})

registerTelemetry(ai.telemetry)               // AI SDK 7: every call, no model to wrap
const anthropic = new Anthropic({ fetch: ai.fetch })  // or the Anthropic and OpenAI SDKs
```

Each operation is one `ai_complete`, `ai_failed` or `ai_aborted` entry, and `request_complete` gets the totals of the request. The cost needs the price of your model in `prices`. Prompts and answers are not logged unless you ask for it, but the message of an API or tool error is, and it can quote the prompt. See the [package README](./packages/ai/README.md).

For [Fastify](./packages/fastify/README.md) and [Hono](./packages/hono/README.md), see the package READMEs.

### SvelteKit, Nuxt, Astro and others

```bash
npm install emit-io-web
```

```typescript
// SvelteKit: src/hooks.server.ts
import { loggerHandle, loggerHandleError } from 'emit-io-web/sveltekit'

export const handle = loggerHandle({ logger: emit })
export const handleError = loggerHandleError()
```

```typescript
// Nuxt: server/plugins/emit-io.ts
import { loggerPlugin } from 'emit-io-web/nitro'

export default defineNitroPlugin(loggerPlugin({ logger: emit }))
```

There are also `emit-io-web/astro`, `/elysia`, `/react-router` and `/tanstack-start`. They log the same entries as the other adapters. See the [package README](./packages/web/README.md) for each setup.

## One Entry per Request

Add what you know with `set()`. The entry that ends the request has all of it, so you search once instead of piecing lines together. `createError` makes errors that explain themselves:

```typescript
import { createError } from 'emit-io-core'

emit.set({ user: { id: user.id, plan: user.plan } })
emit.set({ cart: { items: cart.items.length, total: cart.total } })

throw createError({
  message: 'Card declined',
  code: 'CARD_DECLINED',
  status: 402,
  why: 'The bank refused the charge',
  fix: 'Ask for another card',
})
```

```json
{
  "level": "ERROR",
  "msg": "request_failed",
  "context": {
    "requestId": "3e818f0e",
    "method": "POST",
    "path": "/checkout",
    "user": { "id": "u_82", "plan": "pro" },
    "cart": { "items": 3, "total": 149.9 },
    "status": 402,
    "durationMs": 87
  },
  "error": {
    "message": "Card declined",
    "code": "CARD_DECLINED",
    "why": "The bank refused the charge",
    "fix": "Ask for another card"
  }
}
```

It works inside every framework adapter and `instrumentFetch`. A request without a failure ends with `request_complete`.

## Transports

All transports support `enabled?: boolean` (default `true`). Toggle at runtime via feature flags:

```typescript
import { DevToolsTransport } from 'emit-io-core'

const devtools = new DevToolsTransport({ enabled: false }) // off in production
// later: devtools.enabled = true   // enable for debugging
```

| Transport | Description |
|---|---|
| `ConsoleTransport` | Pretty or plain console output |
| `JSONTransport` | NDJSON to stdout (or custom `write`) |
| `HTTPTransport` | Batched POST with retry + exponential backoff |
| `DevToolsTransport` | WebSocket to devtools panel; buffers while disconnected |

```typescript
import { HTTPTransport, LogLevelEnum } from 'emit-io-core'

new HTTPTransport({
  url: 'https://logs.example.com/ingest',
  minLevel: LogLevelEnum.WARN,
  enabled: process.env.NODE_ENV === 'production',
  batchSize: 50,
  flushIntervalMs: 5000,
  maxRetries: 3,
  headers: { Authorization: 'Bearer token' },
  maxBufferSize: 10_000,
})
```

Network errors, timeouts, 408, 429 and 5xx are retried; other 4xx responses are not. A batch that still fails is dropped, and so are the oldest entries once `maxBufferSize` are waiting. Drops are reported through `onError` and `console.error`. Entries are held in memory only: call `await emit.close()` before the process exits, or `ctx.waitUntil(emit.flush())` on Workers.

## Destinations

[`emit-io-destinations`](./packages/destinations) has transports for Axiom, Better Stack, Datadog, Grafana Loki, ClickHouse, Sentry Logs and local files, and providers for PostHog, OpenPanel and Sentry:

```typescript
import { AxiomTransport, PostHogProvider, SentryProvider } from 'emit-io-destinations'

new EmitIoStrategy({
  transports: [new AxiomTransport({ dataset: 'api', token: process.env.AXIOM_TOKEN! })],
  providers: [
    new PostHogProvider({ apiKey: process.env.POSTHOG_KEY! }),
    new SentryProvider({ sentry: Sentry }), // your SDK, after Sentry.init()
  ],
})
```

The runs of `emit-io-ai` reach the AI dashboards of PostHog and OpenPanel when its `event` option is set.

## Audit

```typescript
emit.audit({
  action: 'invoice.refund',
  actor: { type: 'user', id: user.id },
  target: { type: 'invoice', id: 'inv_1' },
  outcome: 'denied', // default: success
  reason: 'missing permission',
})
```

The record goes to every transport in an entry `audit`. Sampling, rate limits and consent do not drop it. Masking applies, so identify people by id and not by email.

`auditTrail()` wraps a transport that keeps a second copy with the audit records only. With a `secret`, each record is sealed together with the one before it, so the check notices a record that was changed or is missing. The order in which the records are stored does not matter:

```typescript
import { auditTrail, ConsoleTransport, EmitIoStrategy } from 'emit-io-core'
import { FileTransport } from 'emit-io-destinations/file'

export const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport(),
    auditTrail(new FileTransport({ dir: 'audit' }), { secret: process.env.AUDIT_SECRET }),
  ],
})
```

```bash
AUDIT_SECRET=... npx emit-io-cli audit verify audit/
```

Each `auditTrail()` starts its own chain each time the process starts. Records are entries of level INFO, so do not raise the `minLevel` of that transport, and call `emit.close()` before the process ends. Records removed from its end, or a whole chain, leave no trace in the rest: compare with another copy for that. `verifyAuditTrail(records, secret)` does the same check in code.

## Plugins

```typescript
import { EmitIoStrategy, LogLevelEnum, redact, sample, rateLimit, normalizeStack } from 'emit-io-core'

new EmitIoStrategy({
  plugins: [
    redact({ paths: ['password', 'user.token', '*.secret'] }),
    sample({ rate: 0.05, levels: [LogLevelEnum.DEBUG] }),
    rateLimit({ max: 100, windowMs: 1000 }),
    normalizeStack({ maxFrames: 10 }),
  ],
})
```

Passwords, tokens, API keys, card numbers and emails are masked in every log entry after your plugins ran. Turn it off with `mask: false`, or adjust it with `mask: { email: false, keys: ['cpf'] }`. Analytics payloads are not masked: use `redact` for them.

Plugins are plain functions `(entry: LogEntry) => LogEntry | null`. Return `null` to drop the entry; a plugin that throws drops it too.

`redact` also applies to analytics payloads (event properties, screen params, `captureError` extra), with paths relative to the payload; pass `events: false` to opt out. It does **not** cover `setUser()`, which sends identity data on purpose, or the text of messages and stacks. Errors are reached with `err.*` paths, for example `err.config.headers`, and a plain object used as `cause` is redacted like the context. The other built-in plugins run on log entries only.

## Codegen

**The standout differentiator**: define your analytics events once in YAML, get a fully typed TypeScript tracker, automatic CI drift detection, and JSON Schema / Avro export.

```bash
npm install -D emit-io-codegen
```

**1. Define events in YAML:**

```yaml
# events.yml
events:
  purchase:
    description: User completes a purchase
    properties:
      orderId:
        type: string
        required: true
      total:
        type: number
        required: true
      currency:
        type: string
        pii: false
  page_view:
    description: Page viewed
    properties:
      path:
        type: string
        required: true
```

**2. Generate the typed tracker:**

```bash
npx emit-io-codegen generate --input events.yml --output src/tracker.ts
```

This produces a `tracker.ts` with the `EventRegistry` module augmentation, so every `emit.event('purchase', ...)` call is type-checked against your YAML schema, and `createTracker(emit)`, which has one method per event.

**3. Detect schema drift in CI:**

```bash
npx emit-io-codegen check --input events.yml --output src/tracker.ts
# Exits non-zero on breaking schema changes or if generated code is out of sync
```

The first run creates `.analytics-schema.snapshot.json` next to the schema. Commit it, so that CI has something to compare with.

**4. Export to JSON Schema or Avro:**

```bash
npx emit-io-codegen export --format json-schema --input events.yml
npx emit-io-codegen export --format avro --input events.yml
```

**PII detection**: `generate` and `check` accept `--detect-pii`, which warns about properties marked `pii: true` or named like PII (`email`, `phone`, ...), and `--strict-pii`, which fails.

See [`examples/15-codegen-workflow.md`](./examples/15-codegen-workflow.md) for a full end-to-end example.

## OpenTelemetry

Two complementary paths — use one or both:

```typescript
import { EmitIoStrategy, ConsoleTransport, LogLevelEnum } from 'emit-io-core'
import { OTelTransport, OTelProvider } from 'emit-io-otel'

const emit = new EmitIoStrategy({
  transports: [
    new ConsoleTransport({ minLevel: LogLevelEnum.INFO }),
    new OTelTransport(),                      // logs → OTel LogRecords
  ],
  providers: [
    new OTelProvider(),                       // events → OTel spans
  ],
})

// These go to both ConsoleTransport and OTelTransport (as LogRecords)
emit.info('request_processed', { status: 200 })
emit.error('db_timeout', { host: 'pg-1' })

// These go only to OTelProvider (as spans)
emit.event('purchase', { total: 99 })
emit.logScreen('/checkout')

// This goes to both: a span with status ERROR and an ERROR log
emit.captureError('payments', 'charge', true, new Error('declined'))
```

Start the OTel SDK before creating the emitter; both use the globally registered providers.

| Export | What | For |
|---|---|---|
| `OTelTransport` | Each log call → `otelLogger.emit()` (LogRecord) | Grafana Loki, Elastic, any OTLP log backend |
| `OTelProvider` | Each event/screen/error → `tracer.startSpan()` (Span), or a log-based event with `signal: 'logs'` | Grafana Tempo, Jaeger, Honeycomb |

## Names

Logs and events use the same format: `snake_case`, in English, with the thing first and then what happened to it.

```typescript
emit.info('user_logged', { userId: user.id })
emit.warn('payment_delayed', { ms: 2300 })
emit.event('order_created', { orderId: order.id, total: 99 })
emit.captureError('checkout', 'payment_failed', true, error)  // logged as checkout_payment_failed
```

Every name emit-io writes has this format, such as `request_complete` and `app_open`. It works unchanged in PostHog, Google Analytics, SQL and log searches, and gives people and AI agents one spelling to look for.

- Keep names fixed. Put values in the second argument: `emit.info('order_created', { orderId })`, not `` emit.info(`order ${orderId} created`) ``.
- emit-io sends your names as you write them, so existing events keep their history. `npx emit-io-cli doctor` lists the ones in another format, and `emit-io-codegen` warns about them in a schema (`--strict-names` makes it fail).
- `toSnakeCase()` of `emit-io-core` converts a name that comes from somewhere else.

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
import { runWithContext } from 'emit-io-core'

// Child logger — adds bindings to its log entries, shares everything else with its parent
const reqLog = emit.child({ requestId: 'abc-123', userId: 'u-1' })
reqLog.info('request_received')  // context: { requestId, userId }

// AsyncLocalStorage — auto-merges into every log call in scope
await runWithContext({ traceId: 'trace-abc' }, async () => {
  await processOrder()  // all logs inside get traceId automatically
})
```

A parent and its children share transports, providers, plugins, consent and `init()` state: `addTransport()` or `setConsent()` on one applies to all. Bindings and async context go into log entries, not into event properties.

`runWithContext` needs `AsyncLocalStorage`: Node.js, Bun, edge runtimes, and Cloudflare Workers with the `nodejs_compat` compatibility flag. In browsers, React Native and Workers without the flag the callback runs but the context is not added to the logs. Child bindings work everywhere.

## User, Session and Device

emit-io does not guess who a log or event is about. In a browser or an app there is one person at a time, so say it once:

```typescript
emit.setUser({ id: user.id }) // tells the providers who it is
emit.setContext({ userId: user.id, sessionId, deviceId }) // goes into every log, event, screen and error

emit.reset() // on logout: forgets both
```

`setContext()` adds to the fields already there, `undefined` or `null` removes one, and what a call passes wins. In logs, so do the bindings of a child logger. On a server, where many people share one emitter, use the context of the request:

```typescript
runWithContext({ userId, sessionId, deviceId }, () => checkout()) // every log inside has them
```

There the fields go into the logs only. An event belongs to the `userId` of that context, and `PostHogProvider` takes the session in its [`sessionId` option](./packages/destinations#posthog).

emit-io does not create these ids either. What we recommend:

| Id | Where it comes from |
|---|---|
| `deviceId` in an app | A random id that the app saves is enough for analytics, and [is what Android recommends](https://developer.android.com/identity/user-data-ids). To know a device again after a reinstall, `getUniqueId()` of [react-native-device-info](https://github.com/react-native-device-info/react-native-device-info) |
| `deviceId` in a browser | A random id in `localStorage`, created after the person accepts |
| `sessionId` | The id of your analytics tool, or `createId()` when the app opens. Never the token of the login |
| Fraud checks in a browser | [FingerprintJS](https://github.com/fingerprintjs/fingerprintjs), sent to your own server in login, sign-up and payment. Keep it out of `setContext()`, or it goes to every tool |

The [skill for coding agents](./plugins/emit-io/skills/emit-io/references/people-and-privacy.md) has the code of each one, and the limits set by Apple and Google.

## Consent Gate

```typescript
import { EmitIoStrategy } from 'emit-io-core'

const emit = new EmitIoStrategy({
  consent: { analytics: false, errors: true },  // default: both true
})

emit.event('purchase', { total: 99 })  // dropped, not sent later

// Later, after user consent:
emit.setConsent({ analytics: true })
emit.getConsent() // { analytics: true, errors: true }
```

`analytics: false` drops `event()`, `logFeature()`, `logScreen()` and `setUser()`.
`errors: false` still writes the error to transports but skips analytics providers.
`debug()`, `info()`, `warn()`, `error()` and `fatal()` are never gated.

Consent is shared by a logger and its children, and checked again when the pre-init buffer is replayed. The gate controls what emit-io sends; asking for consent, storing it and meeting your legal obligations stay with your application.

## Circuit Breaker

```typescript
import { circuitBreaker, EmitIoStrategy } from 'emit-io-core'
import { PostHogProvider } from 'emit-io-destinations'

const safePostHog = circuitBreaker(new PostHogProvider({ apiKey }), {
  failureThreshold: 5,
  cooldownMs: 30_000,
  onStateChange: (state, name) => console.warn(`[circuit] ${name}: ${state}`),
})

new EmitIoStrategy({ providers: [safePostHog] })
```

## Examples

Runnable apps per integration in [`examples/`](./examples):

| App | Stack |
|---|---|
| [next-app](./examples/next-app) | Next.js 15 App Router + `emit-io-next` (middleware + instrumentRoute + onRequestError) |
| [fastify-server](./examples/fastify-server) | Fastify 5 + `emit-io-fastify` (plugin + per-request child logger) |
| [hono-worker](./examples/hono-worker) | Cloudflare Worker (Hono 4) + `HTTPTransport` remote ingest |
| [otel-bridge](./examples/otel-bridge) | Node + NodeSDK + OTLP exporters + `OTelProvider`/`OTelTransport` |
| [react-vite](./examples/react-vite) | Vite + React 19 SPA + `emit-io-react` hooks + provider |
| [react-native-expo](./examples/react-native-expo) | Expo + expo-router + `emit-io-react-native` |

Single-concept snippets in [`examples/`](./examples) (files `01-`...`22-`): redact, child loggers, ALS context, HTTP transport, consent, circuit breaker, event registry, framework setup, codegen workflow.

## Benchmarks

~1.2M ops/s on Node v22 arm64 (simple `info()` + JSONTransport to `/dev/null`). Runs ~2× behind pino in raw throughput; about 20% behind winston for a plain `info()`, on par with child loggers, faster with context. Measured in May 2026 on an earlier release. See [BENCHMARKS.md](./BENCHMARKS.md) for the full breakdown.

## Command line

```bash
npx emit-io-cli doctor                              # problems in the setup of a project
npx emit-io-cli logs -f --level warn                # read the files of FileTransport
AUDIT_SECRET=... npx emit-io-cli audit verify audit/
```

See [`emit-io-cli`](./packages/cli).

## Migration

**To version 5:** [docs/MIGRATION_v4_to_v5.md](./docs/MIGRATION_v4_to_v5.md). The names that emit-io writes are now in `snake_case`, such as `request_complete`.

**To version 4:** [docs/MIGRATION_v3_to_v4.md](./docs/MIGRATION_v3_to_v4.md). The API kept from version 1 is gone, and `npx emit-io-cli doctor` finds its uses.

**From version 2 to 3:** [docs/MIGRATION_v2_to_v3.md](./docs/MIGRATION_v2_to_v3.md). Key changes:

```diff
- emit.error('auth', 'login_failed', true, err)
+ emit.captureError('auth', 'login_failed', true, err)

- emit.info('auth', 'user_logged', { method: 'oauth' })
+ emit.logFeature('auth', 'user_logged', { method: 'oauth' })

- declare global { interface EVENT_TAGS { ... } }
+ declare module 'emit-io-core' { interface EventRegistry { ... } }
```

## Guides

- [pino vs emit-io: which one to use](https://movibe.github.io/emit-io/guides/pino-vs-emit-io/)
- [A winston alternative for TypeScript](https://movibe.github.io/emit-io/guides/winston-alternative-typescript/)
- [Send to PostHog and Sentry with one API](https://movibe.github.io/emit-io/guides/posthog-and-sentry-one-api/)
- [Structured logging and analytics in Next.js](https://movibe.github.io/emit-io/guides/nextjs-structured-logging/)
- [Track LLM token cost in TypeScript](https://movibe.github.io/emit-io/guides/llm-cost-tracking-typescript/)
- [Logging and analytics in React Native](https://movibe.github.io/emit-io/guides/react-native-logging-analytics/)

## Use It with a Coding Agent

Teach your agent to install and use emit-io. For Claude Code:

```bash
claude plugin marketplace add movibe/emit-io
claude plugin install emit-io@emit-io
```

For Codex, Cursor and others:

```bash
npx skills add movibe/emit-io
```

There are two skills. `emit-io` covers the setup, names, login and consent, production and moving to another tool. `emit-io-investigate` reads the logs to find out why something failed.
Agents can also read [llms.txt](https://movibe.github.io/emit-io/llms.txt), or [all the documentation in one file](https://movibe.github.io/emit-io/llms-full.txt).

## Contributing

PRs welcome. Run `bun install && bun run test` from the repo root.

The repository has a [skill for coding agents](./.claude/skills/logger/SKILL.md) with the conventions, build patterns and common workflows. Claude Code finds it by itself in this directory.

## License

MIT
