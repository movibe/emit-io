import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ConsoleTransport } from '../console.js'
import { DevToolsTransport } from '../devtools-transport.js'
import { JSONTransport } from '../json-transport.js'
import { safeStringify } from '../serialize.js'
import type { LogEntry } from '../types.js'
import { LogLevel } from '../types.js'

function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    level: LogLevel.INFO,
    message: 'hello',
    timestamp: new Date('2026-01-02T03:04:05.678Z'),
    ...overrides,
  }
}

function circular(): Record<string, unknown> {
  const value: Record<string, unknown> = { a: 1, big: 10n }
  value.self = value
  return value
}

describe('safeStringify', () => {
  test('errors keep name, message, stack and cause at any depth', () => {
    const error = new TypeError('outer', { cause: new Error('inner') })
    const parsed = JSON.parse(safeStringify({ deep: [{ error }] })).deep[0].error
    expect(parsed).toMatchObject({ name: 'TypeError', message: 'outer', stack: error.stack })
    expect(parsed.cause).toMatchObject({ name: 'Error', message: 'inner' })
  })

  test('an error with its own toJSON does not leak through it', () => {
    const error = Object.assign(new Error('x'), { toJSON: () => ({ authorization: 'secret' }) })
    expect(safeStringify({ error })).not.toContain('secret')
  })

  test('BigInt and circular references, but not repeated ones', () => {
    const shared = { s: 1 }
    const error = new Error('loop')
    error.cause = error
    expect(
      JSON.parse(safeStringify({ ...circular(), x: shared, y: shared, d: new Date(0) })),
    ).toEqual({
      a: 1,
      big: '10',
      self: { a: 1, big: '10', self: '[Circular]' },
      x: shared,
      y: shared,
      d: '1970-01-01T00:00:00.000Z',
    })
    expect(JSON.parse(safeStringify(error)).cause).toBe('[Circular]')
  })
})

describe('transports', () => {
  let log: ReturnType<typeof vi.spyOn>
  let error: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {})
    error = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    log.mockRestore()
    error.mockRestore()
  })

  test.each([true, false])('ConsoleTransport pretty:%s survives circular context', (pretty) => {
    new ConsoleTransport({ pretty }).log(entry({ context: circular() }))
    expect(log.mock.calls[0][0]).toContain('"self":"[Circular]"')
  })

  test('ConsoleTransport pretty:false has ISO time, context and error', () => {
    const err = new Error('boom')
    new ConsoleTransport({ pretty: false }).log(
      entry({ level: LogLevel.ERROR, context: { k: 'v' }, error: err }),
    )
    expect(error.mock.calls[0][0]).toBe(
      `2026-01-02T03:04:05.678Z [ERROR] hello {"k":"v"}\n  ${err.stack}`,
    )
  })

  test('ConsoleTransport prints the message when the stack has only frames', () => {
    const err = new Error('boom')
    err.stack = 'foo@app.js:1:2'
    new ConsoleTransport().log(entry({ level: LogLevel.ERROR, error: err }))
    expect(error.mock.calls[0][0]).toContain('Error: boom\nfoo@app.js:1:2')
  })

  test('JSONTransport keeps the entry when the context is circular', () => {
    const lines: string[] = []
    const err = new Error('boom', { cause: new Error('why') })
    new JSONTransport({ write: (l) => lines.push(l) }).log(
      entry({ context: { ...circular(), nested: err }, error: err }),
    )
    const parsed = JSON.parse(lines[0])
    expect(parsed.msg).toBe('hello')
    expect(parsed.context.big).toBe('10')
    expect(parsed.context.nested.message).toBe('boom')
    expect(parsed.error.cause.message).toBe('why')
  })

  test('DevToolsTransport sends circular entries and drops unserializable ones without looping', () => {
    const sent: string[] = []
    let ws!: { readyState: number; onopen?: () => void }
    class FakeWebSocket {
      readyState = 0
      onopen?: () => void
      constructor() {
        ws = this
      }
      send(data: string) {
        sent.push(data)
      }
      close() {}
    }
    const transport = new DevToolsTransport({ WebSocketClass: FakeWebSocket as any })
    const hostile = {
      get x() {
        throw new Error('getter')
      },
    }
    transport.log(entry({ message: 'hostile', context: hostile }))
    transport.log(entry({ message: 'ok', context: circular() }))
    ws.readyState = 1
    ws.onopen?.()

    expect(sent.map((s) => JSON.parse(s).msg)).toEqual(['ok'])
    expect(JSON.parse(sent[0]).context.self).toBeDefined()
    expect(error).toHaveBeenCalledTimes(1)
  })

  test('DevToolsTransport keeps entries, in order, while the socket refuses them', () => {
    const sent: string[] = []
    let refuse = true
    class FakeWebSocket {
      readyState = 1
      send(data: string) {
        if (refuse) throw new Error('busy')
        sent.push(JSON.parse(data).msg)
      }
      close() {}
    }
    const transport = new DevToolsTransport({ WebSocketClass: FakeWebSocket as any })
    transport.log(entry({ message: '1' }))
    transport.log(entry({ message: '2' }))
    transport.flush()
    refuse = false
    transport.flush()
    expect(sent).toEqual(['1', '2'])
  })
})
