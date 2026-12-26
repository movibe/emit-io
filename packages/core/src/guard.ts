function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function'
}

/**
 * Runs third-party code (transport, provider, callback) so that neither a throw nor a
 * rejected promise escapes: both are reported through console.error under `label`.
 * Returns a promise that never rejects when `fn` is async, otherwise undefined.
 */
export function guard(label: string, fn: () => unknown): Promise<void> | undefined {
  const report = (err: unknown): void => console.error(label, err)
  try {
    const result = fn()
    if (isPromiseLike(result)) return Promise.resolve(result).then(() => undefined, report)
  } catch (err) {
    report(err)
  }
  return undefined
}

/** Waits for `promise`, which must not reject, up to `ms`. Resolves to false when time ran out. */
export async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), Math.max(0, ms))
  })
  const settled = await Promise.race([promise.then(() => true), timeout])
  clearTimeout(timer)
  return settled
}
