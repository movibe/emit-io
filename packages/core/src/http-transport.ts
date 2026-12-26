// HTTPTransport — batches LogEntries and POSTs them via fetch.
//
// Behaviour:
//   - log(entry) enqueues; a batch is sent when batchSize is reached or flushIntervalMs elapses.
//   - Those batches are sent one at a time, in order.
//   - flush() sends everything that is waiting at once, next to a batch still in flight, and
//     resolves when everything enqueued before it settled.
//   - Nothing waits longer for a send than its timeouts and retries can take.
//   - Retry: exponential backoff (retryBackoffMs * 2^attempt) for network errors, timeouts, 408,
//     429 and 5xx. Other 4xx responses are final.
//   - A batch that cannot be delivered is dropped and reported (never throws).
//   - At most maxBufferSize entries wait to be sent; beyond that the oldest are dropped.
//   - Timer is lazy (started on first log()), unref'd in Node, cleared in close().

import { guard, settlesWithin } from './guard.js'
import { safeStringify, snapshotEntry } from './serialize.js'
import type { LogEntry, Transport } from './types.js'
import { LogLevel, resolveEnabled } from './types.js'

export type HTTPTransportOptions = {
  url: string
  name?: string
  minLevel?: LogLevel
  batchSize?: number
  flushIntervalMs?: number
  maxRetries?: number
  retryBackoffMs?: number
  headers?: Record<string, string>
  timeoutMs?: number
  /** Max entries waiting to be sent, not counting batches in flight (default 10000) */
  maxBufferSize?: number
  serializer?: (entries: LogEntry[]) => string
  /** Default: globalThis.fetch, resolved on every request */
  fetch?: typeof fetch
  /** Called with the entries that were dropped, after a failed delivery or a full buffer */
  onError?: (err: Error, entries: LogEntry[]) => void
  enabled?: boolean
}

type Send = {
  /** Never rejects, but may never settle on runtimes that drop the promises of a past request */
  done: Promise<void>
  deadline: number
}

function defaultSerializer(entries: LogEntry[]): string {
  const items = entries.map((entry) => {
    try {
      return safeStringify(entry)
    } catch {
      // A throwing getter or toJSON in one entry must not lose the whole batch
      const { name, message, stack } = entry.error ?? {}
      const error = entry.error && { name, message, stack }
      return safeStringify({ ...entry, context: '[Unserializable]', error })
    }
  })
  return `{"entries":[${items.join(',')}]}`
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

function isFinalStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

export class HTTPTransport implements Transport {
  readonly name: string
  readonly minLevel: LogLevel
  enabled: boolean

  private readonly url: string
  private readonly batchSize: number
  private readonly flushIntervalMs: number
  private readonly maxRetries: number
  private readonly retryBackoffMs: number
  private readonly headers: Record<string, string>
  private readonly timeoutMs: number
  private readonly serializer: (entries: LogEntry[]) => string
  private readonly maxBufferSize: number
  /** Longest time a send can take, with all its retries */
  private readonly maxSendMs: number
  private readonly fetchFn?: typeof fetch
  private readonly onError?: (err: Error, entries: LogEntry[]) => void

  private buffer: LogEntry[] = []
  /** Batches waiting to be sent */
  private queue: LogEntry[][] = []
  /** Entries in `buffer` and `queue` */
  private pending = 0
  /** Unfinished sends */
  private readonly sends = new Set<Send>()
  /** The unfinished send that was started by batch size or interval */
  private background?: Send
  /** Entries dropped by a full buffer and not reported yet */
  private overflow: LogEntry[] = []
  private lastOverflowReport = Number.NEGATIVE_INFINITY
  private timer: ReturnType<typeof setInterval> | null = null
  private closed = false

  constructor(options: HTTPTransportOptions) {
    this.name = options.name ?? 'http'
    this.minLevel = options.minLevel ?? LogLevel.DEBUG
    this.url = options.url
    this.maxBufferSize = Math.max(1, options.maxBufferSize ?? 10_000)
    // A batch larger than the buffer could never fill up
    this.batchSize = Math.min(options.batchSize ?? 50, this.maxBufferSize)
    this.flushIntervalMs = options.flushIntervalMs ?? 5000
    this.maxRetries = options.maxRetries ?? 3
    this.retryBackoffMs = options.retryBackoffMs ?? 1000
    this.headers = options.headers ?? {}
    this.timeoutMs = options.timeoutMs ?? 10000
    this.maxSendMs =
      this.timeoutMs * (this.maxRetries + 1) +
      this.retryBackoffMs * (2 ** this.maxRetries - 1) +
      1000
    this.serializer = options.serializer ?? defaultSerializer
    this.fetchFn = options.fetch
    this.onError = options.onError
    this.enabled = resolveEnabled(options)
  }

  log(entry: LogEntry): void {
    if (this.closed) return
    // Safety net: skip if below minLevel (primary filtering is upstream)
    if (entry.level < this.minLevel) return

    if (this.pending >= this.maxBufferSize) this.dropOldest()
    this.buffer.push(snapshotEntry(entry))
    this.pending += 1

    // Start lazy timer on first log
    if (this.timer === null) {
      this.timer = setInterval(() => {
        this.reportOverflow()
        this.sendBuffer()
      }, this.flushIntervalMs)
      // unref so this timer doesn't keep Node.js alive
      if (typeof this.timer === 'object' && this.timer !== null && 'unref' in this.timer) {
        ;(this.timer as { unref(): void }).unref()
      }
    }

    // Size-based flush
    if (this.buffer.length >= this.batchSize) {
      this.sendBuffer()
    }
  }

  async flush(): Promise<void> {
    this.reportOverflow()
    this.enqueueBuffer()
    // Sent from here instead of waiting for earlier sends: on Workers those may belong to a request
    // that ended, and never settle. A count, because entries logged meanwhile must not extend it.
    for (let left = this.queue.length; left > 0; left--) {
      const send = this.sendNext()
      if (!send) break
      await this.waitFor(send)
    }
    await Promise.all([...this.sends].map((send) => this.waitFor(send)))
  }

  /** Waits until the send has settled or its deadline has passed. */
  private async waitFor(send: Send): Promise<void> {
    if (!(await settlesWithin(send.done, send.deadline - Date.now()))) this.sends.delete(send)
  }

  async close(): Promise<void> {
    this.closed = true

    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }

    await this.flush()
  }

  /** Moves the buffer to the queue, behind the batches already waiting. */
  private enqueueBuffer(): void {
    if (this.buffer.length === 0) return
    this.queue.push(this.buffer)
    this.buffer = []
  }

  private sendBuffer(): void {
    this.enqueueBuffer()
    this.sendInBackground()
  }

  /** Sends the queue one batch at a time. A send past its deadline no longer holds the others. */
  private sendInBackground(): void {
    if (this.background) {
      if (Date.now() < this.background.deadline) return
      this.sends.delete(this.background)
    }
    const send = this.sendNext()
    this.background = send
    send?.done.then(() => {
      if (this.background !== send) return
      this.background = undefined
      this.sendInBackground()
    })
  }

  /** Starts right away: the runtime may not run another tick (e.g. page unload). */
  private sendNext(): Send | undefined {
    const batch = this.queue.shift()
    if (!batch) return undefined
    this.pending -= batch.length
    const send: Send = {
      done: this.sendWithRetry(batch).then(() => {
        this.sends.delete(send)
      }),
      deadline: Date.now() + this.maxSendMs,
    }
    this.sends.add(send)
    return send
  }

  private dropOldest(): void {
    const oldest = this.queue[0] ?? this.buffer
    this.overflow.push(oldest.shift()!)
    this.pending -= 1
    if (this.queue[0]?.length === 0) this.queue.shift()

    // Report the first drop at once, then at most once per flush interval or full buffer
    const sinceLastReport = Date.now() - this.lastOverflowReport
    if (sinceLastReport >= this.flushIntervalMs || this.overflow.length >= this.maxBufferSize) {
      this.reportOverflow()
    }
  }

  private reportOverflow(): void {
    if (this.overflow.length === 0) return
    const entries = this.overflow
    this.overflow = []
    this.lastOverflowReport = Date.now()
    this.reportDropped(new Error(`buffer full (maxBufferSize: ${this.maxBufferSize})`), entries)
  }

  private reportDropped(error: Error, entries: LogEntry[], detail = ''): void {
    guard('[HTTPTransport] onError failed:', () => this.onError?.(error, entries))
    console.error(`[HTTPTransport] dropped ${entries.length} entries${detail}:`, error)
  }

  /** Never rejects. */
  private async sendWithRetry(batch: LogEntry[]): Promise<void> {
    let body: string
    try {
      body = this.serializer(batch)
    } catch (err) {
      this.reportDropped(toError(err), batch, ', serializer failed')
      return
    }

    for (let attempt = 0; ; attempt++) {
      let error: Error
      let final = false
      try {
        const status = await this.post(body)
        if (status === undefined) return
        error = new Error(`HTTP ${status}`)
        final = isFinalStatus(status)
      } catch (err) {
        error = toError(err)
      }

      if (final || attempt >= this.maxRetries) {
        this.reportDropped(error, batch, ` after ${attempt} retries`)
        return
      }
      await new Promise<void>((r) => setTimeout(r, this.retryBackoffMs * 2 ** attempt))
    }
  }

  /** Returns the status of a failed response, or undefined on success. */
  private async post(body: string): Promise<number | undefined> {
    const ctrl = new AbortController()
    let timeoutId: ReturnType<typeof setTimeout> | undefined
    // Not only the signal: a custom fetch may ignore it
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        ctrl.abort()
        reject(new Error(`no response in ${this.timeoutMs} ms`))
      }, this.timeoutMs)
    })
    try {
      // Called through a local variable: as a method, browsers throw "Illegal invocation"
      const fetchFn = this.fetchFn ?? globalThis.fetch
      const request = fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...this.headers },
        body,
        signal: ctrl.signal,
      })
      const res = await Promise.race([request, timeout])
      return res.ok ? undefined : res.status
    } finally {
      clearTimeout(timeoutId)
    }
  }
}
