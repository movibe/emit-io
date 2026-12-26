import { describe, expect, test } from 'vitest'
import { EmitIoStrategy, type LogEntry, mask } from '../index.js'
import { createMockTransport, createTestEmitter } from '../test-utils.js'

const maskEntry = (entry: Partial<LogEntry>, options?: Parameters<typeof mask>[0]) =>
  mask(options)({ level: 1, message: '', timestamp: new Date(0), ...entry }) as LogEntry
const maskText = (message: string) => maskEntry({ message }).message

describe('mask', () => {
  test('is on by default, for messages, context, bindings and errors', () => {
    const { emit, transport } = createTestEmitter()
    const err = Object.assign(new Error('failed for ana@example.com', { cause: { token: 't' } }), {
      apiKey: 'k',
    })
    emit.child({ authorization: 'x' }).error('login?token=abc', { password: 'hunter2', err })
    const [{ message, context, error }] = transport.entries
    expect(message).toBe('login?token=[REDACTED]')
    expect(context).toEqual({ authorization: '[REDACTED]', password: '[REDACTED]' })
    expect(error).toBeInstanceOf(Error)
    expect(error).toMatchObject({
      message: 'failed for a***@***.com',
      cause: { token: '[REDACTED]' },
      apiKey: '[REDACTED]',
    })
    expect(error?.stack).not.toContain('ana@example.com')
    expect(err.message).toBe('failed for ana@example.com')
  })

  test('sees what plugins add, and mask: false turns it off', () => {
    const plugin = (entry: LogEntry) => ({ ...entry, context: { token: 'abc' } })
    const log = (config: object) => {
      const transport = createMockTransport()
      new EmitIoStrategy({ transports: [transport], plugins: [plugin], ...config }).info('x')
      return transport.entries[0].context
    }
    expect(log({})).toEqual({ token: '[REDACTED]' })
    expect(log({ mask: false })).toEqual({ token: 'abc' })
  })

  test('analytics payloads are left as they are', () => {
    const { emit, provider } = createTestEmitter()
    emit.event('signup', { email: 'ana@example.com' })
    expect(provider.events[0].properties).toEqual({ email: 'ana@example.com' })
  })

  test.each([
    'password',
    'newPassword',
    'user_password',
    'clientSecret',
    'accessToken',
    'API_TOKEN',
    'apiKey',
    'x-api-key',
    'Authorization',
    'set-cookie',
    'cookies',
    'privateKey',
    'cvv',
  ])('masks the value of the key %s', (key) => {
    expect(maskEntry({ context: { a: [{ [key]: 'v' }] } }).context).toEqual({
      a: [{ [key]: '[REDACTED]' }],
    })
  })

  test('keeps harmless values as they are, and the same object', () => {
    const context = {
      totalTokens: 12,
      'gen_ai.usage.output_tokens': 3,
      tokenType: 'jwt',
      hasPassword: true,
      password: null,
      token: '',
      at: new Date(0),
      orderId: '4111111111111112',
      epoch: 1766740000000,
      requestId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      phone: '+55 11 91234-5678',
      url: 'https://example.com:8080/a?b=1#c',
      note: 'a = b @ 10',
      text: 'basic authentication, bearer of news, tokenizer=fast',
      prose: 'Bearer of good news. Bearer authentication, bearer internationalization',
      names: 'sk-learn-pipeline-of-models npm_config_registry_url ASIA-PACIFIC-REGION-SOUTH',
      // Snowflakes of Discord and X, and nanoseconds. The first two pass the checksum.
      snowflakes: '412345678901234561 41234567890123458 1766740000000000000 1212092628029698048',
    }
    expect(maskEntry({ context }).context).toBe(context)
  })

  test.each([
    ['ana.souza+x@mail.example.com.br', 'a***@***.br'],
    ['card 4111 1111 1111 1111.', 'card ****1111.'],
    ['amex 378282246310005', 'amex ****0005'],
    ['Authorization: Bearer abc123def456', 'Authorization: Bearer ***'],
    [`Authorization: Bearer ${'abcdefghijklmnopqrstuvwxyz'}`, 'Authorization: Bearer ***'],
    ['{"authorization":"Bearer abcdefghij"}', '{"authorization":"Bearer ***"}'],
    ['sent bearer QWERTYuiopASDFGHjklzxcvb', 'sent bearer ***'],
    [`key sk_live_${'abcdefghijklmnop'}`, 'key sk_live_***'],
    [`key ghp_${'abcdefghijklmnopqrst'}`, 'key ghp_***'],
    [`key sk-${'abcdefghijklmnopqrstuvwxyz'}`, 'key sk-***'],
    [`key AKIA${'ABCDEFGHIJKLMNOP'}`, 'key AKIA***'],
    ['visa 4000000000000000006', 'visa ****0006'],
    ['visa 4000 0000 0000 0000 006.', 'visa ****0006.'],
    ['unionpay 6205500000000000004', 'unionpay ****0004'],
    ['card 4111 1111 1111 1111 123', 'card ****1111 123'],
    ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig-x_1', 'jwt eyJ***'],
    ['postgres://app:hunter2@db:5432/app', 'postgres://app:***@db:5432/app'],
    ['redis://:hunter2@cache', 'redis://:***@cache'],
    ['/cb?code=1&access_token=xyz&a=2', '/cb?code=1&access_token=[REDACTED]&a=2'],
    ['login failed password=hunter2', 'login failed password=[REDACTED]'],
    [`key sk-ant-${'a1'.repeat(12)}`, 'key sk-ant-***'],
    [`ghp_${'a1'.repeat(18)}`, 'ghp_***'],
    [
      '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----',
      '-----BEGIN RSA PRIVATE KEY-----[REDACTED]',
    ],
  ])('masks %s', (text, expected) => {
    expect(maskText(text)).toBe(expected)
  })

  test('masks the keys of common providers', () => {
    const prefixes =
      'sk-ant- sk-proj- sk- sk_live_ rk_live_ ghp_ gho_ ghu_ ghs_ ghr_ github_pat_ npm_ xoxb- xoxp- xoxa- xapp- AKIA ASIA AIza'
    for (const prefix of prefixes.split(' ')) {
      expect(maskText(`${prefix}abcd1efgh2ijkl3mnop`)).toBe(`${prefix}***`)
    }
  })

  test('options', () => {
    const context = { CPF: '123', email: 'a@b.com' }
    expect(maskEntry({ context }, { email: false, keys: ['cpf'] }).context).toEqual({
      CPF: '[REDACTED]',
      email: 'a@b.com',
    })
  })

  test('numbers, cycles and toJSON', () => {
    const cycle: Record<string, unknown> = { token: 'x' }
    cycle.self = cycle
    const user = { password: 'x', toJSON: () => ({ id: 1, email: 'a@b.com' }) }
    const plain = { toJSON: () => ({ id: 1 }) }
    const masked = maskEntry({ context: { card: 4111111111111111, cycle, user, plain } }).context
    expect(masked).toEqual({
      card: '****1111',
      cycle: { token: '[REDACTED]', self: '[Circular]' },
      user: { id: 1, email: 'a***@***.com' },
      plain: { id: 1 },
    })
    expect(cycle.token).toBe('x')
  })

  test('no input is slow to scan', () => {
    const size = 200_000
    const inputs = [
      'a',
      'a.',
      '1',
      '4 ',
      'token',
      '://a:',
      'eyJ',
      'eyJaaaaa.',
      '-----BEGIN ',
      'sk-',
      '@',
      'a@',
      'bearer ',
      'a@a.',
      '=',
    ]
    for (const unit of inputs) {
      const text = unit.repeat(size / unit.length)
      // The time of the processor: the clock also counts what a busy machine does in between
      const before = process.cpuUsage()
      maskText(`${text}@=`)
      const { user } = process.cpuUsage(before)
      expect(user / 1000, JSON.stringify(unit)).toBeLessThan(1000)
    }
  })
})

test('a toJSON that hides fields is what transports get', () => {
  const user = { password: 'x', nick: 'secret nick', toJSON: () => ({ id: 1 }) }
  const context = maskEntry({ context: { user, at: new Date(0) } }).context
  expect(context?.user).toEqual({ id: 1 })
  expect(context?.at).toBeInstanceOf(Date)
})

test('toJSON gets its key', () => {
  const user = {
    toJSON: (key: string) =>
      key === 'user' || key === '0' ? { id: 1 } : { notes: 'confidential' },
  }
  const { context } = maskEntry({ context: { user, list: [user] } })
  expect(context).toEqual({ user: { id: 1 }, list: [{ id: 1 }] })
})

test('tokens of letters and separators, without a digit', () => {
  const token = 'AbCdEfGhIjKlMnOp_QrStUvWxYz'
  expect(maskText(`upstream rejected Bearer ${token}`)).toBe('upstream rejected Bearer ***')
  expect(maskText(`upstream rejected bearer ${token}`)).toBe('upstream rejected bearer ***')
  expect(maskText(`key sk-proj-${token}`)).toBe('key sk-proj-***')
  expect(maskText(`key npm_${token}`)).toBe('key npm_***')
  const prose = [
    'Bearer authentication-with-JavaScript-and-TypeScript failed',
    'The bearer internationalization_of_everything',
    'sk-learn-pipeline-of-JavaScript-models',
  ]
  for (const text of prose) expect(maskText(text)).toBe(text)
})

test('card numbers in any grouping, and as BigInt', () => {
  expect(maskText('card 400 000 000 000 000 000 6')).toBe('card ****0006')
  expect(maskText('card 411 111 111 111 111 1')).toBe('card ****1111')
  const { context } = maskEntry({
    context: {
      long: BigInt('4000000000000000006'),
      card: BigInt('4111111111111111'),
      snowflake: BigInt('412345678901234561'),
      small: BigInt(5),
    },
  })
  expect(context).toEqual({
    long: '****0006',
    card: '****1111',
    snowflake: BigInt('412345678901234561'),
    small: BigInt(5),
  })
})

test('objects that share others are masked once', () => {
  let shared: Record<string, unknown> = { password: 'x' }
  for (let i = 0; i < 23; i++) shared = { left: shared, right: shared }
  const startedAt = performance.now()
  const masked = maskEntry({ context: { shared } }).context?.shared as typeof shared
  // Not toBe(): when it fails it compares every path
  expect(masked.left === masked.right).toBe(true)
  expect(performance.now() - startedAt).toBeLessThan(500)
})
