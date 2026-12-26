export const DEFAULT_SCOPE_NAME = 'emit-io-otel'
export const SCOPE_VERSION = '1.0.0'

/**
 * Exports what an SDK provider has buffered. forceFlush is not part of the API interfaces, and the
 * global tracer provider is a proxy that only exposes it on its delegate.
 */
export async function forceFlush(provider: unknown): Promise<void> {
  const proxy = provider as { getDelegate?(): unknown } | undefined
  const target = (proxy?.getDelegate?.() ?? provider) as { forceFlush?(): unknown } | undefined
  await target?.forceFlush?.()
}
