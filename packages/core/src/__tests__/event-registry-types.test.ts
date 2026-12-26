import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const SRC = resolve(__dirname, '..')

/** Type-checks `code` as a consumer of 'emit-io-core' and returns the lines that have errors. */
function errorLines(code: string): number[] {
  const file = resolve(SRC, '__consumer__.ts')
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: ['node'],
    paths: { 'emit-io-core': [resolve(SRC, 'index.ts')] },
  }
  const host = ts.createCompilerHost(options)
  const { getSourceFile, fileExists } = host
  host.fileExists = (name) => name === file || fileExists(name)
  host.getSourceFile = (name, ...rest) =>
    name === file
      ? ts.createSourceFile(name, code, ts.ScriptTarget.ES2022)
      : getSourceFile(name, ...rest)

  const program = ts.createProgram([file], options, host)
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => (d.file?.fileName === file ? lineOf(d.file, d.start) : -1))
}

function lineOf(file: ts.SourceFile, start = 0): number {
  return file.getLineAndCharacterOfPosition(start).line + 1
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
