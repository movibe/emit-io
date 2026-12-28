import type { EmitIoStrategy } from 'emit-io-core'
import { useEffect, useRef } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

/**
 * Tracks AppState transitions and emits analytics events:
 *   - app_foreground when active
 *   - app_background when background/inactive
 */
export function useAppStateAnalytics(client: EmitIoStrategy): void {
  const prevState = useRef<AppStateStatus>(AppState.currentState)

  useEffect(() => {
    const handler = (next: AppStateStatus) => {
      const wasActive = prevState.current === 'active'
      const isActive = next === 'active'

      if (!wasActive && isActive) {
        client.event?.('app_foreground' as any, {})
      } else if (wasActive && !isActive) {
        client.event?.('app_background' as any, { reason: next })
      }
      prevState.current = next
    }

    const sub = AppState.addEventListener('change', handler)
    return () => sub.remove()
  }, [client])
}
