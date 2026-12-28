import { describe, expect, test } from 'vitest'
import { toSnakeCase } from '../names.js'
import { createTestEmitter } from '../test-utils.js'

describe('toSnakeCase', () => {
  test.each([
    ['user_logged', 'user_logged'],
    ['user logged', 'user_logged'],
    ['User-Logged!', 'user_logged'],
    ['order.created', 'order_created'],
    ['OrdersController', 'orders_controller'],
    ['parseHTTPRequest', 'parse_http_request'],
    ['oauth2Login', 'oauth2_login'],
    ['  — [checkout]  payment ', 'checkout_payment'],
    ['Sessão iniciada', 'sessao_iniciada'],
    ['оплата прошла', 'оплата_прошла'],
    ['結制が完了', '結制が完了'],
    ['', ''],
  ])('%j becomes %j', (name, expected) => {
    expect(toSnakeCase(name)).toBe(expected)
    expect(toSnakeCase(expected)).toBe(expected)
  })
})

describe('names written by emit-io', () => {
  test('captureError logs feature_name and gives the providers what was passed', () => {
    const { emit, transport, provider } = createTestEmitter()
    const error = new Error('declined')
    emit.captureError('Checkout', 'payment failed', true, error, {
      orderId: 'o_1',
      feature: 'other',
    })
    expect(transport.entries).toMatchObject([
      {
        message: 'checkout_payment_failed',
        context: { feature: 'Checkout', orderId: 'o_1', critical: true },
      },
    ])
    expect(provider.errors).toMatchObject([{ feature: 'Checkout', name: 'payment failed' }])
  })

  test('logFeature logs feature_name', () => {
    const { emit, transport } = createTestEmitter()
    emit.logFeature('search', 'opened', { from: 'home' })
    expect(transport.entries).toMatchObject([
      { message: 'search_opened', context: { feature: 'search', properties: { from: 'home' } } },
    ])
  })

  test('names passed by the caller are not changed', () => {
    const { emit, transport, provider } = createTestEmitter()
    emit.info('Order created')
    emit.event('Order Created')
    expect(transport.entries[0].message).toBe('Order created')
    expect(provider.events[0].name).toBe('Order Created')
  })
})
