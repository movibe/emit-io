---
name: emit-logger
description: Use when a user asks about installing, configuring, or using emit-io-core in any project — Node, React, React Native, Next.js, Fastify, Hono, Express, NestJS, Cloudflare Workers — or logging LLM calls (tokens, cost) of the AI SDK, Anthropic or OpenAI. Also use when working on the monorepo itself (adding features, fixing bugs, running benchmarks, modifying any package under packages/)
---

# emit-io-core

## Overview

Universal logging + analytics for TypeScript — Node, browser, edge, React Native. Published as [`emit-io-core`](https://www.npmjs.com/package/emit-io-core) on npm. Dual-purpose architecture: **analytics** (event/screen/identify dispatched to providers like PostHog) and **observability** (debug/info/warn/error/fatal piped through transports to console, JSON, HTTP, or OTel). `captureError()` feeds both; the other methods belong to one of them.

## Project Detection & Installation

When a user asks to install or use the logger, first identify the project type then recommend the correct packages.

### Detection Heuristics

| Signal | Project Type | Install |
|---|---|---|
| `package.json` has `next` | Next.js | `emit-io-core` + `emit-io-next` |
| `package.json` has `next` + `react` | Next.js App Router | `emit-io-core` + `emit-io-next` + `emit-io-react` |
| `package.json` has `react` + `react-dom`, no `next` | React SPA | `emit-io-core` + `emit-io-react` |
| `package.json` has `react-native` | React Native | `emit-io-core` + `emit-io-react-native` |
| `package.json` has `fastify` | Fastify | `emit-io-core` + `emit-io-fastify` |
| `package.json` has `hono` | Hono | `emit-io-core` + `emit-io-hono` |
| `package.json` has `@nestjs/core` | NestJS (any HTTP adapter) | `emit-io-core` + `emit-io-nestjs` |
| `package.json` has `express`, no `@nestjs/core` | Express | `emit-io-core` + `emit-io-express` |
| `package.json` has `wrangler` or `@cloudflare/workers` | Cloudflare Worker | `emit-io-core` + `emit-io-hono` (if using Hono) or `emit-io-core` with `instrumentFetch` |
| `package.json` has `@opentelemetry/api` | OTel-instrumented | `emit-io-core` + `emit-io-otel` |
| `package.json` has `ai`, `@anthropic-ai/sdk` or `openai` | Calls LLMs | add `emit-io-ai` to the packages above |
| `tsconfig.json` exists, no framework | Plain Node/TS | `emit-io-core` |
| `package.json` has `vite`, `esbuild`, or `webpack` + `react` | React SPA (bundler) | `emit-io-core` + `emit-io-react` |

### Detection Flow

```
1. Read user's package.json to identify framework
2. Also check for tsconfig.json, vite.config.*, next.config.*
3. Cross-reference with the heuristic table above
4. Recommend install commands (always include emit-io-core as base)
5. Show the minimal setup code snippet for that project type (see snippets below)
6. If user also mentions analytics providers (PostHog, Sentry, etc.) or OTel, layer those on top
```

### Setup Snippets by Project Type

**Node / plain TypeScript:**
```typescript
import { EmitIoStrategy, ConsoleTransport, LogLevelEnum } from 'emit-io-core'
const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.INFO })],
})
emit.info('started', { port: 3000 })
```

**Next.js App Router:**
```typescript
// lib/emit.ts
import { EmitIoStrategy, ConsoleTransport, LogLevelEnum } from 'emit-io-core'
export const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.INFO })],
})

// middleware.ts (Next.js 16: proxy.ts, exported as `proxy`)
import { NextResponse } from 'next/server'
import { withLogger } from 'emit-io-next'
import { emit } from './lib/emit'
export const middleware = withLogger(async () => NextResponse.next(), { logger: emit, trackPageviews: true })

// instrumentation.ts
import { createOnRequestError } from 'emit-io-next'
import { emit } from './lib/emit'
export const onRequestError = createOnRequestError({ logger: emit })
```

**Next.js + React (hybrid — logger in middleware + context in client):**
```typescript
// middleware.ts — server-side logging via emit-io-next
// app/layout.tsx — wrap with <AnalyticsProvider client={emit}> from emit-io-react
```

**React SPA:**
```tsx
import { AnalyticsProvider, useAnalytics, usePageTracking } from 'emit-io-react'
function App() {
  return <AnalyticsProvider client={emit} autoTrack><Routes /></AnalyticsProvider>
}
```

**React Native:**
```tsx
import { AnalyticsProvider, useAnalytics, useScreenTracking } from 'emit-io-react-native'
export default function App() {
  return <AnalyticsProvider client={emit} trackAppState><RootStack /></AnalyticsProvider>
}
```

**Fastify:**
```typescript
import { loggerPlugin } from 'emit-io-fastify'
app.register(loggerPlugin, { logger: emit })
// request.log_.info('handling') — child logger with requestId auto-bound
```

**Hono:**
```typescript
import { loggerMiddleware } from 'emit-io-hono'
app.use('*', loggerMiddleware({ logger: emit }))
// c.get('logger').info('handling')
```

**Express:**
```typescript
import { errorMiddleware, loggerMiddleware } from 'emit-io-express'
app.use(loggerMiddleware({ logger: emit }))   // before the routes; req.log_.info('handling')
app.use(errorMiddleware({ logger: emit }))    // after the routes
```

**NestJS:**
```typescript
import { EmitIoLogger, EmitIoModule } from 'emit-io-nestjs'
// AppModule: imports: [EmitIoModule.forRoot({ logger: emit })]
const app = await NestFactory.create(AppModule, { bufferLogs: true })
app.useLogger(app.get(EmitIoLogger))
```

**Fetch handler (Workers, Bun, Deno):**
```typescript
import { instrumentFetch } from 'emit-io-core'
export default { fetch: instrumentFetch(async () => new Response('ok'), { logger: emit }) }
// Workers need the nodejs_compat flag for the request context of the base logger
```

**AI (tokens, cost, tools):**
```typescript
import { createAI } from 'emit-io-ai'
const ai = createAI({ logger: emit, prices: { 'my-model': { input: 3, output: 15 } } }) // USD per 1M tokens
registerTelemetry(ai.telemetry)        // AI SDK 7, once at startup
new Anthropic({ fetch: ai.fetch })     // or the Anthropic / OpenAI SDKs; never both on the same calls
```

**OTel:**
```typescript
import { OTelTransport, OTelProvider } from 'emit-io-otel'
new EmitIoStrategy({
  transports: [new OTelTransport()],  // logs → LogRecords
  providers: [new OTelProvider()],    // events → spans
})
```

## Dual-Purpose Architecture

- **Analytics layer** — `event()`, `logScreen()`, `setUser()`, `captureError()` dispatched to `AnalyticsProvider[]` (PostHog, Amplitude, GA4, Sentry)
- **Observability layer** — `debug/info/warn/error/fatal()` piped through `Transport[]` (Console, JSON, HTTP, OTel). Each transport supports `enabled?: boolean` for runtime toggling via feature flags.

`emit.error()` is a log level and only writes to transports; `emit.captureError()` writes to transports AND calls the providers. `OTelTransport` bridges logs to OTel LogRecords; `OTelProvider` bridges events to OTel Spans (Grafana, Tempo, Jaeger, Honeycomb).

## Project Structure (Monorepo)

All packages published on npm as unscoped `emit-io-*` packages.

```
packages/
  core/         emit-io-core              — EmitIoStrategy, transports, plugins, types
  react/        emit-io-react         — React hooks, provider + RSC server
  react-native/ emit-io-react-native   — RN hooks, provider, navigation, AppState
  fastify/      emit-io-fastify       — Fastify plugin (per-request logging)
  next/         emit-io-next          — Next.js middleware + route handler
  hono/         emit-io-hono          — Hono middleware (request id, child logger)
  express/      emit-io-express       — Express middleware (request id, child logger)
  nestjs/       emit-io-nestjs        — NestJS module, logger service, interceptor
  ai/           emit-io-ai            — LLM calls: AI SDK telemetry, fetch, manual runs
  web/          emit-io-web           — SvelteKit, Nuxt/Nitro, Elysia, React Router, TanStack Start, Astro
  destinations/ emit-io-destinations  — PostHog, OpenPanel, Sentry, Axiom, Datadog, Loki, ClickHouse, Better Stack, files
  cli/          emit-io-cli           — CLI: doctor, logs, audit verify
  codegen/      emit-io-codegen       — CLI: YAML schema → TypeScript + Avro + JSON Schema
  otel/         emit-io-otel          — OpenTelemetry transport + provider

examples/
  fastify-server/     emit-io-example-fastify    — Fastify 5 server example
  hono-worker/        hono-logger-worker-example  — Cloudflare Worker + Hono
  next-app/           next-app-example            — Next.js 15 App Router
  otel-bridge/        emit-io-example-otel-bridge — OTel + NodeSDK
  react-vite/         emit-io-example-react-vite  — Vite + React 19 SPA
  react-native-expo/  logger-rn-example           — Expo SDK 56 + expo-router
```

Note: `examples/fastify-server` and `examples/react-native-expo` are workspace members (use `workspace:*` for emit-io deps). Others use `workspace:*` but are not in the workspace array: their READMEs show how to install the published packages. Single-file examples `01`–`18` are listed in `examples/README.md`.

## Build System

Core and codegen use **Bun** (`bun build`) — works correctly for non-barrel entry points.
All other packages use **esbuild** via the `esbuild` CLI because Bun's bundler does not resolve `.js` → `.ts/.tsx` extensions in re-export barrel files.

Build pattern for framework packages:

```
esbuild src/index.ts --bundle --outfile=dist/index.js --format=esm --platform=node --external:peer-dep --minify
esbuild src/index.ts --bundle --outfile=dist/index.cjs --format=cjs --platform=node --external:peer-dep --minify
```

React/react-native packages also add `--jsx=automatic --external:react/jsx-runtime`.
`emit-io-react-native` uses a `src/_bundle.ts` build entry that re-exports `src/index.ts`, and also emits unbundled CJS to `dist/native` so Metro sees the literal `require()` of the optional navigation packages.

Every package has `build`, `build:types`, `build:all`, and `prepack` scripts. Core produces 6 output bundles (ESM/CJS for Node, Browser, Worker/Edge) plus a `/test` subpath export. The others produce 2 bundles (ESM + CJS), except react (4, with the server entry) and codegen (CLI only).

**Key conventions:**
- Build with `--external` for peer/runtime dependencies (never bundle them)
- Package `type: "module"` in every package.json (ESM-first)
- Dual CJS/ESM via `main` + `module` + conditional `exports`
- Multi-runtime via `exports` conditions: `workerd`, `edge-light`, `browser`, `import`, `require`

## Testing

**Test runner: Vitest** (configured at root `vitest.config.ts`).

Root configuration: `{ globals: false, environment: 'node', include: ['packages/*/src/**/*.test.ts', …example smoke tests] }`

`resolve.dedupe: ['react', 'react-dom', 'react-native']` — required to prevent multiple React instances when `examples/react-native-expo` is in workspace (Bun nests react under `packages/react-native/node_modules`).

All packages use Vitest, never `bun test`. Files: `src/__tests__/*.test.ts`. Imports: `import { test, expect, describe, vi } from 'vitest'`. Mocking: `vi.spyOn()`, `vi.fn()`.

```
bun run test              # vitest run (all packages)
bun run test:watch        # vitest watch mode
bun run test:coverage     # vitest run --coverage
bun run typecheck         # sources and test files of every package
bun run check:packages    # builds, packs and tests the packages as published
```

## Benchmarks

**Tool: tinybench** — compares emit-io-core vs pino vs winston.

```
bun run bench          # standalone (tsx packages/core/bench/index.ts)
bun run bench:compare  # vs pino/winston (tsx packages/core/bench/compare.ts)
```

Results documented in `BENCHMARKS.md`. Always use `/dev/null` writes for fair comparison.

## Package Conventions

- `name`: `emit-io-<suffix>` (or `emit-io-core` for core)
- `type`: `"module"`, `main`: `./dist/index.cjs`, `module`: `./dist/index.js`
- `exports`: conditional (`import`/`require`/`browser`/`workerd`/`edge-light`)
- `files`: `["dist", "README.md", "LICENSE"]`
- **Core:** zero runtime deps
- **Framework packages:** framework as peerDependency, `emit-io-core` as peerDependency (and `workspace:*` devDependency)
- **codegen:** only package with non-peer runtime dep (`js-yaml`)

## Code Conventions

- TypeScript strict mode, enums for log levels
- Type aliases used throughout, `interface` for declaration merging and the public contracts in `types.ts`
- Explicit return types, optional chaining, early returns
- Zero comments by default — code should be self-documenting
- Biome for lint + format (`biome.json` at root, covers all packages). Lefthook for git hooks (pre-commit: biome check, pre-push: typecheck + tests).

## Release

Uses **Changesets**: `bun run changeset` on the branch → merge to main → CI opens the "Version Packages" PR → merging it publishes. All packages share one version.

## Common Workflows

### Add a new feature to core
1. Modify source in `packages/core/src/`
2. Add/update tests in `packages/core/src/__tests__/`
3. Run `bun run test`, then `bun run build` from root
4. Add changeset if publishing

### Add a new package
1. Mirror structure of fastify/hono/next as template
2. Follow same build scripts pattern, add to root `workspaces` and to the `fixed` group in `.changeset/config.json` (the root build runs every `emit-io-*` workspace)

### Compare performance
Run `bun run bench:compare`, update BENCHMARKS.md with results (include `node -v`, `uname -mrs`).

### Add a transport or plugin
Create in `packages/core/src/`, implement `Transport` or `Plugin` from `types.ts`, export from `index.ts`, add tests. Transport must declare `enabled?: boolean` (default `true`). Transport interface now includes `close?(): void | Promise<void>` — implement to clean up timers/connections. `EmitIoStrategy.close()` calls flush then close on all transports.
