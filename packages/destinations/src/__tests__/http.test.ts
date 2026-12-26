import { createError, EmitIoStrategy, type Transport } from 'emit-io-core'
import { describe, expect, test, vi } from 'vitest'
import {
  AxiomTransport,
  BetterStackTransport,
  ClickHouseTransport,
  DatadogTransport,
  LokiTransport,
} from '../index.js'

type Request = { url: string; headers: Record<string, string>; body: string }

/** Logs two entries, of which the second has an error and a value JSON does not support. */
async function send(create: (fetch: typeof globalThis.fetch) => Transport): Promise<Request> {
  const requests: Request[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as any, body: init.body as string })
    return new Response()
  })
  const emit = new EmitIoStrategy({ transports: [create(fetch as any)] })
  emit.info('hello', { requestId: 'r1', nested: { status: 200 } })
  emit.error('failed', {
    size: 10n,
    err: createError({ message: 'boom', code: 'E1', cause: new Error('disk') }),
  })
  await emit.close()
  expect(requests).toHaveLength(1)
  return requests[0]
}

const time = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
const error = expect.objectContaining({ message: 'boom', code: 'E1', stack: expect.any(String) })

test('Axiom', async () => {
  const { url, headers, body } = await send(
    (fetch) => new AxiomTransport({ dataset: 'my logs', token: 't', fetch }),
  )
  expect(url).toBe('https://api.axiom.co/v1/datasets/my%20logs/ingest')
  expect(headers.authorization).toBe('Bearer t')
  expect(JSON.parse(body)).toEqual([
    {
      _time: time,
      level: 'info',
      message: 'hello',
      context: { requestId: 'r1', nested: { status: 200 } },
    },
    { _time: time, level: 'error', message: 'failed', context: { size: '10' }, error },
  ])
})

test('Better Stack', async () => {
  const { url, headers, body } = await send(
    (fetch) => new BetterStackTransport({ sourceToken: 't', url: 'https://s1.example', fetch }),
  )
  expect(url).toBe('https://s1.example')
  expect(headers.authorization).toBe('Bearer t')
  expect(JSON.parse(body)[1]).toEqual({
    dt: time,
    level: 'error',
    message: 'failed',
    context: { size: '10' },
    error,
  })
})

test('Datadog', async () => {
  const { url, headers, body } = await send(
    (fetch) =>
      new DatadogTransport({
        apiKey: 'k',
        site: 'datadoghq.eu',
        service: 'api',
        tags: { env: 'prod', version: '1' },
        fetch,
      }),
  )
  expect(url).toBe('https://http-intake.logs.datadoghq.eu/api/v2/logs')
  expect(headers['dd-api-key']).toBe('k')
  const [first, second] = JSON.parse(body)
  expect(first).toEqual({
    ddsource: 'nodejs',
    service: 'api',
    ddtags: 'env:prod,version:1',
    message: 'hello',
    status: 'info',
    timestamp: time,
    context: { requestId: 'r1', nested: { status: 200 } },
  })
  expect(second.error).toEqual({
    kind: 'EmitError',
    message: 'boom',
    stack: expect.any(String),
    details: error,
  })
})

test('Loki', async () => {
  const { url, headers, body } = await send(
    (fetch) =>
      new LokiTransport({
        url: 'http://loki:3100/',
        labels: { service: 'api' },
        username: 'é',
        password: 'p',
        tenantId: 'team',
        fetch,
      }),
  )
  expect(url).toBe('http://loki:3100/loki/api/v1/push')
  expect(headers).toMatchObject({
    authorization: `Basic ${Buffer.from('é:p').toString('base64')}`,
    'x-scope-orgid': 'team',
  })
  const { streams } = JSON.parse(body)
  expect(streams.map((s: any) => s.stream)).toEqual([
    { service: 'api', level: 'info' },
    { service: 'api', level: 'error' },
  ])
  const [[timestamp, line]] = streams[1].values
  expect(timestamp).toMatch(/^\d{13}000000$/)
  expect(JSON.parse(line)).toEqual({ message: 'failed', context: { size: '10' }, error })
})

describe('ClickHouse', () => {
  test('default columns', async () => {
    const { url, headers, body } = await send(
      (fetch) => new ClickHouseTransport({ url: 'http://ch:8123', password: 'p', fetch }),
    )
    expect(new URL(url).searchParams.get('query')).toBe('INSERT INTO logs FORMAT JSONEachRow')
    expect(headers).toMatchObject({ 'x-clickhouse-user': 'default', 'x-clickhouse-key': 'p' })
    const rows = body.split('\n').map((line) => JSON.parse(line))
    expect(rows[0]).toEqual({
      timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/),
      level: 'info',
      message: 'hello',
      context: '{"requestId":"r1","nested":{"status":200}}',
      error: '',
    })
    expect(JSON.parse(rows[1].error)).toEqual(error)
  })

  test('columns of another table', async () => {
    const { body } = await send(
      (fetch) =>
        new ClickHouseTransport({ url: 'http://ch', toRow: ({ message }) => ({ message }), fetch }),
    )
    expect(body).toBe('{"message":"hello"}\n{"message":"failed"}')
  })
})

test('an entry that cannot be serialized does not cost the batch', async () => {
  let body = ''
  const fetch = async (_url: unknown, init?: RequestInit) => {
    body = init?.body as string
    return new Response()
  }
  const transport = new AxiomTransport({ dataset: 'd', token: 't', fetch })
  const bad = {
    toJSON() {
      throw new Error('no')
    },
  }
  const entry = { level: 1, timestamp: new Date() }
  transport.log({ ...entry, message: 'bad', context: { bad } })
  transport.log({ ...entry, message: 'good' })
  await transport.close()
  expect(JSON.parse(body)).toMatchObject([
    { message: 'bad', context: { unserializable: true } },
    { message: 'good' },
  ])
})

test('a row that toRow cannot build is reported, and the others are sent', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bodies: string[] = []
  const onError = vi.fn()
  const transport = new ClickHouseTransport({
    url: 'http://ch',
    toRow: ({ context }) => ({ user: (context as any).user.id }),
    fetch: async (_url, init) => {
      bodies.push(init?.body as string)
      return new Response()
    },
    onError,
  })
  const entry = { level: 1, timestamp: new Date() }
  transport.log({ ...entry, message: 'good', context: { user: { id: 1 } } })
  transport.log({ ...entry, message: 'bad', context: {} })
  await transport.flush()
  expect(bodies).toEqual(['{"user":1}'])
  expect(onError).toHaveBeenCalledOnce()
  expect(onError).toHaveBeenCalledWith(expect.any(TypeError), [
    expect.objectContaining({ message: 'bad' }),
  ])

  // With nothing left there is no request
  onError.mockClear()
  transport.log({ ...entry, message: 'bad' })
  await transport.close()
  expect(bodies).toHaveLength(1)
  expect(onError).toHaveBeenCalledOnce()
  error.mockRestore()
})
