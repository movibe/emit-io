import { EmitIoStrategy, circuitBreaker, type AnalyticsProvider } from 'emit-io-core'

// circuitBreaker wraps any AnalyticsProvider. After failureThreshold consecutive
// errors, the circuit opens and calls are dropped for cooldownMs milliseconds.
// This prevents one flaky backend from impacting your application.

const flakyProvider: AnalyticsProvider = {
  name: 'flaky-api',
  enabled: true,
  event(name) {
    if (Math.random() < 0.9) {
      throw new Error('upstream timeout')
    }
    console.log('[analytics] sent:', name)
  },
}

const wrapped = circuitBreaker(flakyProvider, {
  failureThreshold: 5,
  cooldownMs: 30_000,
  onStateChange: (state) => {
    console.warn(`[circuit:flaky-api] state changed to: ${state}`)
  },
})

const emit = new EmitIoStrategy({ providers: [wrapped] })

// Simulate traffic — the circuit opens after 5 consecutive failures.
// Provider errors are reported with console.error and never reach this code.
for (let i = 0; i < 20; i++) {
  emit.event('test-event', { i })
}
