# hono-worker example

Cloudflare Worker example using [Hono](https://hono.dev) and `emit-io-hono`.

The Worker:

- Builds an `EmitIoStrategy` per request with an `HTTPTransport` that POSTs
  batched log entries to a remote ingest endpoint.
- Uses `loggerMiddleware` from `emit-io-hono` to attach a request-scoped
  child logger (with `requestId`, `method`, `path`) to every Hono context.
- Defers the final batch flush with
  `c.executionCtx.waitUntil(emit.close())`, after the outcome of the request was logged, so the response returns
  immediately while pending log batches finish in the background.

## Routes

- `GET /` — minimal hello response, logs `hello_handler`.
- `GET /api/data` — returns a static list, logs `fetching_data`.
- `POST /api/event` — accepts JSON `{ name, ...properties }` and calls
  `emit.event(name, body)` plus `emit.info('event_received')`.

## Run locally

This app is not a workspace member, so it installs the published packages:

```bash
cd examples/hono-worker
npm pkg set dependencies.emit-io-core=latest dependencies.emit-io-hono=latest
npm install
npm run dev
```

Wrangler dev will serve the Worker on `http://localhost:8787`.

Try it:

```bash
curl http://localhost:8787/
curl http://localhost:8787/api/data
curl -X POST http://localhost:8787/api/event \
  -H 'content-type: application/json' \
  -d '{"name":"checkout_started","cartId":"cart_123"}'
```

## Configuration

`wrangler.toml` defines two vars used by the HTTP transport:

| Variable | Description |
| --- | --- |
| `LOG_INGEST_URL` | URL the Worker POSTs batched log entries to. Replace the placeholder with your real ingest endpoint. |
| `LOG_INGEST_TOKEN` | Bearer token sent as `authorization: Bearer <token>`. |

For production, prefer `wrangler secret put LOG_INGEST_TOKEN` over committing
the token to `wrangler.toml`.

## Notes

- Targets the Cloudflare Workers runtime (edge). `HTTPTransport` relies on `globalThis.fetch`, `setInterval`, and
  `AbortController`, all available on Workers.
- `nodejs_compat` is enabled in `wrangler.toml` because `emit-io-core` needs
  `AsyncLocalStorage` to add the request context to logs made through the base
  logger. Without the flag the Worker still runs, but only `c.get('logger')`
  has `requestId`, `method` and `path`.
- Each request constructs its own logger so that `waitUntil(emit.close())`
  has a well-defined lifecycle. For higher throughput you can hoist the logger
  to module scope and call `emit.flush()` (instead of `close()`) inside
  `waitUntil`.
