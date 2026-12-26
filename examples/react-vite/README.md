# emit-io-react · Vite Example

Minimal **React 19 + Vite 5** app demonstrating
[`emit-io-core`](../../packages/core) and
[`emit-io-react`](../../packages/react) in the browser.

## What it shows

- `AnalyticsProvider` with `autoTrack` (auto-fires `screen` on mount and on path changes).
- `useEventTracking('app-mounted', …)` lifecycle event.
- `useTrackEvent()` for an on-click CTA event.
- `useAnalytics().identify(...)` for user identification.
- A local `ErrorBoundary` catching a render crash and reporting via
  `emit.captureError`. `emit-io-react` does not include one.
- Browser-safe transport / provider only — no Node APIs touched.

## Run

This app is not a workspace member, so it installs the published packages:

```bash
cd examples/react-vite
npm pkg set dependencies.emit-io-core=latest dependencies.emit-io-react=latest
npm install
npm run dev
```

Open <http://localhost:5173> and watch the browser DevTools console:

- `ConsoleTransport` prints structured log entries.
- `ConsoleProvider` prints `[analytics]` event / screen / identify lines.
- Click **Crash the tree** to see the error boundary fire `captureError`.

## Files

| File | What it does |
|---|---|
| `src/logger.ts` | Builds a browser-only `EmitIoStrategy` with `ConsoleTransport` + `ConsoleProvider`. |
| `src/main.tsx` | Mounts React 19 root and wraps the app in `<AnalyticsProvider>`. |
| `src/App.tsx` | Uses the analytics hooks, wraps in `ErrorBoundary`. |
| `src/components/ErrorBoundary.tsx` | Catches render errors and calls `captureError`. |
| `src/components/CrashButton.tsx` | Throws during render to demo the boundary. |
