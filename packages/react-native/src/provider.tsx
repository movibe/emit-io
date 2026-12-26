import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useAppStateAnalytics } from './app-state.js'
import { AnalyticsReactContext } from './context.js'
import type { AnalyticsContextValue, AnalyticsProviderProps } from './types.js'

// Missing from the React Native types, although React Native defines it
declare const window: unknown

// React 18 warns about useLayoutEffect during server rendering, where effects never run anyway
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function AnalyticsProvider({
  client,
  children,
  trackAppState = true,
}: AnalyticsProviderProps) {
  const value = useMemo<AnalyticsContextValue>(() => {
    const providers = (client as any).providers ?? []
    return {
      client,
      providers,
      event: (name, properties) => client.event?.(name as any, properties as any),
      screen: (name, params) => client.logScreen?.(name, params),
      identify: (user) => client.setUser?.(user as any),
      captureError: (feature, name, critical, err, extra) =>
        client.captureError?.(feature, name, critical, err, extra),
    }
  }, [client])

  // ClientInit and AppStateTracker must stay before `children`: effects run in tree order, and
  // children may send events from theirs.
  return (
    <AnalyticsReactContext.Provider value={value}>
      <ClientInit client={client} />
      {trackAppState && <AppStateTracker client={client} />}
      {children}
    </AnalyticsReactContext.Provider>
  )
}

function ClientInit({ client }: Pick<AnalyticsProviderProps, 'client'>) {
  useIsomorphicLayoutEffect(() => {
    client.init?.()
  }, [client])
  return null
}

function AppStateTracker({ client }: Pick<AnalyticsProviderProps, 'client'>) {
  useAppStateAnalytics(client)
  return null
}
