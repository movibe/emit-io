// @vitest-environment happy-dom

import { render } from '@testing-library/react'
import { createElement, type ReactNode, StrictMode, useEffect, useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { AnalyticsProvider } from '../provider.js'

const { pushState, replaceState } = window.history

function createClient() {
  return { init: vi.fn(), logScreen: vi.fn() }
}
type Client = ReturnType<typeof createClient>

const provider = (client: Client, children?: ReactNode, autoTrack = true) =>
  createElement(AnalyticsProvider, { client: client as any, autoTrack, children })

const paths = (client: Client) => client.logScreen.mock.calls.map(([path]) => path)
const push = (url: string) => window.history.pushState(null, '', url)

beforeEach(() => {
  window.history.replaceState(null, '', '/start')
})

// A failed test may leave its provider mounted
afterEach(() => {
  window.history.pushState = pushState
  window.history.replaceState = replaceState
})

describe('autoTrack', () => {
  test('tracks pushState, replaceState and popstate', () => {
    const client = createClient()
    const { unmount } = render(provider(client))
    push('/a')
    window.history.replaceState(null, '', '/b')
    window.history.replaceState(null, '', '/c')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(paths(client)).toEqual(['/start', '/a', '/b', '/c'])
    unmount()
  })

  test('tracks a popstate to another path', () => {
    const client = createClient()
    const { unmount } = render(provider(client))
    // The browser changes the location before firing popstate, without calling pushState
    pushState.call(window.history, null, '', '/back')
    expect(paths(client)).toEqual(['/start'])
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(paths(client)).toEqual(['/start', '/back'])
    unmount()
  })

  test('does not repeat a path when only the query, fragment or state changes', () => {
    const client = createClient()
    const { unmount } = render(provider(client))
    push('/a?tab=1')
    push('/a?tab=2')
    push('/a#section')
    window.history.replaceState({ scroll: 10 }, '')
    expect(paths(client)).toEqual(['/start', '/a'])
    unmount()
  })

  test('leaves query strings and fragments out of url and referrer', () => {
    window.history.replaceState(null, '', '/login?token=secret#secret')
    Object.defineProperty(document, 'referrer', {
      value: 'https://idp.test/cb?code=secret#secret',
      configurable: true,
    })
    const client = createClient()
    const { unmount } = render(provider(client))
    push('/next?token=secret')
    const { origin } = window.location
    expect(client.logScreen.mock.calls).toEqual([
      ['/login', { url: `${origin}/login`, referrer: 'https://idp.test/cb' }],
      ['/next', { url: `${origin}/next` }],
    ])
    unmount()
    // Uncovers the getter on the prototype
    Reflect.deleteProperty(document, 'referrer')
  })

  test('stops tracking and restores history on unmount', () => {
    const client = createClient()
    const { unmount } = render(provider(client))
    expect(window.history.pushState).not.toBe(pushState)
    unmount()
    expect(window.history.pushState).toBe(pushState)
    expect(window.history.replaceState).toBe(replaceState)
    push('/after')
    expect(paths(client)).toEqual(['/start'])
  })

  test('keeps a wrapper installed later by someone else', () => {
    const client = createClient()
    const { unmount } = render(provider(client))
    const ours = window.history.pushState
    const theirs = vi.fn(function (this: History, ...args: Parameters<History['pushState']>) {
      ours.apply(this, args)
    })
    window.history.pushState = theirs
    unmount()
    expect(window.history.pushState).toBe(theirs)

    push('/while-unmounted')
    expect(paths(client)).toEqual(['/start'])

    const again = createClient()
    const second = render(provider(again))
    push('/again')
    expect(theirs).toHaveBeenCalledTimes(2)
    expect(paths(again)).toEqual(['/while-unmounted', '/again'])
    second.unmount()
  })

  test('nested providers with the same client report each page once', () => {
    const client = createClient()
    const { unmount } = render(provider(client, provider(client)))
    push('/a')
    expect(paths(client)).toEqual(['/start', '/a'])
    unmount()
    expect(window.history.pushState).toBe(pushState)
  })

  test('independent providers each report, in any unmount order', () => {
    const first = createClient()
    const second = createClient()
    const a = render(provider(first))
    const b = render(provider(second))
    push('/a')
    a.unmount()
    push('/b')
    expect(paths(first)).toEqual(['/start', '/a'])
    expect(paths(second)).toEqual(['/start', '/a', '/b'])
    b.unmount()
    expect(window.history.pushState).toBe(pushState)
  })

  test('reports the first page once in StrictMode', () => {
    const client = createClient()
    const { unmount } = render(createElement(StrictMode, null, provider(client)))
    push('/a')
    expect(paths(client)).toEqual(['/start', '/a'])
    unmount()
  })

  test('reports the page again when the provider is mounted later', async () => {
    const client = createClient()
    render(provider(client)).unmount()
    await Promise.resolve()
    render(provider(client)).unmount()
    expect(paths(client)).toEqual(['/start', '/start'])
  })

  test('tracks a redirect made by a child on mount', () => {
    const client = createClient()
    const Redirect = () => {
      useEffect(() => push('/redirected'), [])
      return null
    }
    const { unmount } = render(provider(client, createElement(Redirect)))
    expect(paths(client)).toEqual(['/start', '/redirected'])
    unmount()
  })

  test('toggling autoTrack keeps the state of the children', () => {
    const client = createClient()
    const mounts = vi.fn()
    const Child = () => {
      useState(mounts)
      return null
    }
    const { rerender, unmount } = render(provider(client, createElement(Child), false))
    rerender(provider(client, createElement(Child), true))
    expect(mounts).toHaveBeenCalledOnce()
    unmount()
  })
})
