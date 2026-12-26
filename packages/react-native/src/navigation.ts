import type { EmitIoStrategy } from 'emit-io-core'
import { type RefObject, useCallback, useEffect, useRef } from 'react'
import { loadExpoRouter } from './load-expo-router.js'
import { loadReactNavigation } from './load-react-navigation.js'
import { useTrackOnChange } from './track-on-change.js'

export function useExpoRouterTracking(client: EmitIoStrategy): void {
  const { usePathname, useGlobalSearchParams } = loadExpoRouter()

  const pathname = usePathname()
  const params = useGlobalSearchParams()

  // Expo Router returns a new params object when any part of the navigation state changes
  useTrackOnChange(() => client.logScreen?.(pathname, params), [pathname, client], params)
}

/**
 * Track screen views via @react-navigation/native using onReady/onStateChange (no polling).
 * Returns the ref + callbacks to wire into <NavigationContainer>.
 *
 * Usage:
 *   import { useNavigationTracking, useAnalytics } from 'emit-io-react-native'
 *
 *   export default function App() {
 *     const { client } = useAnalytics()
 *     const { ref, onReady, onStateChange } = useNavigationTracking(client)
 *     return (
 *       <NavigationContainer ref={ref} onReady={onReady} onStateChange={onStateChange}>
 *         ...
 *       </NavigationContainer>
 *     )
 *   }
 */
export function useNavigationTracking(client: EmitIoStrategy): {
  /** Untyped, because NavigationContainer wants its own ref type and that package is optional */
  ref: RefObject<any>
  onReady: () => void
  onStateChange: () => void
} {
  const { useNavigationContainerRef } = loadReactNavigation()
  const navigationRef = useNavigationContainerRef()
  const routeNameRef = useRef<string | undefined>(undefined)

  const track = useCallback(() => {
    const route = navigationRef.current?.getCurrentRoute?.()
    if (!route) return
    if (route.name !== routeNameRef.current) {
      routeNameRef.current = route.name
      client.logScreen?.(route.name, route.params)
    }
  }, [client, navigationRef])

  return {
    ref: navigationRef,
    onReady: track,
    onStateChange: track,
  }
}

/** @deprecated Use useNavigationTracking instead — it uses onReady/onStateChange (no polling). */
export function useNavigationAnalytics(
  navigationRef: {
    current: {
      getCurrentRoute(): { name: string; params?: Record<string, unknown> } | undefined
    } | null
  } | null,
  client: EmitIoStrategy,
): void {
  useEffect(() => {
    if (!navigationRef?.current) return

    let prevRouteName: string | undefined

    const interval = setInterval(() => {
      const route = navigationRef.current?.getCurrentRoute?.()
      if (!route) return
      if (route.name !== prevRouteName) {
        client.logScreen?.(route.name, route.params)
        prevRouteName = route.name
      }
    }, 100)

    return () => clearInterval(interval)
  }, [navigationRef, client])
}
