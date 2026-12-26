// @vitest-environment happy-dom

import { createRequire } from 'node:module'
import { renderHook } from '@testing-library/react'
import { afterAll, describe, expect, test, vi } from 'vitest'
import { useExpoRouterTracking, useNavigationTracking } from '../navigation.js'

// The hooks load these optional peers with require(), which vi.mock does not intercept
const require = createRequire(import.meta.url)
const stubbed: string[] = []
function stub(name: string, exports: unknown) {
  const id = require.resolve(name)
  stubbed.push(id)
  require.cache[id] = { id, exports, loaded: true } as NodeJS.Module
}
afterAll(() => {
  for (const id of stubbed) delete require.cache[id]
})

let pathname = '/home'
let params: () => Record<string, unknown> = () => ({})
stub('expo-router', { usePathname: () => pathname, useGlobalSearchParams: () => params() })

const navigationRef = { current: { getCurrentRoute: vi.fn() } }
stub('@react-navigation/native', { useNavigationContainerRef: () => navigationRef })

describe('useExpoRouterTracking', () => {
  test('ignores a new params object with the same content', () => {
    const client = { logScreen: vi.fn() }
    pathname = '/product'
    params = () => ({ id: '1' })
    const { rerender } = renderHook(() => useExpoRouterTracking(client as any, { params: ['id'] }))
    rerender()
    expect(client.logScreen).toHaveBeenCalledOnce()

    params = () => ({ id: '2' })
    rerender()
    pathname = '/cart'
    rerender()
    expect(client.logScreen.mock.calls).toEqual([
      ['/product', { id: '1' }],
      ['/product', { id: '2' }],
      ['/cart', { id: '2' }],
    ])
  })

  test('sends only the params that were asked for', () => {
    pathname = '/reset'
    params = () => ({ token: 'secret', email: 'user@example.com', from: 'mail' })
    const calls = (options?: { params: string[] }) => {
      const client = { logScreen: vi.fn() }
      renderHook(() => useExpoRouterTracking(client as any, options))
      return client.logScreen.mock.calls
    }
    expect(calls()).toEqual([['/reset', undefined]])
    expect(calls({ params: ['from', 'missing'] })).toEqual([['/reset', { from: 'mail' }]])
  })
})

describe('useNavigationTracking', () => {
  test('returns the same callbacks on every render', () => {
    const client = { logScreen: vi.fn() } as any
    const { result, rerender } = renderHook(() => useNavigationTracking(client))
    const { onReady, onStateChange } = result.current
    rerender()
    expect(result.current.onReady).toBe(onReady)
    expect(result.current.onStateChange).toBe(onStateChange)
  })

  test('reports each route once', () => {
    const client = { logScreen: vi.fn() }
    const { result } = renderHook(() => useNavigationTracking(client as any))
    navigationRef.current.getCurrentRoute.mockReturnValue({ name: 'Home' })
    result.current.onReady()
    result.current.onStateChange()
    navigationRef.current.getCurrentRoute.mockReturnValue({ name: 'Cart', params: { n: 1 } })
    result.current.onStateChange()
    expect(client.logScreen.mock.calls).toEqual([
      ['Home', undefined],
      ['Cart', { n: 1 }],
    ])
  })
})
