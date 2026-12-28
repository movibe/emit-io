# emit-io-otel

OpenTelemetry bridge for [emit-io-core](https://github.com/movibe/emit-io) — emit OTel spans for analytics events and bridge structured logs into the OTel Logs API.

## Install

```bash
npm install emit-io-core emit-io-otel \
  @opentelemetry/api @opentelemetry/api-logs
```

You are responsible for initialising the OTel SDK (NodeSDK, etc.) before constructing the emit instance.

## Quick Start

```typescript
import { NodeSDK } from '@opentelemetry/sdk-node'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs'

import { EmitIoStrategy, LogLevelEnum } from 'emit-io-core'
import { OTelProvider, OTelTransport } from 'emit-io-otel'

// 1. Init OTel SDK externally (SDK 3; it registers the tracer and logger providers globally)
const sdk = new NodeSDK({
  traceExporter: new OTLPTraceExporter({ url: 'http://collector:4318/v1/traces' }),
  logRecordProcessors: [
    new BatchLogRecordProcessor({
      exporter: new OTLPLogExporter({ url: 'http://collector:4318/v1/logs' }),
    }),
  ],
})
sdk.start()

// 2. Wire into emit-io-core
const emit = new EmitIoStrategy({
  transports: [
    new OTelTransport({
      minLevel: LogLevelEnum.INFO,
      loggerName: 'my-service', // optional: defaults to 'emit-io-otel'
    }),
  ],
  providers: [
    new OTelProvider({
      tracerName: 'my-service', // optional: defaults to 'emit-io-otel'
    }),
  ],
})

// Logs → OTel Logs API
emit.info('order_created', { orderId: 'x' })
emit.error('payment_failed', { code: 'card_declined' })

// Analytics events → OTel spans
emit.event('purchase', { orderId: 'x', total: 99 })
emit.captureError('payments', 'charge_failed', true, new Error('declined'))

// Before exiting: waits until the SDK has exported what it has buffered
await emit.flush()
```

## API

### `OTelTransport`

Implements `Transport`. Bridges `LogEntry` objects into the OTel Logs API (`@opentelemetry/api-logs`). Constructor options:

```typescript
type OTelTransportOptions = {
  name?: string           // transport name (default: 'otel')
  minLevel?: LogLevel     // default: DEBUG
  loggerName?: string     // OTel logger name (default: 'emit-io-otel')
  loggerProvider?: LoggerProvider  // default: the globally registered one
  enabled?: boolean       // default: true
}
```

Log level mapping:

| emit-io-core | OTel SeverityNumber |
|---|---|
| DEBUG | DEBUG |
| INFO | INFO |
| WARN | WARN |
| ERROR | ERROR |
| FATAL | FATAL |

The global provider is found whether it was registered in `@opentelemetry/api` (SDK 3) or in `@opentelemetry/api-logs` (earlier SDKs).

Errors are included as `exception.type`, `exception.message` and `exception.stacktrace`, following the OTel semantic conventions. The previous `error.name`, `error.message` and `error.stack` attributes are still sent.

Context becomes attributes. Nested objects are kept; `Error` values become `{ name, message, stack, cause }`, `BigInt` a string and circular references `"[Circular]"`. Empty objects and arrays that do not hold a single primitive type are sent as JSON strings.

### `OTelProvider`

Implements `AnalyticsProvider`. Creates OTel spans for analytics events, identifies, screen views, and errors. Constructor options:

```typescript
type OTelProviderOptions = {
  name?: string       // provider name (default: 'otel')
  enabled?: boolean   // default: true
  tracerName?: string // instrumentation scope name (default: 'emit-io-otel')
  signal?: 'spans' | 'logs'        // default: 'spans'
  loggerProvider?: LoggerProvider  // for signal 'logs'; default: the globally registered one
  identifyTraits?: string[]        // user traits to export besides the id (default: none)
}
```

| Method called | OTel span or event name |
|---|---|
| `event(name, props)` | `analytics.<name>` |
| `identify(user)` | `analytics.identify` |
| `screen(name, params)` | `analytics.screen.<name>` |
| `error(feature, name, ...)` | `analytics.error.<feature>.<name>` |

Error spans have status `ERROR` and record the exception.

`identify` exports only `analytics.user.id`. Traits such as email or phone stay out of your traces unless you list them: `identifyTraits: ['plan']` adds `analytics.user.plan`.

#### Log-based events

With `signal: 'logs'` every call is recorded as an OTel event, which is a log record with an event name, instead of a zero-duration span. Records belong to the span that is active when you emit. This is the direction OpenTelemetry is taking: `Span.addEvent` and `Span.recordException` are being deprecated in favour of it.

The name goes in the `eventName` field. Logs SDKs older than 0.215 also get it as the `event.name` attribute, because those before 0.203 ignore the field.

If you also use `OTelTransport`, `captureError` produces two log records: the event from the provider and the `ERROR` log from the transport.

### Flushing

`await emit.flush()` calls `forceFlush()` on the SDK's tracer and logger providers, so buffered spans and logs are exported before the promise resolves.

### Startup order

The OTel SDK must be started **before** constructing `OTelProvider` or `OTelTransport`, since they call `trace.getTracer` and `logs.getLoggerProvider` at construction time when no explicit provider is passed.

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `@opentelemetry/api` | `^1.7.0` |
| `@opentelemetry/api-logs` | `>=0.50.0 <1.0.0` |

Works with SDK 3 (`@opentelemetry/sdk-logs` 3.x) and with the 0.x logs SDKs from 0.50. `@opentelemetry/api-logs` is needed with SDK 3 too.

## License

MIT
