import * as Sentry from '@sentry/node'
import { EmitIoStrategy } from 'emit-io-core'
import { afterAll, expect, test } from 'vitest'
import { SentryProvider, SentryTransport } from '../index.js'

// The real SDK, with a transport that keeps what it would send
const items: Array<{ type: string; payload: any }> = []
Sentry.init({
  dsn: 'https://key@example.com/1',
  defaultIntegrations: false,
  transport: () => ({
    async send([, envelopeItems]: any) {
      for (const [{ type }, payload] of envelopeItems) items.push({ type, payload })
      return {}
    },
    flush: async () => true,
  }),
})
afterAll(() => Sentry.close())

const emit = new EmitIoStrategy({
  providers: [new SentryProvider({ sentry: Sentry })],
  transports: [new SentryTransport({ sentry: Sentry })],
  emitAppOpenOnInit: false,
})

test('captureError creates one issue, with user and breadcrumbs', async () => {
  emit.setUser({ id: 'u1', name: 'Ann' })
  emit.event('add-to-cart', { sku: 'a' })
  emit.logScreen('Cart')
  emit.captureError('checkout', 'pay', true, new TypeError('boom'), { orderId: 'o1' })
  emit.reset()
  await emit.flush()

  const issues = items.filter(({ type }) => type === 'event')
  expect(issues).toHaveLength(1)
  expect(issues[0].payload).toMatchObject({
    level: 'fatal',
    user: { id: 'u1', username: 'Ann' },
    tags: { feature: 'checkout', name: 'pay' },
    extra: { orderId: 'o1' },
    exception: { values: [{ type: 'TypeError', value: 'boom' }] },
  })
  expect(issues[0].payload.breadcrumbs).toMatchObject([
    { category: 'event', message: 'add-to-cart', data: { sku: 'a' } },
    { category: 'navigation', message: 'Cart' },
  ])
  expect(Sentry.getIsolationScope().getUser()).toEqual({})
})

test('entries become logs with typed attributes', async () => {
  items.length = 0
  emit.debug('below the minimum level')
  emit.warn('slow', { durationMs: 1200, ok: true, tags: ['a', 'b'], none: undefined })
  emit.error('failed', { err: new Error('boom') })
  await emit.flush()

  const logs = items.filter(({ type }) => type === 'log').flatMap(({ payload }) => payload.items)
  expect(logs.map((log) => [log.level, log.body])).toEqual([
    ['warn', 'slow'],
    ['error', 'failed'],
  ])
  expect(logs[0].attributes).toMatchObject({
    durationMs: { value: 1200 },
    ok: { value: true },
    tags: { value: '["a","b"]' },
  })
  expect(logs[1].attributes).toMatchObject({
    'error.type': { value: 'Error' },
    'error.message': { value: 'boom' },
  })
})
