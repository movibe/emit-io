import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { useEventTracking } from '../hooks.js'
import { AnalyticsProvider } from '../provider.js'

test('server rendering has no side effects and no warnings', () => {
  const consoleError = vi.spyOn(console, 'error')
  const client = { init: vi.fn(), event: vi.fn(), logScreen: vi.fn() }
  const Child = () => {
    useEventTracking('viewed' as never)
    return createElement('p', null, 'hi')
  }

  const html = renderToString(
    createElement(AnalyticsProvider as any, { client, autoTrack: true }, createElement(Child)),
  )

  expect(html).toBe('<p>hi</p>')
  expect(client.init).not.toHaveBeenCalled()
  expect(client.event).not.toHaveBeenCalled()
  expect(client.logScreen).not.toHaveBeenCalled()
  expect(consoleError).not.toHaveBeenCalled()
  consoleError.mockRestore()
})
