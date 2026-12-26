import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { generate, generateSingleFile } from '../generator.js'
import { parseSchema } from '../parser.js'
import type { ParsedEvent } from '../types.js'

const PACKAGE = resolve(__dirname, '../..')
const REPO = resolve(PACKAGE, '../..')

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'codegen-generator-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** Strict type errors in the given files, compiled against the sources of emit-io-core. */
function typeErrors(files: Record<string, string>): string[] {
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)
  const program = ts.createProgram(
    Object.keys(files).map((name) => join(dir, name)),
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      typeRoots: [join(REPO, 'node_modules/@types')],
      types: ['node'],
      paths: { 'emit-io-core': [join(REPO, 'packages/core/src/index.ts')] },
    },
  )
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => !d.file || d.file.fileName.startsWith(dir))
    .map((d) => `${d.file?.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`)
}

const EVENTS: ParsedEvent[] = [
  {
    name: 'purchase',
    description: 'Pays */ now',
    fields: [
      { name: 'orderId', type: 'string', optional: false, description: 'The */ id\nof the order' },
      { name: 'quantity', type: 'integer', optional: false },
      { name: 'method', type: `'card' | 'it\\'s'`, optional: true },
      { name: 'tags', type: 'array', optional: true },
      { name: 'counts', type: 'integer[]', optional: true },
      { name: 'meta', type: 'object', optional: true },
      { name: 'score', type: 'integer | null', optional: true },
      { name: '2fa', type: 'boolean', optional: true },
    ],
  },
  { name: 'page_view', fields: [{ name: 'path', type: 'string', optional: false }] },
  { name: 'page-view', fields: [{ name: 'url', type: 'string', optional: false }] },
  { name: 'page.view', fields: [] },
  { name: `it's "*/" \\ odd\n`, fields: [] },
  { name: '404', fields: [] },
  { name: 'delete', fields: [] },
  { name: '---', fields: [] },
]

const consumer = (from: string) => `
import { EmitIoStrategy } from 'emit-io-core'
import { createTracker } from '${from}'

const emit = new EmitIoStrategy()
emit.event('purchase', { orderId: 'x', quantity: 1 })
// @ts-expect-error the registry knows that orderId is a string
emit.event('purchase', { orderId: 1, quantity: 1 })
// @ts-expect-error the registry does not know this event
emit.event('purchas', {})

const tracker = createTracker(emit)
tracker.purchase({ orderId: 'x', quantity: 1, method: "it's", tags: ['a'], counts: [1] })
tracker.pageView({ path: '/' })
tracker.pageView_2({ url: '/' })
tracker.pageView_3()
tracker._404()
tracker.delete()
// @ts-expect-error quantity is missing
tracker.purchase({ orderId: 'x' })
// @ts-expect-error not one of the enum values
tracker.purchase({ orderId: 'x', quantity: 1, method: 'cash' })

// Custom log tags and user types do not get in the way.
declare const custom: EmitIoStrategy<'a' | 'b', 'net', { id: string; plan: string }>
createTracker(custom)
`

describe('generated TypeScript', () => {
  test('a single file compiles and augments EventRegistry', () => {
    const tracker = generateSingleFile(EVENTS, join(dir, 'events.yml'), join(dir, 'tracker.ts'))
    expect(tracker.match(/declare module/g)).toHaveLength(1)
    expect(typeErrors({ 'tracker.ts': tracker, 'app.ts': consumer('./tracker') })).toEqual([])
  }, 60_000)

  test('two files compile and augment EventRegistry once', () => {
    const { types, tracker } = generate(EVENTS, join(dir, 'events.yml'), dir, 'events.types.ts')
    expect(`${types}${tracker}`.match(/declare module/g)).toHaveLength(1)
    expect(
      typeErrors({
        'events.types.ts': types,
        'tracker.ts': tracker,
        'app.ts': consumer('./tracker'),
      }),
    ).toEqual([])
  }, 60_000)

  test('the output compiles when nothing else imports emit-io-core', () => {
    const single = generateSingleFile(EVENTS, join(dir, 'events.yml'), join(dir, 'single.ts'))
    expect(typeErrors({ 'single.ts': single })).toEqual([])
    const { types, tracker } = generate(EVENTS, join(dir, 'events.yml'), dir, 'events.types.ts')
    expect(typeErrors({ 'events.types.ts': types, 'tracker.ts': tracker })).toEqual([])
  }, 60_000)

  test('tracker methods send the original event name', async () => {
    const source = generateSingleFile(EVENTS, join(dir, 'events.yml'), join(dir, 'tracker.ts'))
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    })
    writeFileSync(join(dir, 'tracker.mjs'), outputText)
    const { createTracker } = await import(/* @vite-ignore */ join(dir, 'tracker.mjs'))
    const event = vi.fn()
    const tracker = createTracker({ event })
    for (const method of Object.values<(params: object) => void>(tracker)) method({ a: 1 })
    expect(event.mock.calls.map(([name]) => name)).toEqual(EVENTS.map((e) => e.name))
    expect(event.mock.calls[0]).toEqual(['purchase', { a: 1 }])
  })

  test('snake_case method names do not depend on other events', () => {
    const names = (events: string[]) =>
      generateSingleFile(
        events.map((name) => ({ name, fields: [] })),
        'events.yml',
        'tracker.ts',
      ).match(/\w+(?=\(params\?)/g)
    expect(names(['page_view'])).toEqual(['pageView'])
    expect(names(['page-view', 'page_view'])).toEqual(['pageView_2', 'pageView'])
  })

  test('the source is relative to the output', () => {
    mkdirSync(join(dir, 'src'))
    const schema = join(dir, 'events.yml')
    const single = generateSingleFile([], schema, join(dir, 'src/tracker.ts'))
    const { types, tracker } = generate([], schema, join(dir, 'src'), 'events.types.ts')
    for (const content of [single, types, tracker]) {
      expect(content).toContain('// Source: ../events.yml\n')
      expect(content).not.toContain(dir)
    }
  })

  test('the sample output committed in this package is up to date', () => {
    const read = (name: string) => readFileSync(join(PACKAGE, name), 'utf-8').replace(/\r\n/g, '\n')
    const schema = join(PACKAGE, 'test-schema.yaml')
    const output = generate(parseSchema(schema), schema, PACKAGE, 'analytics-events.types.ts')
    expect(read('analytics-events.types.ts')).toBe(output.types)
    expect(read('analytics-tracker.ts')).toBe(output.tracker)
  })
})
