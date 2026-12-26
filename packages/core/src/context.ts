type Context = Record<string, unknown>

type Store = {
  run<T>(ctx: Context | undefined, fn: () => T): T
  getStore(): Context | undefined
}

function createStore(): Store {
  try {
    // No static `node:async_hooks` import: it would break Workers without a compatibility flag and
    // browser bundlers. The global covers edge runtimes, getBuiltinModule covers Node and Workers
    // with nodejs_compat, and require covers older Node versions.
    const runtime = globalThis as {
      AsyncLocalStorage?: new () => Store
      process?: {
        getBuiltinModule?(id: string): { AsyncLocalStorage?: new () => Store } | undefined
      }
    }
    const AsyncLocalStorage: new () => Store =
      runtime.AsyncLocalStorage ??
      runtime.process?.getBuiltinModule?.('node:async_hooks')?.AsyncLocalStorage ??
      require('node:async_hooks').AsyncLocalStorage
    return new AsyncLocalStorage()
  } catch {
    return {
      run: (_ctx, fn) => fn(),
      getStore: () => undefined,
    }
  }
}

const store = createStore()

/** What `logger.set()` adds to the entry that ends a request */
export type RequestFields = { values: Record<string, unknown>; open: boolean }

/** The request that a context or a logger belongs to */
const requests = new WeakMap<object, RequestFields>()

/** `target` is a context object or a logger. */
export function bindRequest(target: object, fields: RequestFields | undefined): void {
  if (fields) requests.set(target, fields)
}

export function getBoundRequest(target: object | undefined): RequestFields | undefined {
  return target && requests.get(target)
}

/**
 * Runs `fn` with `ctx` merged into every log entry emitted inside it, across awaits.
 * Where the runtime has no AsyncLocalStorage (browsers, React Native, Workers without
 * `nodejs_compat`) `fn` still runs, but the context is not propagated.
 */
export function runWithContext<T>(ctx: Context, fn: () => T): T {
  const parent = store.getStore()
  const merged = parent ? { ...parent, ...ctx } : ctx
  bindRequest(merged, getBoundRequest(ctx) ?? getBoundRequest(parent))
  return store.run(merged, fn)
}

/**
 * Returns a function that runs `fn` in the context of now, whatever the context is then: nothing is
 * merged, and without a context now `fn` has none either. For work that ends somewhere else, such
 * as a stream or a queue.
 */
export function captureContext(): <T>(fn: () => T) => T {
  const context = store.getStore()
  return (fn) => store.run(context, fn)
}

export function getContext(): Context | undefined {
  return store.getStore()
}
