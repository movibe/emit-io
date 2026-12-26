import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  type AuditRecord,
  auditTrail,
  EmitIoStrategy,
  getAuditRecord,
  JSONTransport,
  LogLevelEnum,
  rateLimit,
  redact,
  sample,
  startRequest,
  type Transport,
  verifyAuditTrail,
} from '../index.js'
import { createMockTransport, createTestEmitter } from '../test-utils.js'

const refund = {
  action: 'invoice.refund',
  actor: { type: 'user', id: 'u1' },
  target: { type: 'invoice', id: 'inv_1' },
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('logger.audit()', () => {
  test('writes the record with its context', () => {
    const { emit, transport } = createTestEmitter()
    const request = startRequest(emit, { method: 'POST', url: '/r', requestId: 'r1' })
    request.logger.audit({ ...refund, outcome: 'denied', reason: 'not the owner' })
    emit.audit(refund)
    const [, first, second] = transport.entries
    expect(first).toMatchObject({ message: 'audit', level: LogLevelEnum.INFO })
    expect(first.context).toMatchObject({
      requestId: 'r1',
      audit: { ...refund, outcome: 'denied', reason: 'not the owner', at: expect.any(String) },
    })
    expect(getAuditRecord(second)?.outcome).toBe('success')
    expect(getAuditRecord(second)?.id).not.toBe(getAuditRecord(first)?.id)
    expect(getAuditRecord({ context: { audit: true } })).toBeUndefined()
  })

  test('sampling, rate limits and consent do not drop it, redaction still applies', () => {
    const { emit, transport } = createTestEmitter()
    emit.setConsent({ analytics: false })
    emit.addPlugin(sample({ rate: 0 }))
    emit.addPlugin(rateLimit({ max: 0, windowMs: 1000 }))
    emit.addPlugin(redact({ paths: ['audit.changes.after.salary'] }))
    emit.info('dropped')
    emit.audit({ ...refund, changes: { after: { salary: 10, password: 'x', role: 'admin' } } })
    expect(transport.entries).toHaveLength(1)
    expect(getAuditRecord(transport.entries[0])?.changes?.after).toEqual({
      salary: '[REDACTED]',
      password: '[REDACTED]',
      role: 'admin',
    })
  })
})

describe('auditTrail()', () => {
  async function write(count: number, secret?: string) {
    const lines: string[] = []
    const write = (line: string) => void lines.push(line)
    const other = createMockTransport()
    const emit = new EmitIoStrategy({
      transports: [auditTrail(new JSONTransport({ write }), { secret }), other],
    })
    emit.info('not an audit record')
    for (let i = 1; i <= count; i++) {
      emit.audit({ ...refund, changes: { before: { b: 1n, a: new Date(0) }, after: { n: i } } })
    }
    await emit.close()
    expect(other.entries).toHaveLength(count + 1)
    return lines.map((line) => JSON.parse(line).context.audit as AuditRecord)
  }

  test('without a secret only filters', async () => {
    const records = await write(2)
    expect(records).toHaveLength(2)
    expect(records[0].seal).toBeUndefined()
    expect(await verifyAuditTrail(records, 's')).toMatchObject([
      { type: 'unsealed' },
      { type: 'unsealed' },
    ])
  })

  test('an intact trail has no problems, in any order and with repeated deliveries', async () => {
    const [a, b] = [await write(4, 's'), await write(2, 's')]
    expect(a.map((record) => record.seal?.seq)).toEqual([1, 2, 3, 4])
    const reordered = Object.fromEntries(Object.entries(a[1]).reverse()) as AuditRecord
    expect(await verifyAuditTrail([...b, a[3], a[2], reordered, a[0], a[2]], 's')).toEqual([])
  })

  test('finds changed and missing records', async () => {
    const records = await write(5, 's')
    const changed = { ...records[1], actor: { type: 'user', id: 'someone-else' } }
    const problems = await verifyAuditTrail([records[0], changed, records[2], records[4]], 's')
    expect(problems.map(({ type, record }) => [type, record.seal?.seq])).toEqual([
      ['changed', 2],
      ['missing', 5],
    ])
    expect(await verifyAuditTrail(records.slice(1), 's')).toMatchObject([{ type: 'missing' }])
    expect(await verifyAuditTrail(records, 'other secret')).toHaveLength(5)
  })

  test('a renumbered record does not pass', async () => {
    const [a, , c] = await write(3, 's')
    const forged = { ...c, seal: { ...c.seal!, seq: 2, previousHash: a.seal!.hash } }
    expect(await verifyAuditTrail([a, forged], 's')).toMatchObject([{ type: 'changed' }])
  })

  test('a failed delivery is reported and does not stop the next ones', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sent: AuditRecord[] = []
    const emit = new EmitIoStrategy({
      transports: [
        auditTrail(
          {
            name: 'flaky',
            minLevel: LogLevelEnum.INFO,
            async log(entry) {
              const record = getAuditRecord(entry)!
              if (record.seal?.seq === 2) throw new Error('down')
              sent.push(record)
            },
          },
          { secret: 's' },
        ),
      ],
    })
    for (let i = 0; i < 3; i++) emit.audit(refund)
    await emit.flush()
    expect(error).toHaveBeenCalledOnce()
    expect(sent.map((record) => record.seal?.seq)).toEqual([1, 3])
    expect(await verifyAuditTrail(sent, 's')).toMatchObject([{ type: 'missing' }])
  })

  test('an empty secret is an error, not an unsealed trail', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await write(1, '')).toEqual([])
    expect(error.mock.calls[0][1]).toEqual(new Error('auditTrail needs a secret'))
  })
})

describe('only logger.audit() writes to a trail', () => {
  const fake = { id: 'x', action: 'invoice.refund' }

  test('an entry that looks like a record is not one', async () => {
    const trail = createMockTransport()
    const emit = new EmitIoStrategy({ transports: [auditTrail(trail)] })
    emit.info('x', { audit: fake })
    emit.child({ audit: fake }).warn('x')
    expect(trail.entries).toEqual([])
  })

  test('a record passes through children, plugins that build a new entry, and the seal', async () => {
    const trail = createMockTransport()
    const emit = new EmitIoStrategy({
      transports: [auditTrail(auditTrail(trail, { secret: 's' }))],
      plugins: [
        ({ level, message, timestamp, context }) => ({ level, message, timestamp, context }),
        redact({ paths: ['audit.reason'] }),
      ],
    })
    emit.child({ a: 1 }).audit({ ...refund, reason: 'x', changes: { after: { token: 't' } } })
    await emit.close()
    expect(trail.entries).toHaveLength(1)
    expect(getAuditRecord(trail.entries[0])).toMatchObject({
      reason: '[REDACTED]',
      seal: { seq: 1 },
    })
  })

  test('what changes after the call is neither sealed nor delivered', async () => {
    const trail = createMockTransport()
    const emit = new EmitIoStrategy({ transports: [auditTrail(trail, { secret: 's' })] })
    const after: Record<string, unknown> = { status: 'paid' }
    emit.audit({ ...refund, changes: { after } })
    after.password = 'secret'
    await emit.close()
    const record = getAuditRecord(trail.entries[0])
    expect(record?.changes?.after).toEqual({ status: 'paid' })
    expect(await verifyAuditTrail([record as AuditRecord], 's')).toEqual([])
  })
})

describe('auditTrail() around a transport that is slow to deliver', () => {
  test('a log() that waits for flush() does not hold close(), nor the next records', async () => {
    const delivered: number[] = []
    let waiting: Array<() => void> = []
    const batching: Transport = {
      name: 'batching',
      minLevel: LogLevelEnum.INFO,
      log: (entry) =>
        new Promise<void>((resolve) => {
          waiting.push(() => {
            delivered.push(getAuditRecord(entry)?.seal?.seq as number)
            resolve()
          })
        }),
      flush: () => {
        for (const deliver of waiting) deliver()
        waiting = []
      },
    }
    const emit = new EmitIoStrategy({ transports: [auditTrail(batching, { secret: 's' })] })
    emit.audit(refund)
    emit.audit(refund)
    await emit.close()
    expect(delivered).toEqual([1, 2])
  }, 4000)

  test('flush() waits for a delivery, but not forever', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let done = false
    const create = (log: Transport['log']) =>
      auditTrail({ name: 't', minLevel: LogLevelEnum.INFO, log }, { secret: 's' })
    const slow = new EmitIoStrategy({
      transports: [
        create(async () => {
          await new Promise((resolve) => setTimeout(resolve, 20))
          done = true
        }),
      ],
    })
    slow.audit(refund)
    await slow.flush()
    expect(done).toBe(true)

    vi.useFakeTimers()
    try {
      const stalled = create(() => new Promise(() => {}))
      new EmitIoStrategy({ transports: [stalled] }).audit(refund)
      // Not through the emitter, which has a timer of its own: this one starts after the sealing
      const closing = stalled.close?.()
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0))
      await vi.advanceTimersByTimeAsync(5000)
      await closing
    } finally {
      vi.useRealTimers()
    }
    expect(error).toHaveBeenCalledOnce()
  }, 15_000)
})
