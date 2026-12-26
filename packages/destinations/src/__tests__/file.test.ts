import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EmitIoStrategy } from 'emit-io-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FileTransport } from '../file.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'emit-io-file-'))
})
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await rm(dir, { recursive: true })
})

const messages = async (file: string) =>
  (await readFile(join(dir, file), 'utf8'))
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line).msg)

test('one file per day, in order, keeping the newest', async () => {
  vi.useFakeTimers({ now: new Date('2026-01-03T23:59:59Z'), toFake: ['Date'] })
  await writeFile(join(dir, '2026-01-01.ndjson'), '')
  await writeFile(join(dir, '2026-01-02.ndjson'), '')
  await writeFile(join(dir, 'notes.txt'), '')
  const transport = new FileTransport({ dir, maxFiles: 2 })
  const emit = new EmitIoStrategy({ transports: [transport] })

  for (let i = 0; i < 50; i++) emit.info(`${i}`)
  vi.setSystemTime(new Date('2026-01-04T00:00:01Z'))
  emit.info('next day')
  await emit.flush()
  emit.info('after flush')
  await emit.close()

  expect((await readdir(dir)).sort()).toEqual([
    '2026-01-03.ndjson',
    '2026-01-04.ndjson',
    'notes.txt',
  ])
  expect(await messages('2026-01-03.ndjson')).toEqual(Array.from({ length: 50 }, (_, i) => `${i}`))
  expect(await messages('2026-01-04.ndjson')).toEqual(['next day', 'after flush'])
})

test('creates the directory', async () => {
  const transport = new FileTransport({ dir: join(dir, 'a/b') })
  new EmitIoStrategy({ transports: [transport] }).info('x')
  await transport.close()
  expect(await readdir(join(dir, 'a/b'))).toHaveLength(1)
})

test('a failed write is reported and does not stop the next ones', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  await writeFile(join(dir, 'logs'), 'a file where the directory should be')
  const transport = new FileTransport({ dir: join(dir, 'logs') })
  const emit = new EmitIoStrategy({ transports: [transport] })
  emit.info('lost')
  await emit.flush()
  expect(error).toHaveBeenCalledOnce()

  await rm(join(dir, 'logs'))
  emit.info('kept')
  await emit.close()
  const [file] = await readdir(join(dir, 'logs'))
  expect(await messages(`logs/${file}`)).toEqual(['kept'])
})
