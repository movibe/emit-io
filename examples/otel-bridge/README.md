# otel-bridge example

End-to-end Node.js example wiring [`emit-io-core`](../../packages/core) into
the OpenTelemetry SDK via [`emit-io-otel`](../../packages/otel).

It demonstrates:

- `OTelProvider` — analytics events (`emit.event`, `emit.captureError`,
  `emit.logScreen`, `emit.setUser`) become OTel **spans**.
- `OTelTransport` — structured logs (`emit.info`, `emit.error`, ...)
  become OTel **log records**. `emit.captureError` produces one too.
- Side-by-side `ConsoleTransport` so you still see pretty output locally.
- A real `NodeSDK` bootstrap that loads **before** application code via the
  Node `--import` loader hook.

## Layout

```
src/
  tracing.ts   # NodeSDK + OTLP exporters; must load FIRST
  logger.ts    # EmitIoStrategy with OTelProvider + OTelTransport + Console
  index.ts     # main(): 5 events + 1 captured error
```

## Install + build

This app is not a workspace member, so it installs the published packages:

```bash
cd examples/otel-bridge
npm pkg set dependencies.emit-io-core=latest dependencies.emit-io-otel=latest
npm install --legacy-peer-deps
npm run build
```

`--legacy-peer-deps` is needed because the 0.50 SDK packages this example uses
declare a peer range that excludes the current `@opentelemetry/api`.

## Run

Point the example at any OTLP/HTTP collector (the OpenTelemetry Collector,
Jaeger with OTLP enabled, Tempo, Honeycomb's OTLP endpoint, etc.):

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
  node --import ./dist/tracing.js dist/index.js
```

Notes:

- `--import ./dist/tracing.js` makes Node load the SDK bootstrap before
  `dist/index.js` so auto-instrumentations can patch `http`, `fs`, etc.
- The default endpoint is `http://localhost:4318`. Traces are POSTed to
  `${endpoint}/v1/traces` and logs to `${endpoint}/v1/logs`.
- `OTEL_SERVICE_NAME` overrides the service name (default
  `otel-bridge-example`).
- `await emit.flush()` at the end of `main()` resolves once the SDK has exported
  its buffered spans and logs.

### Quick local collector

If you do not have a collector running, the official image works out of the
box:

```bash
docker run --rm -p 4318:4318 \
  otel/opentelemetry-collector:latest
```

## Expected output

On stdout (via `ConsoleTransport`):

```
2026-01-01T12:00:00.000Z INFO service_starting {"pid":12345}
2026-01-01T12:00:00.007Z INFO order_received {"orderId":"ord-001","total":49.9}
... (5 orders) ...
2026-01-01T12:00:00.271Z ERROR payments_charge_timeout {"feature":"payments","orderId":"ord-005","provider":"stripe","critical":true}
  Error: downstream payment provider timed out
    at main (...)
2026-01-01T12:00:00.271Z INFO simulation_finished {"events":5,"errors":1}
```

In your OTel backend:

- **Spans**: `analytics.order.created` (×5), `analytics.error.Payments.charge_timeout` (×1)
- **Logs**: 8 records (7 INFO + 1 ERROR), with `exception.type`,
  `exception.message` and `exception.stacktrace` on the captured error.

Pass `signal: 'logs'` to `OTelProvider` to record the events as log-based events
instead of spans.
