import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { run } from '../cli.js'

const SCHEMA = `
events:
  purchase:
    properties:
      orderId: { type: string, required: true }
      total: { type: number }
  page_view:
    properties:
      path: { type: string, required: true }
`

let dir: string
let input: string
let stderr: string[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'codegen-cli-'))
  input = join(dir, 'events.yml')
  stderr = []
  writeFileSync(input, SCHEMA)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation((line: string) => {
    stderr.push(line)
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const edit = (from: string, to: string) =>
  writeFileSync(input, readFileSync(input, 'utf-8').replace(from, to))

describe('usage errors', () => {
  test.each([
    ['generate without schema', ['generate'], /Missing schema file/],
    ['check without schema', ['check'], /Missing schema file/],
    ['export without schema', ['export', '--format', 'avro'], /Missing schema file/],
    ['--input without value', ['generate', '--input'], /--input/],
    ['--out without value', ['generate', 'a.yml', '--out'], /--out/],
    ['--out followed by a flag', ['generate', 'a.yml', '--out', '--strict-pii'], /--out/],
    ['unknown option', ['generate', 'a.yml', '--ouput', 'x'], /--ouput/],
    ['unknown command', ['toString'], /Unknown command: toString/],
    ['options without command', ['--strict'], /Missing command/],
    ['two schemas', ['generate', 'a.yml', '--input', 'b.yml'], /Expected one schema file/],
  ])('%s', (_, argv, message) => {
    expect(run(argv)).toBe(1)
    expect(stderr[0]).toMatch(message)
    expect(stderr[1]).toMatch(/--help/)
  })

  test('format and output options are validated', () => {
    expect(run(['export', input])).toBe(1)
    expect(run(['export', input, '--format=xml'])).toBe(1)
    expect(run(['generate', input, '--out', dir, '--output', dir])).toBe(1)
    expect(run(['generate', input, '--output', join(dir, 'a.d.ts')])).toBe(1)
    expect(stderr.filter((l) => l.includes('--help'))).toHaveLength(4)
  })

  test('schema errors are reported without a stack trace', () => {
    edit('type: number', 'type: numbr')
    expect(run(['generate', input])).toBe(1)
    expect(stderr).toEqual([expect.stringMatching(/event 'purchase' property 'total'.*numbr/)])
  })

  test('help exits 0', () => {
    expect(run([])).toBe(0)
    expect(run(['generate', '--help'])).toBe(0)
  })
})

describe('generate', () => {
  test('--output file writes one file', () => {
    const output = join(dir, 'src/tracker.ts')
    expect(run(['generate', '--input', input, '--output', output])).toBe(0)
    expect(readdirSync(join(dir, 'src'))).toEqual(['tracker.ts'])
    expect(readFileSync(output, 'utf-8')).toContain('interface EventRegistry')
  })

  test('positional schema with --out writes two files', () => {
    expect(run(['generate', input, `--out=${join(dir, 'src')}`])).toBe(0)
    expect(readdirSync(join(dir, 'src')).sort()).toEqual([
      'analytics-events.types.ts',
      'analytics-tracker.ts',
    ])
  })

  test('--strict-pii fails before writing', () => {
    edit('total: { type: number }', 'nickname: { type: string, pii: true }')
    const output = join(dir, 'tracker.ts')
    expect(run(['generate', input, '--output', output, '--strict-pii'])).toBe(1)
    expect(stderr[0]).toContain("property 'nickname'")
    expect(existsSync(output)).toBe(false)
  })
})

describe('event names', () => {
  test('a name in another format is reported, and fails with --strict-names', () => {
    edit('page_view:', 'Page-View:')
    const output = join(dir, 'tracker.ts')
    const warning = "[NAME WARN] event 'Page-View' is not in English snake_case, use 'page_view'"
    expect(run(['generate', input, '--output', output, '--strict-names'])).toBe(1)
    expect(existsSync(output)).toBe(false)
    expect(run(['generate', input, '--output', output])).toBe(0)
    expect(run(['check', input])).toBe(0)
    expect(run(['check', input, '--strict-names'])).toBe(1)
    expect(stderr).toEqual([warning, warning, warning, warning])
  })

  test('a name in another alphabet is not English', () => {
    edit('page_view:', 'оплата:')
    expect(run(['check', input, '--strict-names'])).toBe(1)
    expect(stderr[0]).toContain("use an English name such as 'user_logged'")
  })

  test('snake_case and the events of PostHog are fine', () => {
    edit('page_view:', '$pageview:')
    expect(run(['check', input, '--strict-names'])).toBe(0)
    expect(stderr).toEqual([])
  })
})

describe('check', () => {
  test('type change and optional -> required are breaking until --update', () => {
    expect(run(['check', input])).toBe(0)
    edit('total: { type: number }', 'total: { type: string, required: true }')
    expect(run(['check', input])).toBe(1)
    expect(stderr).toEqual([
      "[DRIFT] Property type changed: event 'purchase' property 'total' from number to string",
      "[DRIFT] Property became required: event 'purchase' property 'total'",
    ])
    expect(run(['check', input])).toBe(1)
    expect(run(['check', input, '--update'])).toBe(0)
    expect(run(['check', input])).toBe(0)
  })

  test('required -> optional fails only with --strict', () => {
    expect(run(['check', input])).toBe(0)
    edit('path: { type: string, required: true }', 'path: { type: string }')
    expect(run(['check', input, '--strict'])).toBe(1)
    expect(stderr).toEqual(["[DRIFT] Property became optional: event 'page_view' property 'path'"])
    expect(run(['check', input])).toBe(0)
    expect(run(['check', input, '--strict'])).toBe(0)
  })

  test.each([
    ['--output', 'src/tracker.ts', 'src/tracker.ts'],
    ['--out', 'src', 'src/analytics-tracker.ts'],
  ])('%s fails when generated code is out of date, without writing', (flag, target, file) => {
    const args = ['--input', input, flag, join(dir, target)]
    const generated = join(dir, file)
    expect(run(['check', ...args])).toBe(1)
    expect(existsSync(join(dir, 'src'))).toBe(false)

    expect(run(['generate', ...args])).toBe(0)
    expect(run(['check', ...args])).toBe(0)

    const before = readFileSync(generated, 'utf-8')
    writeFileSync(generated, before.replace(/\n/g, '\r\n'))
    expect(run(['check', ...args])).toBe(0)

    edit('  page_view:', '  signup: { properties: {} }\n  page_view:')
    writeFileSync(generated, before)
    expect(run(['check', ...args])).toBe(1)
    expect(stderr.at(-1)).toContain('out of date')
    expect(readFileSync(generated, 'utf-8')).toBe(before)

    unlinkSync(generated)
    expect(run(['check', ...args])).toBe(1)
    expect(run(['generate', ...args])).toBe(0)
    expect(run(['check', ...args])).toBe(0)
  })
})

describe('export', () => {
  test.each([
    [
      ['--format', 'json-schema'],
      ['page_view.schema.json', 'purchase.schema.json'],
    ],
    [['--format=avro'], ['page_view.avsc', 'purchase.avsc']],
  ])('%s', (format, files) => {
    const out = join(dir, 'schemas')
    expect(run(['export', ...format, '--input', input, '--out', out])).toBe(0)
    expect(readdirSync(out).sort()).toEqual(files)
  })
})
