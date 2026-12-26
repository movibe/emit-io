import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC = resolve(__dirname, '..')
const MODULES = resolve(SRC, '../../../node_modules')

/** Type-checks `code` as a consumer of 'emit-io-core' and returns the lines that have errors. */
function errorLines(code: string): number[] {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'event-registry-')))
  try {
    writeFileSync(join(dir, 'consumer.ts'), code)
    const compilerOptions = {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: 'es2022',
      module: 'esnext',
      moduleResolution: 'bundler',
      typeRoots: [join(MODULES, '@types')],
      types: ['node'],
      paths: { 'emit-io-core': [join(SRC, 'index.ts')] },
    }
    const config = { compilerOptions, files: ['consumer.ts'] }
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify(config))
    const args = [join(MODULES, 'typescript/bin/tsc'), '-p', dir, '--pretty', 'false']
    const { status, stdout } = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' })
    const lines = [...stdout.matchAll(/^consumer\.ts\((\d+),/gm)].map(([, line]) => Number(line))
    // An error in another file, or in the options
    if (status !== 0 && lines.length === 0) throw new Error(stdout)
    return lines
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('EventRegistry as seen by a consumer', () => {
  test("declare module 'emit-io-core' types event(), with or without providers", () => {
    const code = `import { type AnalyticsProvider, ConsoleProvider, EmitIoStrategy } from 'emit-io-core'
declare module 'emit-io-core' { interface EventRegistry { buy: { total: number } } }
declare const provider: AnalyticsProvider
const plain = new EmitIoStrategy()
const full = new EmitIoStrategy({ providers: [provider, new ConsoleProvider()] })
plain.event('buy', { total: 1 }); full.child({}).event('buy', { total: 1 })
plain.event('unknown')
plain.event('buy', { total: 'x' })
full.event('unknown')
full.event('buy', { total: 'x' })
`
    expect(errorLines(code)).toEqual([7, 8, 9, 10])
  }, 30_000)

  test('without augmentation any event compiles', () => {
    const code = `import { ConsoleProvider, EmitIoStrategy, type AnalyticsProvider } from 'emit-io-core'
const emit = new EmitIoStrategy({ providers: [new ConsoleProvider()] })
emit.event('anything', { x: 1 })
new EmitIoStrategy().event('other')
export const p: AnalyticsProvider = { name: 'p', enabled: true, event: (n) => n.length, async flush() {} }
`
    expect(errorLines(code)).toEqual([])
  }, 30_000)
})
