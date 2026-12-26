import { describe, expect, test } from 'vitest'
import { EmitIoStrategy } from '../index.js'
import { createMockTransport } from '../test-utils.js'

describe('context.err', () => {
  test.each([
    'warn',
    'error',
    'fatal',
  ] as const)('%s() promotes an Error to entry.error', (level) => {
    const transport = createMockTransport()
    const emit = new EmitIoStrategy({ transports: [transport] })
    const err = new Error('boom')
    const context = { err, a: 1 }

    emit[level]('failed', context)
    emit[level]('failed', { err })

    expect(transport.entries[0].error).toBe(err)
    expect(transport.entries[0].context).toEqual({ a: 1 })
    expect(transport.entries[1].context).toBeUndefined()
    expect(context.err).toBe(err)
  })

  test('anything that is not an Error stays in the context', () => {
    const transport = createMockTransport()
    new EmitIoStrategy({ transports: [transport] }).error('failed', { err: 'text' })
    expect(transport.entries[0].error).toBeUndefined()
    expect(transport.entries[0].context).toEqual({ err: 'text' })
  })
})
