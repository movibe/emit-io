import { Component, type ReactNode } from 'react'
import { EmitIoStrategy, type AnalyticsProvider } from 'emit-io-core'
import {
  AnalyticsProvider as AnalyticsContext,
  useAnalytics,
  useEventTracking,
} from 'emit-io-react'

// Create the EmitIoStrategy once at module level — share via context
const consoleProvider: AnalyticsProvider = {
  name: 'console',
  enabled: true,
  event(name, properties) { console.log('[analytics]', name, properties) },
  error(feature, name, critical, err) { console.error('[error]', feature, name, err) },
}

const emit = new EmitIoStrategy({ providers: [consoleProvider] })

// emit-io-react has no error boundary: report from your own with captureError
class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(err: Error) {
    emit.captureError('app', 'render_error', true, err)
  }

  render() {
    return this.state.failed ? <p>Something went wrong</p> : this.props.children
  }
}

// Root — wrap with AnalyticsContext
export function App() {
  return (
    <AnalyticsContext client={emit} autoTrack>
      <ErrorBoundary>
        <Home />
      </ErrorBoundary>
    </AnalyticsContext>
  )
}

// useEventTracking fires on mount, useAnalytics exposes the logger methods
function Home() {
  useEventTracking('home-viewed')
  const { event } = useAnalytics()

  function handleClick() {
    event('cta-clicked', { location: 'hero' })
  }

  return <button onClick={handleClick}>Get started</button>
}
