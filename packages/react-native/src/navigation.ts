import type { EmitIoStrategy } from 'emit-io-core'
import { type RefObject, useCallback, useRef } from 'react'
import { loadExpoRouter } from './load-expo-router.js'
import { loadReactNavigation } from './load-react-navigation.js'
import { useTrackOnChange } from './track-on-change.js'

export type ExpoRouterTrackingOptions = {
  /**
   * The search params to send with the screen (default: none). Any link that opens the app can set
   * them, and links to reset a password or to sign in have secrets there.
   */
  params?: readonly string[]
}

export function useExpoRouterTracking(
  client: EmitIoStrategy,
  options: ExpoRouterTrackingOptions = {},
): void {
  const { usePathname, useGlobalSearchParams } = loadExpoRouter()

  const pathname = usePathname()
  const all = useGlobalSearchParams()
  const names = options.params?.filter((name) => all[name] !== undefined) ?? []
  const params =
    names.length > 0 ? Object.fromEntries(names.map((name) => [name, all[name]])) : undefined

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
