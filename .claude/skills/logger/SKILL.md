---
name: emit-io-monorepo
description: Use when working on the emit-io monorepo itself — adding features, fixing bugs, running benchmarks, or modifying any package under packages/
metadata:
  internal: true
---

# emit-io monorepo

## Overview

Universal logging + analytics for TypeScript — Node, browser, edge, React Native. Published as [`emit-io-core`](https://www.npmjs.com/package/emit-io-core) on npm. Dual-purpose architecture: **analytics** (event/screen/identify dispatched to providers like PostHog) and **observability** (debug/info/warn/error/fatal piped through transports to console, JSON, HTTP, or OTel). `captureError()` feeds both; the other methods belong to one of them.

To install or use the library in another project, follow the public skill, [`plugins/emit-io/skills/emit-io/SKILL.md`](../../../plugins/emit-io/skills/emit-io/SKILL.md). Update it when the public API changes.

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
