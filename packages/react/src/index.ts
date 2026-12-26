'use client'

export {
  useAnalytics,
  useEventTracking,
  useFormAnalytics,
  useIdentify,
  usePageTracking,
  useTrackEvent,
} from './hooks.js'
export { AnalyticsProvider } from './provider.js'
// Server code must import this from 'emit-io-react/server': this entry is a client module
export { withAnalytics } from './server.js'
export type { AnalyticsContextValue, AnalyticsProviderProps } from './types.js'
