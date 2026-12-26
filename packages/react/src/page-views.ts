import type { AnalyticsProviderProps } from './types.js'

type Client = AnalyticsProviderProps['client']

/** Removes the query string and fragment, which often carry tokens. */
export function stripUrl(url: string): string {
  return url.split(/[?#]/, 1)[0]
}

const listeners = new Set<() => void>()
let uninstall: (() => void) | undefined

function notify() {
  for (const listener of [...listeners]) listener()
}

/** pushState and replaceState fire no event, so SPA navigations are only visible by wrapping them. */
function wrapHistory(method: 'pushState' | 'replaceState'): () => void {
  const { history } = window
  const original = history[method]
  const wrapped: typeof original = function (this: History, ...args) {
    original.apply(this, args)
    notify()
  }
  history[method] = wrapped
  return () => {
    // If someone wrapped it after us, restoring would drop their wrapper. Ours then stays in the
    // chain and does nothing, because there are no listeners.
    if (history[method] === wrapped) history[method] = original
  }
}

/** Every tracker shares a single history wrapper, so they can unmount in any order. */
function onNavigation(listener: () => void): () => void {
  listeners.add(listener)
  if (!uninstall) {
    const restorePush = wrapHistory('pushState')
    const restoreReplace = wrapHistory('replaceState')
    window.addEventListener('popstate', notify)
    uninstall = () => {
      window.removeEventListener('popstate', notify)
      restorePush()
      restoreReplace()
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    uninstall?.()
    uninstall = undefined
  }
}

/** Last path reported to each client, shared by all the providers that use that client. */
const views = new WeakMap<Client, { trackers: number; path?: string }>()

/** Reports the current page and each later path change, once per client. */
export function trackPageViews(client: Client): () => void {
  const view = views.get(client) ?? { trackers: 0 }
  views.set(client, view)
  view.trackers++

  const track = (extra?: Record<string, unknown>) => {
    const path = window.location.pathname
    if (path === view.path) return
    view.path = path
    client.logScreen?.(path, { url: stripUrl(window.location.href), ...extra })
  }

  track({ referrer: stripUrl(document.referrer) || undefined })
  const stop = onNavigation(() => track())

  return () => {
    stop()
    view.trackers--
    // Deferred because StrictMode unmounts and mounts again synchronously: that is the same view
    queueMicrotask(() => {
      if (view.trackers === 0 && views.get(client) === view) views.delete(client)
    })
  }
}
