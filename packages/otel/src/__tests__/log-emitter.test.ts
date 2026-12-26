import { logs } from '@opentelemetry/api-logs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { LogEmitter } from '../log-emitter.js'

// Stands in for the logs API that @opentelemetry/api has since 1.10
const stable = vi.hoisted(() => ({
  enabled: false,
  emit: vi.fn(),
  forceFlush: vi.fn(async () => {}),
}))

vi.mock('@opentelemetry/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@opentelemetry/api')>()
  const getLogger = () => ({ emit: stable.emit, enabled: () => stable.enabled })
  const api = {
    getLogger,
    getLoggerProvider: () => ({ getLogger, forceFlush: stable.forceFlush }),
  }
  return { ...actual, default: { ...actual.default, logs: api } }
})

describe('LogEmitter with the global provider', () => {
  const apiLogsEmit = vi.fn()

  beforeEach(() => {
    logs.setGlobalLoggerProvider({ getLogger: () => ({ emit: apiLogsEmit }) } as any)
  })

  afterEach(() => {
    logs.disable()
    vi.clearAllMocks()
  })

  test('uses the provider registered in @opentelemetry/api, even when registered late', () => {
    stable.enabled = false
    const emitter = new LogEmitter('test')
    emitter.emit({ body: 'before' })
    stable.enabled = true
    emitter.emit({ body: 'after' })

    expect(apiLogsEmit.mock.calls).toEqual([[{ body: 'before' }]])
    expect(stable.emit.mock.calls).toEqual([[{ body: 'after' }]])
  })

  test('an explicit provider wins over the global ones', () => {
    stable.enabled = true
    const emit = vi.fn()
    new LogEmitter('test', { getLogger: () => ({ emit }) } as any).emit({ body: 'x' })
    expect(emit).toHaveBeenCalledTimes(1)
    expect(stable.emit).not.toHaveBeenCalled()
    expect(apiLogsEmit).not.toHaveBeenCalled()
  })

  test('flush() reaches the provider registered in @opentelemetry/api', async () => {
    await new LogEmitter('test').flush()
    expect(stable.forceFlush).toHaveBeenCalledTimes(1)
  })
})
