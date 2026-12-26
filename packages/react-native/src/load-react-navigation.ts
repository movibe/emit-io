declare function require(module: string): any

/** The only dependency of this file, inside try/catch: see load-expo-router.ts. */
export function loadReactNavigation(): any {
  try {
    return require('@react-navigation/native')
  } catch (cause) {
    throw new Error('useNavigationTracking() requires @react-navigation/native to be installed.', {
      cause,
    })
  }
}
