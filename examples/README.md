# Examples

Two categories:

## Runnable apps (per integration)

Full skeleton apps. `fastify-server` and `react-native-expo` are workspace members: run `bun install && bun run build` in the repository root first. The others are standalone and install the published packages; their READMEs have the commands.

| App | Stack | Path |
|---|---|---|
| Next.js App Router | `emit-io-next` middleware + instrumentRoute + onRequestError | [next-app/](./next-app) |
| Fastify server | `emit-io-fastify` plugin + child logger per request | [fastify-server/](./fastify-server) |
| Hono Cloudflare Worker | `emit-io-hono` + HTTPTransport (edge) | [hono-worker/](./hono-worker) |
| OpenTelemetry bridge | `emit-io-otel` + NodeSDK + OTLP exporters | [otel-bridge/](./otel-bridge) |
| React + Vite SPA | `emit-io-react` hooks + local error boundary | [react-vite/](./react-vite) |
| Expo (React Native) | `emit-io-react-native` + expo-router | [react-native-expo/](./react-native-expo) |

## Snippet references

Single-concept snippets. Documentation only — not standalone runnable.

| # | Topic | File |
|---|---|---|
| 01 | Basic Node.js setup | [01-basic-node.ts](./01-basic-node.ts) |
| 02 | Redaction plugin | [02-with-redact.ts](./02-with-redact.ts) |
| 03 | Child loggers | [03-child-loggers.ts](./03-child-loggers.ts) |
| 04 | Async context (ALS) | [04-async-context.ts](./04-async-context.ts) |
| 05 | HTTP transport | [05-http-transport.ts](./05-http-transport.ts) |
| 06 | Consent gate | [06-consent-gate.ts](./06-consent-gate.ts) |
| 07 | Circuit breaker | [07-circuit-breaker.ts](./07-circuit-breaker.ts) |
| 08 | Typed event registry | [08-event-registry.ts](./08-event-registry.ts) |
| 09 | React app | [09-react-app.tsx](./09-react-app.tsx) |
| 10 | Next.js middleware / proxy | [10-nextjs-middleware.ts](./10-nextjs-middleware.ts) |
| 11 | Fastify plugin | [11-fastify-plugin.ts](./11-fastify-plugin.ts) |
| 12 | Hono middleware | [12-hono-middleware.ts](./12-hono-middleware.ts) |
| 13 | React Native | [13-react-native.tsx](./13-react-native.tsx) |
| 14 | OpenTelemetry bridge | [14-otel-bridge.ts](./14-otel-bridge.ts) |
| 15 | Codegen workflow | [15-codegen-workflow.md](./15-codegen-workflow.md) |
| 16 | NestJS module | [16-nestjs.ts](./16-nestjs.ts) |
| 17 | Express middleware | [17-express.ts](./17-express.ts) |
| 18 | Fetch handler (Workers, Bun, Deno) | [18-fetch-handler.ts](./18-fetch-handler.ts) |
| 19 | AI: tokens and cost of LLM calls | [19-ai.ts](./19-ai.ts) |
| 20 | PostHog, OpenPanel, Sentry, Axiom and files | [20-destinations.ts](./20-destinations.ts) |
| 21 | Audit records | [21-audit.ts](./21-audit.ts) |
| 22 | SvelteKit, Nuxt and others | [22-web.ts](./22-web.ts) |
