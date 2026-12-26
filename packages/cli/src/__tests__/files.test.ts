import { Readable } from 'node:stream'
import { afterEach, expect, test, vi } from 'vitest'
import { readLines } from '../files.js'

afterEach(() => {
  vi.restoreAllMocks()
})

test('an input that breaks fails after the lines before it', async () => {
  const input = new Readable({ read() {} })
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(input as unknown as typeof process.stdin)
  const lines = readLines('-')
  input.push('a\nb\n')
  expect((await lines.next()).value).toBe('a')
  expect((await lines.next()).value).toBe('b')
  input.destroy(new Error('gone'))
  await expect(lines.next()).rejects.toThrow('gone')
})
