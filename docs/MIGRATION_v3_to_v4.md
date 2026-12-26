# Migrating to version 4

Upgrade every `emit-io-*` package to 4.0.0 together: they share one version, and the adapters require the core of their own release. Node.js 22 or later is required.

Then run `npx emit-io-cli doctor`. It finds packages with different versions and most uses of the removed API. TypeScript finds the rest.

## Removed API

The API that version 3 kept for compatibility with version 1 is gone. It only reached strategies passed as an array to the constructor, never the providers.

| Removed | Use |
|---|---|
| `LoggerStrategy`, `LoggerConfig` | `EmitIoStrategy`, `EmitIoStrategyConfig` |
| `new EmitIoStrategy([{ class, enabled }])` | `new EmitIoStrategy({ providers: [...] })`. An array now throws. |
| `LoggerStrategyType`, `LoggerStrategyConstructor` | `AnalyticsProvider` |
| `log(name, properties)` | `info(message, context)` for a log, `event(name, properties)` for an event |
| `network(name, properties)` | `event(name, properties)` |
| `logBeginCheckout(id, properties)` | `event('begin_checkout', { id, ...properties })` |
| `logPaymentSuccess(id, properties)` | `event('purchase', { id, ...properties })` |
| `setUserId(id)` | `setUser({ id })` |
| `setUserProperty(name, value)`, `setUserProperties(properties)` | `setUser({ id, ...properties })` |
| `getStrategy(name)`, `hasStrategy(name)` | `getProvider(name)` |
| `LOG_TAGS`, `NETWORK_ANALYTICS_TAGS`, `BeginCheckoutEvent`, `PurchaseLogEvent`, `CheckoutData`, `PaymentData`, `LogItem`, `Item` | `EventRegistry` or `emit-io-codegen` |
| `error()` of `useAnalytics()` in `emit-io-react` | `captureError()` |
| `useNavigationAnalytics()` in `emit-io-react-native` | `useNavigationTracking()` or `useScreenTracking()` |

### A strategy as a provider

```diff
- class MyAnalytics extends LoggerStrategyType {
-   init() { sdk.start() }
-   event(name, properties) { sdk.track(name, properties) }
-   setUser(user) { sdk.identify(user.id, user) }
-   logScreen(name, properties) { sdk.screen(name, properties) }
-   error(feature, name, critical, error, extra) { sdk.capture(error, extra) }
- }
- new EmitIoStrategy([{ class: new MyAnalytics(), enabled: true }])
+ const myAnalytics: AnalyticsProvider = {
+   name: 'my-analytics',
+   enabled: true,
+   init() { sdk.start() },
+   event(name, properties) { sdk.track(name, properties) },
+   identify(user) { sdk.identify(user.id, user) },
+   screen(name, params) { sdk.screen(name, params) },
+   error(feature, name, critical, error, extra) { sdk.capture(error, extra) },
+ }
+ new EmitIoStrategy({ providers: [myAnalytics] })
```

PostHog, OpenPanel and Sentry have ready providers in [`emit-io-destinations`](../packages/destinations).

### Type parameters

`EmitIoStrategy` has two instead of six, in the order of `EmitIoStrategyConfig`:

```diff
- EmitIoStrategy<LogTags, NetworkTags, MyUser, Checkout, Purchase, MyEvents>
+ EmitIoStrategy<MyEvents, MyUser>
```

## Changed behavior

- **Masking.** Passwords, tokens, API keys, card numbers and emails are masked in log entries. `mask: false` turns it off, and `mask: { email: false }` keeps emails.
- **`redact()`** also censors analytics payloads: events, screens and errors. `events: false` keeps the old behavior.
- **Child loggers.** `setConsent`, `init`, `addProvider`, `addTransport` and `addPlugin` on a logger or its child affect the whole family.
- **Streams.** The entry that ends a `text/event-stream` request is logged when the stream ends, or as `request-aborted` when the client leaves first.
- **`OTelProvider.identify()`** exports only the user id. List other traits in `identifyTraits`.
- **`withAnalytics`** is imported from `emit-io-react/server`.
- **`emit-io-codegen check`** fails when a property changes type or becomes required. Generate the code again: it needs the new core.

The [changelog](../CHANGELOG.md) has the complete list.
