# next-app example

Next.js 15 App Router with `emit-io-next`.

## What it shows

- `middleware.ts` wraps Next.js middleware with `withLogger` — auto requestId, pageview events, durationMs
- `app/api/health/route.ts` and `app/api/users/[id]/route.ts` use `instrumentRoute` — auto timings + status logging
- `instrumentation.ts` uses `createOnRequestError` — errors in pages, server actions and routes
- `lib/logger.ts` singleton with JSONTransport + ConsoleTransport + redact plugin

## Run

This app is not a workspace member, so it installs the published packages:

```bash
npm pkg set dependencies.emit-io-core=latest dependencies.emit-io-next=latest
npm install
npm run dev
```

Then:

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/users/42
```

Check terminal for structured logs with requestId, status, durationMs.

`next build` warns that `emit-io-core` uses `process.stdout`, which the Edge Runtime does not have. The access is guarded, and `JSONTransport` writes with `console.log` there.

In Next.js 16, rename `middleware.ts` to `proxy.ts` and its `middleware` export to `proxy`.
