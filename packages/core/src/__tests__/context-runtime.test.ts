import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// `require` exists in Node, so the fallback order is observed through which source is asked.
describe('AsyncLocalStorage lookup', () => {
  const original = process.getBuiltinModule

  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    process.getBuiltinModule = original
    delete (globalThis as any).AsyncLocalStorage
    vi.resetModules()
  })

  async function propagates(): Promise<boolean> {
    const { runWithContext, getContext } = await import('../context.js')
    return runWithContext({ id: 1 }, async () => {
      await Promise.resolve()
      return getContext()?.id === 1
    })
  }

  test('uses the global first (edge runtimes)', async () => {
    const Global = vi.fn(class extends AsyncLocalStorage<unknown> {})
    ;(globalThis as any).AsyncLocalStorage = Global
    process.getBuiltinModule = vi.fn() as any
    expect(await propagates()).toBe(true)
    expect(Global).toHaveBeenCalledTimes(1)
    expect(process.getBuiltinModule).not.toHaveBeenCalled()
  })

  test('then process.getBuiltinModule (Workers with nodejs_compat, Node)', async () => {
    process.getBuiltinModule = vi.fn(() => ({ AsyncLocalStorage })) as any
    expect(await propagates()).toBe(true)
    expect(process.getBuiltinModule).toHaveBeenCalledWith('node:async_hooks')
  })
})
