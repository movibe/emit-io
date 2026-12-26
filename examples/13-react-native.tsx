import { Button, View } from 'react-native'
import { NavigationContainer } from '@react-navigation/native'
import { EmitIoStrategy, type AnalyticsProvider } from 'emit-io-core'
import {
  AnalyticsProvider as AnalyticsContext,
  useAnalytics,
  useNavigationTracking,
} from 'emit-io-react-native'

const provider: AnalyticsProvider = {
  name: 'console',
  enabled: true,
  event(name, properties) { console.log('[analytics]', name, properties) },
  screen(name) { console.log('[screen]', name) },
}

const emit = new EmitIoStrategy({ providers: [provider] })

// Root component — useNavigationTracking reports every screen change
export function App() {
  const { ref, onReady, onStateChange } = useNavigationTracking(emit)

  return (
    <AnalyticsContext client={emit} trackAppState>
      <NavigationContainer
        ref={ref}
        onReady={onReady}
        onStateChange={onStateChange}
      >
        <RootStack />
      </NavigationContainer>
    </AnalyticsContext>
  )
}

// Without a navigation library, call useScreenTracking('Home') in each screen instead
function HomeScreen() {
  const { event } = useAnalytics()

  return (
    <View>
      <Button title="Buy now" onPress={() => event('cta-click', { screen: 'Home' })} />
    </View>
  )
}

function RootStack() {
  return <HomeScreen />
}
