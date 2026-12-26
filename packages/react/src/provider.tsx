'use client'

import { useEffect, useLayoutEffect, useMemo } from 'react'
import { AnalyticsReactContext } from './context.js'
import { trackPageViews } from './page-views.js'
import type { AnalyticsContextValue, AnalyticsProviderProps } from './types.js'

// React 18 warns about useLayoutEffect during server rendering, where effects never run anyway
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function AnalyticsProvider({ client, children, autoTrack }: AnalyticsProviderProps) {
  const value = useMemo<AnalyticsContextValue>(() => {
    // `client` is typed as AnyStrategy (EmitIoStrategy<any,...,any>), so private fields
    // like `providers` are not directly accessible — fall back to an empty array.
    const providers =
      (client as unknown as { providers?: AnalyticsContextValue['providers'] }).providers ?? []

    return {
      client,
      providers,
      event: (name, properties) => client.event?.(name, properties),
      screen: (name, params) => client.logScreen?.(name, params),
      identify: (user) => client.setUser?.(user),
      captureError: (feature, name, critical, err, extra) =>
        client.captureError?.(feature, name, critical, err, extra),
      error: (feature, name, critical, err, extra) =>
        client.captureError?.(feature, name, critical, err, extra),
    }
  }, [client])

  // ClientInit and AutoPageTracker must stay before `children`: effects run in tree order, and
  // children may send events from theirs.
  return (
    <AnalyticsReactContext.Provider value={value}>
      <ClientInit client={client} />
      {autoTrack && <AutoPageTracker client={client} />}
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

function AutoPageTracker({ client }: Pick<AnalyticsProviderProps, 'client'>) {
  useEffect(() => trackPageViews(client), [client])
  return null
}
