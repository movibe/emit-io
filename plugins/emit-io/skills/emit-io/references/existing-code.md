# Work with code that is already there

Read this when the project logs with pino and wants to keep it, or when it has an older version of emit-io.

## Keep pino

Give every entry to the pino that the project already has. Its format, its plugins and what collects the logs stay the same:

```typescript
import { EmitIoStrategy, LogLevelEnum, type Transport } from 'emit-io-core'
import pino from 'pino'

const logger = pino({ level: 'debug' })
const levels = ['debug', 'info', 'warn', 'error', 'fatal'] as const

const pinoTransport: Transport = {
  name: 'pino',
  minLevel: LogLevelEnum.DEBUG,
  log({ level, message, context, error }) {
    logger[levels[level]]({ ...context, err: error }, message)
  },
}

export const emit = new EmitIoStrategy({ transports: [pinoTransport] })
```

Use the pino instance of the project instead of a new one. This covers the logs. `emit.event()` goes nowhere until there is a provider, such as `providers: [new PostHogProvider({ apiKey })]`, and `emit.captureError()` only writes a log until there is one for errors.

Another logger, such as winston, takes the same small transport.

## Upgrade emit-io

Move every `emit-io-*` package to the same version together, then run the type check and `npx emit-io-cli doctor`. It lists old names and most uses of the removed API.

### From version 4

The API is the same. The names that emit-io writes changed from hyphens to `snake_case`:

| Version 4 | Version 5 |
|---|---|
| `request-start`, `request-complete`, `request-failed`, `request-aborted` | `request_start`, `request_complete`, `request_failed`, `request_aborted` |
| `route-handled`, `route-failed` | `route_handled`, `route_failed` |
| `ai-complete`, `ai-failed`, `ai-aborted` | `ai_complete`, `ai_failed`, `ai_aborted` |
| `app-open`, `app-foreground`, `app-background` | `app_open`, `app_foreground`, `app_background` |
| `form-submit-start`, `form-submit-complete` | `form_submit_start`, `form_submit_complete` |
| `[checkout] payment`, the entry of `captureError()` and `logFeature()` | `checkout_payment` |

Ask the user which dashboards, alerts and saved searches use the old names. In log searches, accept both names until the old entries expire. The `app_*` and `form_*` names are events in the analytics tool, which keeps them: a chart that covers the time before the upgrade always needs both names. The names that the project chose do not change by themselves: leave them, unless the user asks.

### From version 3

Do these changes first, then the ones above:

| Removed in version 4 | Use |
|---|---|
| `LoggerStrategy`, `LoggerConfig` | `EmitIoStrategy`, `EmitIoStrategyConfig` |
| `new EmitIoStrategy([{ class, enabled }])` | `new EmitIoStrategy({ providers: [...] })` |
| `LoggerStrategyType`, `LoggerStrategyConstructor` | `AnalyticsProvider`, a plain object with `name`, `enabled`, `init`, `event`, `identify`, `screen` and `error` |
| `log(name, properties)` | `info(message, context)` for a log, `event(name, properties)` for an event |
| `network(name, properties)` | `event(name, properties)` |
| `logBeginCheckout(id, properties)` | `event('begin_checkout', { id, ...properties })` |
| `logPaymentSuccess(id, properties)` | `event('purchase', { id, ...properties })` |
| `setUserId(id)` | `setUser({ id })` |
| `setUserProperty(name, value)` | `setUser({ id, [name]: value })` |
| `setUserProperties(properties)` | `setUser({ id, ...properties })` |
| `getStrategy(name)`, `hasStrategy(name)` | `getProvider(name)` |
| `LOG_TAGS`, `NETWORK_ANALYTICS_TAGS` and the checkout types | `EventRegistry` or `emit-io-codegen` |
| `error()` of `useAnalytics()` | `captureError()` |
| `useNavigationAnalytics()` | `useNavigationTracking()` or `useScreenTracking()` |

`EmitIoStrategy` has two type parameters instead of six: `EmitIoStrategy<MyEvents, MyUser>`. `withAnalytics` comes from `emit-io-react/server`.

Tell the user about two changes in what is sent: passwords, tokens, card numbers and emails are masked in logs, and `redact()` also applies to events, screens and errors.
