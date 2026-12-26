import type { ReactNode } from 'react'
import { emit } from './setup'

declare function RootStack(): ReactNode

// #region show
import {
  AnalyticsProvider,
  useAnalytics,
  useScreenTracking,
} from 'emit-io-react-native'
import { Button } from 'react-native'

export default function App() {
  return (
    <AnalyticsProvider client={emit} trackAppState>
      <RootStack />
    </AnalyticsProvider>
  )
}

export function Home() {
  const { event } = useAnalytics()
  useScreenTracking('Home')
  return (
    <Button title="Buy" onPress={() => event('buy-tapped')} />
  )
}
// #endregion
