// @vitest-environment happy-dom

import { render, renderHook } from '@testing-library/react'
import {
  createElement,
  type FunctionComponent,
  type ReactNode,
  StrictMode,
  useEffect,
  useLayoutEffect,
} from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  useAnalytics,
  useEventTracking,
  useFormAnalytics,
  usePageTracking,
  useTrackEvent,
} from '../hooks.js'
import { AnalyticsProvider } from '../provider.js'

function createClient() {
  const calls: string[] = []
  return {
    calls,
    init: vi.fn(() => calls.push('init')),
    event: vi.fn((name: string, _properties?: unknown) => calls.push(name)),
    logScreen: vi.fn((name: string, _params?: unknown) => calls.push(`screen:${name}`)),
  }
}

// `children` is required in the props type, but createElement takes it as an argument
const TestProvider = AnalyticsProvider as FunctionComponent<{ client: any; children?: ReactNode }>

const wrap =
  (client: any) =>
  ({ children }: { children: ReactNode }) =>
    createElement(TestProvider, { client }, children)

const track = (properties?: object, options?: object) =>
  useEventTracking('viewed' as never, { properties: properties as never, ...options })

afterEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('useEventTracking', () => {
  test('an inline properties object does not send again on re-render', () => {
    const client = createClient()
    const { rerender } = renderHook(() => track({ id: 1, tags: ['a'], onDone: () => {} }), {
      wrapper: wrap(client),
    })
    rerender()
    rerender()
    expect(client.event).toHaveBeenCalledOnce()
  })

  test('sends again with the new values when the content changes', () => {
    const client = createClient()
    const { rerender } = renderHook(({ id }) => track({ id }), {
      wrapper: wrap(client),
      initialProps: { id: 1 },
    })
    rerender({ id: 2 })
    rerender({ id: 2 })
    expect(client.event.mock.calls).toEqual([
      ['viewed', { id: 1 }],
      ['viewed', { id: 2 }],
    ])
  })

  test('sends the latest properties when `unless` stops applying', () => {
    const client = createClient()
    const { rerender } = renderHook(({ id, unless }) => track({ id }, { unless }), {
      wrapper: wrap(client),
      initialProps: { id: 1, unless: true },
    })
    rerender({ id: 2, unless: true })
    expect(client.event).not.toHaveBeenCalled()
    rerender({ id: 2, unless: false })
    expect(client.event.mock.calls).toEqual([['viewed', { id: 2 }]])
  })

  test('`once` ignores later changes', () => {
    const client = createClient()
    const { rerender } = renderHook(({ id }) => track({ id }, { once: true }), {
      wrapper: wrap(client),
      initialProps: { id: 1 },
    })
    rerender({ id: 2 })
    expect(client.event).toHaveBeenCalledOnce()
  })

  test('sends once in StrictMode', () => {
    const client = createClient()
    const Tracked = () => {
      track({ id: 1 })
      return null
    }
    render(
      createElement(StrictMode, null, createElement(wrap(client), null, createElement(Tracked))),
    )
    expect(client.event).toHaveBeenCalledOnce()
  })
})

describe('AnalyticsProvider init order', () => {
  test.each([
    ['useEffect', useEffect],
    ['useLayoutEffect', useLayoutEffect],
  ])('initializes the client before events sent from a child %s', (_name, useAnyEffect) => {
    const client = createClient()
    const Child = () => {
      const send = useTrackEvent()
      useAnyEffect(() => {
        send('child' as never)
      }, [send])
      return null
    }
    render(createElement(wrap(client), null, createElement(Child)))
    expect(client.calls).toEqual(['init', 'child'])
  })

  test('initializes before events in StrictMode', () => {
    const client = createClient()
    const Child = () => {
      const { event } = useAnalytics()
      useEffect(() => {
        event('child' as never)
      }, [event])
      return null
    }
    render(createElement(StrictMode, null, createElement(wrap(client), null, createElement(Child))))
    expect(client.calls[0]).toBe('init')
  })

  test('initializes a replacement client before its first event', () => {
    const first = createClient()
    const second = createClient()
    const Child = () => {
      track({ id: 1 })
      return null
    }
    const tree = (client: any) => createElement(TestProvider, { client }, createElement(Child))
    const { rerender } = render(tree(first))
    rerender(tree(second))
    expect(second.calls).toEqual(['init', 'viewed'])
  })
})

test('usePageTracking leaves the query string and fragment out of the url', () => {
  window.history.replaceState(null, '', '/reset?token=secret#also-secret')
  const client = createClient()
  renderHook(() => usePageTracking(), { wrapper: wrap(client) })
  expect(client.logScreen).toHaveBeenCalledWith('/reset', {
    url: `${window.location.origin}/reset`,
  })
})

// The workspace uses React 18, so this is the real missing export
test('useFormAnalytics explains that it needs React 19', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() =>
    renderHook(() => useFormAnalytics('contact'), { wrapper: wrap(createClient()) }),
  ).toThrow('useFormAnalytics() requires React 19')
  vi.restoreAllMocks()
})
