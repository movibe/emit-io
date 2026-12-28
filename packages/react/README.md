# emit-io-react

React bindings for [emit-io-core](https://github.com/movibe/emit-io) — hooks, context provider, and server action wrapper.

## Install

```bash
npm install emit-io-core emit-io-react
```

## Quick Start

```tsx
import { AnalyticsProvider, useAnalytics, usePageTracking, useTrackEvent } from 'emit-io-react'
import { EmitIoStrategy, ConsoleTransport, LogLevelEnum } from 'emit-io-core'

const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.INFO })],
})

export default function App() {
  return (
    <AnalyticsProvider client={emit} autoTrack>
      <Router />
    </AnalyticsProvider>
  )
}

function ProductPage() {
  usePageTracking('/products')
  const track = useTrackEvent()

  return (
    <button onClick={() => track('add_to_cart', { productId: '1' })}>
      Add to Cart
    </button>
  )
}
```

## Provider

```tsx
<AnalyticsProvider
  client={emit}
  autoTrack   // auto-fire screen view on location changes
>
  {children}
</AnalyticsProvider>
```

**Props:** `client: EmitIoStrategy`, `autoTrack?: boolean`, `children: ReactNode`

The provider calls `client.init()` when it mounts, before any effect of its children, so events they send on mount reach initialized providers.

`autoTrack` reports the first page and every later path change, including `history.pushState` and `history.replaceState`. A change of query string, fragment or history state on the same path is not a new page. Apps that route through the fragment (`/#/products`) should call `usePageTracking('/products')` instead.

`autoTrack` and `usePageTracking` send `url` and `referrer` without the query string and fragment, which often hold tokens. To record a parameter, send it yourself with `useAnalytics().screen(name, { tab })`.

## Hooks

| Hook | Returns | Description |
|---|---|---|
| `useAnalytics()` | `AnalyticsContextValue` | Access the full context object |
| `useTrackEvent()` | `(name, props?) => void` | Returns a stable event sender |
| `useEventTracking(name, opts?)` | `void` | Auto-fires event on mount and when the name or properties change |
| `usePageTracking(path?)` | `void` | Auto-fires screen view on mount |
| `useIdentify()` | `(user) => void` | Returns identify function |
| `useFormAnalytics(formName)` | `{ pending: boolean }` | Tracks form submission lifecycle (React 19) |

### `useEventTracking` options

```typescript
useEventTracking('product-viewed', {
  properties: { productId: '1' },
  once: true,       // only fire once per component lifetime
  unless: !isReady, // skip when condition is true
})
```

`properties` are compared by content, so an inline object does not send the event again on every render. Functions inside them are ignored in the comparison.

### `useFormAnalytics`

Requires React 19 (`react-dom >= 19`) and throws when called with React 18; the rest of the package works with both. Must be used inside a child of a `<form action={...}>` element.

```tsx
function SubmitButton({ formName }: { formName: string }) {
  const { pending } = useFormAnalytics(formName)
  return <button disabled={pending}>Submit</button>
}
```

Fires `form_submit_start` and `form_submit_complete` events automatically.

## Server Action Wrapper (`./server` subpath)

Safe to import in server components and server actions — no `'use client'` directive.

Always import `withAnalytics` from `emit-io-react/server` in server code. The main entry also exports it, but that entry is a client module, so a server component or action only gets a client reference it cannot call.

```typescript
import { withAnalytics } from 'emit-io-react/server'
import { emit } from './lib/emit'

export const submitForm = withAnalytics(
  async (formData: FormData) => {
    // ... server action logic
  },
  {
    eventName: 'submit_contact_form',
    logger: emit,
    extractProps: (fd) => ({ topic: fd.get('topic') }),
  }
)
```

Fires `eventName` with `status: 'success' | 'error'` and `durationMs` automatically.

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
| `react-dom` | `^18.0.0 \|\| ^19.0.0` |

## License

MIT
