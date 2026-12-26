import { describe, expect, test, vi } from 'vitest'
import { EmitIoStrategy } from '../index.js'
import { redact } from '../plugins/redact.js'
import { createMockTransport, createTestEmitter } from '../test-utils.js'
import type { LogEntry } from '../types.js'
import { LogLevel } from '../types.js'

function makeEntry(context?: Record<string, unknown>): LogEntry {
  return {
    level: LogLevel.INFO,
    message: 'test',
    timestamp: new Date(),
    context,
  }
}

describe('redact', () => {
  test('path simples: redacta campo de nível raiz', () => {
    const plugin = redact({ paths: ['password'] })
    const entry = makeEntry({ password: 'secret123', name: 'alice' })
    const result = plugin(entry)!
    expect(result.context?.password).toBe('[REDACTED]')
    expect(result.context?.name).toBe('alice')
  })

  test('path aninhado: redacta campo profundo, preserva vizinhos', () => {
    const plugin = redact({ paths: ['user.token'] })
    const entry = makeEntry({ user: { token: 'tok', name: 'bob' } })
    const result = plugin(entry)!
    expect((result.context?.user as any).token).toBe('[REDACTED]')
    expect((result.context?.user as any).name).toBe('bob')
  })

  test('wildcard *.secret atinge todas as chaves de nível 1', () => {
    const plugin = redact({ paths: ['*.secret'] })
    const entry = makeEntry({ a: { secret: 'x' }, b: { secret: 'y' }, c: { other: 'z' } })
    const result = plugin(entry)!
    expect((result.context?.a as any).secret).toBe('[REDACTED]')
    expect((result.context?.b as any).secret).toBe('[REDACTED]')
    expect((result.context?.c as any).other).toBe('z')
  })

  test('path inexistente: no-op silencioso', () => {
    const plugin = redact({ paths: ['nonexistent', 'deep.missing.path'] })
    const entry = makeEntry({ foo: 'bar' })
    const result = plugin(entry)!
    expect(result.context).toEqual({ foo: 'bar' })
  })

  test('censor customizado é respeitado', () => {
    const plugin = redact({ paths: ['token'], censor: '***' })
    const entry = makeEntry({ token: 'abc' })
    const result = plugin(entry)!
    expect(result.context?.token).toBe('***')
  })

  test('remove: true deleta o campo em vez de substituir', () => {
    const plugin = redact({ paths: ['password'], remove: true })
    const entry = makeEntry({ password: 'pw', name: 'carol' })
    const result = plugin(entry)!
    expect('password' in result.context!).toBe(false)
    expect(result.context?.name).toBe('carol')
  })

  test('remove: false (default) substitui pelo censor', () => {
    const plugin = redact({ paths: ['password'] })
    const entry = makeEntry({ password: 'pw' })
    const result = plugin(entry)!
    expect('password' in result.context!).toBe(true)
    expect(result.context?.password).toBe('[REDACTED]')
  })

  test('não muta o context original', () => {
    const plugin = redact({ paths: ['password'] })
    const originalContext = { password: 'original', name: 'dave' }
    const entry = makeEntry(originalContext)
    plugin(entry)
    expect(originalContext.password).toBe('original')
  })

  test('context ausente: retorna entry inalterado', () => {
    const plugin = redact({ paths: ['password'] })
    const entry = makeEntry(undefined)
    const result = plugin(entry)!
    expect(result).toBe(entry)
    expect(result.context).toBeUndefined()
  })

  test('múltiplos paths em uma única call', () => {
    const plugin = redact({
      paths: ['password', 'user.token', '*.secret', 'headers.authorization'],
    })
    const entry = makeEntry({
      password: 'p',
      user: { token: 't', name: 'n' },
      foo: { secret: 's' },
      headers: { authorization: 'Bearer xyz', accept: 'application/json' },
    })
    const result = plugin(entry)!
    expect(result.context?.password).toBe('[REDACTED]')
    expect((result.context?.user as any).token).toBe('[REDACTED]')
    expect((result.context?.user as any).name).toBe('n')
    expect((result.context?.foo as any).secret).toBe('[REDACTED]')
    expect((result.context?.headers as any).authorization).toBe('[REDACTED]')
    expect((result.context?.headers as any).accept).toBe('application/json')
  })

  test('wildcard com remove: true deleta os campos afetados', () => {
    const plugin = redact({ paths: ['*.secret'], remove: true })
    const entry = makeEntry({ a: { secret: 'x', keep: 1 }, b: { secret: 'y' } })
    const result = plugin(entry)!
    expect('secret' in (result.context?.a as any)).toBe(false)
    expect((result.context?.a as any).keep).toBe(1)
    expect('secret' in (result.context?.b as any)).toBe(false)
  })
})

describe('redact: entry.error', () => {
  const plugin = (...paths: string[]) => redact({ paths })
  const withError = (error: Error, context?: Record<string, unknown>) =>
    ({ ...makeEntry(context), error }) satisfies LogEntry

  test('err.* and error.* paths reach the error without changing the original', () => {
    const error = Object.assign(new TypeError('ax'), {
      config: { headers: { Authorization: 'Bearer S' } },
    })
    for (const root of ['err', 'error', '*']) {
      const result = plugin(`${root}.config.headers.Authorization`)(withError(error))?.error as any
      expect(result.config.headers.Authorization).toBe('[REDACTED]')
      expect(result).toBeInstanceOf(TypeError)
      expect(result.stack).toBe(error.stack)
    }
    expect(error.config.headers.Authorization).toBe('Bearer S')
  })

  test('paths apply to an object cause, also at the end of a chain', () => {
    const cause = { password: 'hunter2', code: 1 }
    const inner = new Error('inner', { cause })
    const outer = new Error('outer', { cause: inner })
    const result = plugin('password')(withError(outer))?.error as any
    expect(result.message).toBe('outer')
    expect(result.cause).toBeInstanceOf(Error)
    expect(result.cause.cause).toEqual({ password: '[REDACTED]', code: 1 })
    expect(inner.cause).toBe(cause)
    expect(cause.password).toBe('hunter2')
  })

  test('err.cause.* works too', () => {
    const error = new Error('x', { cause: { token: 't' } })
    expect((plugin('err.cause.token')(withError(error))?.error as any).cause.token).toBe(
      '[REDACTED]',
    )
  })

  test('the same error is kept when no path matches or its causes are circular', () => {
    const plain = new Error('x', { cause: { a: 1 } })
    expect(plugin('password')(withError(plain))?.error).toBe(plain)
    const circular = new Error('y')
    circular.cause = circular
    expect(plugin('password')(withError(circular))?.error).toBe(circular)
  })

  test('a path that is the error itself hides its message and stack', () => {
    for (const remove of [false, true]) {
      const result = redact({ paths: ['err'], remove })(withError(new Error('secret')))
      expect(result?.error?.message).toBe('[REDACTED]')
      expect(result?.error?.stack).toBeUndefined()
    }
  })

  test('works from the public API, for logs and for providers', () => {
    const transport = createMockTransport()
    const error = vi.fn()
    const emit = new EmitIoStrategy({
      plugins: [plugin('password')],
      transports: [transport],
      providers: [{ name: 'p', enabled: true, error }],
    })
    const err = new Error('x', { cause: { password: 'hunter2' } })
    emit.error('failed', { err })
    emit.captureError('f', 'n', false, err)
    for (const received of [...transport.entries.map((e) => e.error), error.mock.calls[0][3]]) {
      expect((received as Error).cause).toEqual({ password: '[REDACTED]' })
    }
  })
})

describe('redact: toJSON', () => {
  class Doc {
    _doc = { password: 'hunter2', n: 1 }
    toJSON() {
      return this._doc
    }
  }

  test('redacts what will be serialized instead of exposing internal fields', () => {
    const doc = new Doc()
    const result = redact({ paths: ['user.password'] })(makeEntry({ user: doc }))
    expect(result?.context?.user).toEqual({ password: '[REDACTED]', n: 1 })
    expect(doc._doc.password).toBe('hunter2')
  })

  test('an own toJSON cannot bring the value back', () => {
    const user = {
      password: 'hunter2',
      toJSON() {
        return this
      },
    }
    const result = redact({ paths: ['user.password'] })(makeEntry({ user }))
    expect(JSON.stringify(result?.context)).toBe('{"user":{"password":"[REDACTED]"}}')
  })

  test('a throwing toJSON is censored', () => {
    const user = {
      toJSON() {
        throw new Error('x')
      },
    }
    const result = redact({ paths: ['user.password'] })(makeEntry({ user }))
    expect(result?.context?.user).toBe('[REDACTED]')
  })

  test('dates are untouched', () => {
    const at = new Date()
    expect(redact({ paths: ['*.password'] })(makeEntry({ at }))?.context?.at).toBe(at)
  })
})

describe('redact: several paths at once', () => {
  test('a toJSON that hides the field is what providers and transports get', () => {
    const { emit, provider, transport } = createTestEmitter()
    emit.addPlugin(redact({ paths: ['password'] }))
    const login = { password: 'secret', toJSON: () => ({ id: 1 }) }
    emit.event('login', login)
    emit.info('login', login)
    expect({ ...(provider.events[0].properties as object) }).toEqual({ id: 1 })
    expect({ ...transport.entries[0].context }).toEqual({ id: 1 })
    expect(login.password).toBe('secret')
  })

  test('array items are removed by their original index', () => {
    const run = (paths: string[], context: Record<string, unknown>) =>
      redact({ paths, remove: true })(makeEntry(context))?.context
    const ids = ['private-A', 'private-B', 'public']
    expect(run(['ids.0', 'ids.1'], { ids })).toEqual({ ids: ['public'] })
    expect(run(['ids.1', 'ids.0'], { ids })).toEqual({ ids: ['public'] })
    expect(run(['ids.0', 'ids.1.secret'], { ids: [{ a: 1 }, { secret: 's', b: 2 }] })).toEqual({
      ids: [{ b: 2 }],
    })
    expect(run(['*.0', 'ids.1'], { ids })).toEqual({ ids: ['public'] })
    expect(ids).toHaveLength(3)
  })

  test('a path that ends where another goes on wins', () => {
    const result = redact({ paths: ['user', 'user.password'] })(
      makeEntry({ user: { password: 'x' } }),
    )
    expect(result?.context).toEqual({ user: '[REDACTED]' })
  })
})

test('paths through the error and paths of its cause mean the original positions', () => {
  const run = (paths: string[], err: Error) =>
    redact({ paths, remove: true })({ ...makeEntry(), error: err })?.error
  const cause = { ids: ['private-A', 'private-B', 'public'] }
  const paths = ['err.cause.ids.0', 'ids.1']
  expect(run(paths, new Error('x', { cause }))?.cause).toEqual({ ids: ['public'] })
  const nested = new Error('x', { cause: new Error('y', { cause }) })
  const result = run(['error.cause.cause.ids.1', 'ids.0'], nested)?.cause as Error
  expect(result.message).toBe('y')
  expect(result.cause).toEqual({ ids: ['public'] })
  expect(cause.ids).toHaveLength(3)
})

test('toJSON gets its key', () => {
  const user = {
    toJSON: (key: string) =>
      key === 'user' || key === '0' ? { id: 1, a: 1 } : { notes: 'secret' },
  }
  const result = redact({ paths: ['user.a', 'list.0.a'], remove: true })(
    makeEntry({ user, list: [user] }),
  )
  expect(result?.context).toEqual({ user: { id: 1 }, list: [{ id: 1 }] })
})
