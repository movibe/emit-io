import { guard, settlesWithin } from './guard.js'
import { createId } from './id.js'
import { safeStringify, snapshotEntry } from './serialize.js'
import type { LogEntry, Transport } from './types.js'

/** Who did it, or what it was done to. Use ids: names and emails may be masked. */
export type AuditSubject = { type: string; id: string; [key: string]: unknown }

export type AuditEvent = {
  /** What happened, e.g. `invoice.refund` */
  action: string
  actor: AuditSubject
  target?: AuditSubject
  /** Default `success`. `denied` is for attempts without permission. */
  outcome?: 'success' | 'failure' | 'denied'
  reason?: string
  /** The values that changed */
  changes?: { before?: unknown; after?: unknown }
}

/** Links a record to the previous one, see `auditTrail()` */
export type AuditSeal = {
  /** One chain per `auditTrail()`, so one per process */
  chain: string
  /** Position in the chain, from 1 */
  seq: number
  previousHash: string
  hash: string
}

export type AuditRecord = AuditEvent & {
  id: string
  /** ISO 8601 */
  at: string
  outcome: NonNullable<AuditEvent['outcome']>
  seal?: AuditSeal
}

/**
 * Set on the entries of `logger.audit()`, because anyone can log a context that looks like a record.
 * A registered symbol: the emitter and `auditTrail()` may come from two copies of this package.
 */
const IS_AUDIT = Symbol.for('emit-io.audit')

export function markAudit(entry: LogEntry): LogEntry {
  return Object.assign({ ...entry }, { [IS_AUDIT]: true })
}

/**
 * The audit record in the context of an entry, or of a parsed log line, otherwise undefined. It goes
 * by the shape of `context.audit`; `auditTrail()` also checks that `logger.audit()` wrote it.
 */
export function getAuditRecord(entry: Pick<LogEntry, 'context'>): AuditRecord | undefined {
  const audit = entry.context?.audit as Partial<AuditRecord> | undefined
  return typeof audit?.action === 'string' && typeof audit.id === 'string'
    ? (audit as AuditRecord)
    : undefined
}

/** JSON with sorted keys: a store may return the keys of a record in another order. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(JSON.parse(safeStringify(value)), (_key, current) =>
    typeof current === 'object' && current !== null && !Array.isArray(current)
      ? Object.fromEntries(Object.entries(current).sort(([a], [b]) => (a < b ? -1 : 1)))
      : current,
  )
}

async function createSigner(secret: string): Promise<(record: AuditRecord) => Promise<string>> {
  if (!secret) throw new Error('auditTrail needs a secret')
  const encoder = new TextEncoder()
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), algorithm, false, [
    'sign',
  ])
  return async (record) => {
    const { hash: _hash, ...seal } = record.seal as AuditSeal
    const data = encoder.encode(canonicalJson({ ...record, seal }))
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, data))
    return Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
}

/** How long flush() and close() wait for records that the transport was given */
const DELIVERY_TIMEOUT_MS = 5000

export type AuditTrailOptions = {
  /**
   * Seals the records with this key, so that `verifyAuditTrail()` finds the ones that were changed,
   * removed or reordered. Keep it away from whoever can write to the destination.
   */
  secret?: string
}

/**
 * Sends only the audit records to `transport`, which must accept INFO entries:
 *
 * ```ts
 * auditTrail(new HTTPTransport({ url }), { secret: process.env.AUDIT_SECRET })
 * ```
 */
export function auditTrail(transport: Transport, options: AuditTrailOptions = {}): Transport {
  const { secret } = options
  const signer = secret === undefined ? undefined : createSigner(secret)
  // Reported by the first record that needs it
  signer?.catch(() => {})
  const chain = createId()
  let seq = 0
  let previousHash = ''
  /** Settles when every record so far is sealed and given to the transport */
  let tail: Promise<void> | undefined
  const deliveries = new Set<Promise<void>>()

  const seal = async (entry: LogEntry): Promise<LogEntry> => {
    const sign = await signer!
    const record = getAuditRecord(entry) as AuditRecord
    const sealed = { ...record, seal: { chain, seq: seq + 1, previousHash, hash: '' } }
    sealed.seal.hash = await sign(sealed)
    seq = sealed.seal.seq
    previousHash = sealed.seal.hash
    return { ...entry, context: { ...entry.context, audit: sealed } }
  }

  const deliver = (entry: LogEntry, label: string) => {
    const delivery = guard(label, () => transport.log(entry))
    if (!delivery) return
    deliveries.add(delivery)
    delivery.then(() => deliveries.delete(delivery))
  }

  /** Calls the transport first: it may be what makes the deliveries settle. */
  const finish = async (method: 'flush' | 'close') => {
    await tail
    await transport[method]?.()
    if (await settlesWithin(Promise.all(deliveries), DELIVERY_TIMEOUT_MS)) return
    console.error(
      `[auditTrail] ${transport.name} did not deliver ${deliveries.size} records in ${DELIVERY_TIMEOUT_MS} ms`,
    )
    deliveries.clear()
  }

  return {
    name: `audit:${transport.name}`,
    minLevel: transport.minLevel,
    get enabled() {
      return transport.enabled
    },
    log(entry) {
      const record = IS_AUDIT in entry && getAuditRecord(entry)
      if (!record) return
      if (!signer) return transport.log(entry)
      const current = snapshotEntry(entry)
      const label = `[auditTrail] record ${record.id} was not delivered:`
      // One at a time: each record needs the hash of the one before it
      const previous = tail
      tail = guard(label, async () => {
        await previous
        deliver(await seal(current), label)
      })
    },
    flush: () => finish('flush'),
    close: () => finish('close'),
  }
}

export type AuditProblem = {
  /** `changed`: does not match its seal. `missing`: records before this one are gone. */
  type: 'changed' | 'missing' | 'unsealed'
  record: AuditRecord
}

/**
 * Checks records written through `auditTrail()` with a `secret`, in any order. Returns the problems
 * found, none when the trail is intact. The end of a chain cannot vouch for itself: records removed
 * from the end, or whole chains, are only noticed by comparing with another copy.
 */
export async function verifyAuditTrail(
  records: Iterable<AuditRecord>,
  secret: string,
): Promise<AuditProblem[]> {
  const sign = await createSigner(secret)
  const problems: AuditProblem[] = []
  const chains = new Map<string, Array<AuditRecord & { seal: AuditSeal }>>()
  for (const record of records) {
    const { seal } = record
    if (!seal) {
      problems.push({ type: 'unsealed', record })
    } else if ((await sign(record)) !== seal.hash) {
      problems.push({ type: 'changed', record })
    }
    if (seal) chains.set(seal.chain, [...(chains.get(seal.chain) ?? []), { ...record, seal }])
  }
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.seal.seq - b.seal.seq)
    let previous: AuditSeal = { chain: '', seq: 0, previousHash: '', hash: '' }
    for (const record of chain) {
      const { seal } = record
      // The same record twice is a delivery that was retried
      if (seal.hash === previous.hash) continue
      if (seal.previousHash !== previous.hash) problems.push({ type: 'missing', record })
      previous = seal
    }
  }
  return problems
}
