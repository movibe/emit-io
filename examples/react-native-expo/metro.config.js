const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

// Expo detects the monorepo by itself: watch folders, node_modules paths and symlinks
const config = getDefaultConfig(__dirname)

// The packages of this repository are developed with React 18, and this app needs the React of its
// Expo SDK. Always resolve these from the app, because two copies of React crash at the first hook.
const singletons = /^(react|react-dom|react-native)(\/|$)/

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const origin = singletons.test(moduleName)
    ? { ...context, originModulePath: path.join(__dirname, 'package.json') }
    : context
  return context.resolveRequest(origin, moduleName, platform)
}

module.exports = config
