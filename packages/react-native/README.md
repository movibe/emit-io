# emit-io-react-native

React Native bindings for [emit-io-core](https://github.com/movibe/emit-io) — hooks, provider, AppState tracking, and React Navigation integration.

## Install

```bash
npm install emit-io-core emit-io-react-native
# optional: screen tracking via React Navigation
npm install @react-navigation/native
# optional: screen tracking via Expo Router
npx expo install expo-router
```

## Quick Start

```tsx
import { Button } from 'react-native'
import { AnalyticsProvider, useAnalytics, useScreenTracking } from 'emit-io-react-native'
import { EmitIoStrategy, ConsoleTransport, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.INFO })],
})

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

## Provider

```tsx
<AnalyticsProvider
  client={emit}
  trackAppState   // auto-track foreground/background via AppState (default: true)
>
  {children}
</AnalyticsProvider>
```

**Props:** `client: EmitIoStrategy`, `trackAppState?: boolean` (default `true`), `children: ReactNode`

The provider calls `client.init()` when it mounts, before any effect of its children, so events they send on mount reach initialized providers.

## Hooks

| Hook | Returns | Description |
|---|---|---|
| `useAnalytics()` | `AnalyticsContextValue` | Access the full context |
| `useTrackEvent()` | `(name, props?) => void` | Returns a stable event sender |
| `useEventTracking(name, opts?)` | `void` | Auto-fires event on mount and when the name or properties change |
| `useScreenTracking(name, params?)` | `void` | Auto-fires screen view on mount and when the name or params change |
| `useIdentify()` | `(user) => void` | Returns identify function |
| `useCaptureError()` | `(feature, name, critical, err, extra?) => void` | Returns captureError function |
| `useAppStateAnalytics(client)` | `void` | Tracks foreground/background transitions. Not needed with `trackAppState`, which already does |
| `useNavigationTracking(client)` | `{ ref, onReady, onStateChange }` | Tracks screens via React Navigation |
| `useExpoRouterTracking(client, opts?)` | `void` | Tracks screens via Expo Router, see [below](#useexporoutertracking) |

Properties and params are compared by content, so an inline object does not send again on every render. Functions inside them are ignored in the comparison.

### `useScreenTracking`

```tsx
function ProductScreen({ route }: { route: { params: { id: string } } }) {
  useScreenTracking('Product', { productId: route.params.id })
  // fires screen('Product', { productId: '...' }) on mount
}
```

### `useCaptureError`

```tsx
function PaymentButton() {
  const captureError = useCaptureError()

  const handlePress = async () => {
    try {
      await processPayment()
    } catch (err) {
      captureError('payments', 'charge_failed', true, err as Error, { retries: 3 })
    }
  }
}
```

### `useNavigationTracking`

```tsx
import { useNavigationTracking } from 'emit-io-react-native'
import { NavigationContainer } from '@react-navigation/native'

export default function App() {
  const { ref, onReady, onStateChange } = useNavigationTracking(emit)

  return (
    <NavigationContainer ref={ref} onReady={onReady} onStateChange={onStateChange}>
      <RootStack />
    </NavigationContainer>
  )
}
```

Fires `screen(routeName, params)` whenever the current route name changes. The params go as they are: if links that open your app can set them, leave out secrets with [`redact`](../core/README.md#plugins).

### `useExpoRouterTracking`

```tsx
useExpoRouterTracking(emit, { params: ['category'] })
```

Fires `screen(pathname, params)` with only the search params you list, and by default with none: any link that opens the app can set them, such as `/reset?token=...`.

## Sending to OpenPanel or PostHog

`emit-io-destinations` has providers that take the instance of the React Native SDK:

```typescript
import { OpenPanel } from '@openpanel/react-native'
import { OpenPanelProvider } from 'emit-io-destinations'

const emit = new EmitIoStrategy({
  providers: [
    new OpenPanelProvider({ client: new OpenPanel({ clientId: '...', clientSecret: '...' }) }),
  ],
})
```

See its [README](../destinations/README.md#openpanel) for the setup and offline support.

## Context Value Shape

```typescript
import type { AnalyticsProvider, EmitIoStrategy } from 'emit-io-core'

interface AnalyticsContextValue {
  client: EmitIoStrategy
  providers: AnalyticsProvider[]
  event(name: string, properties?: Record<string, unknown>): void
  screen(name: string, params?: Record<string, unknown>): void
  identify(user: { id: string; [key: string]: unknown }): void
  captureError(feature: string, name: string, critical: boolean, err: Error, extra?: Record<string, unknown>): void
}
```

## Peer Dependencies

| Package | Version |
|---|---|
| `emit-io-core` | The release published with this package |
| `react` | `^18.0.0 \|\| ^19.0.0` |
| `react-native` | `>=0.72.0` |
| `@react-navigation/native` | `>=6.0.0`, optional |
| `expo-router` | `>=2.0.0`, optional |

## License

MIT
