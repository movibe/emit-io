import { execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

vi.mock('react-native', () => ({ AppState: { currentState: 'active' } }))

const root = resolve(__dirname, '../..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const bins = [join(root, 'node_modules/.bin'), join(root, '../../node_modules/.bin')]
let out: string

// Runs the real build script, writing to a temporary directory
beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'emit-io-react-native-'))
  execSync(pkg.scripts.build.replaceAll('=dist/', `=${out}/`), {
    cwd: root,
    stdio: 'pipe',
    env: { ...process.env, PATH: [...bins, process.env.PATH].join(delimiter) },
  })
})

afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('packaging', () => {
  test('the bundle entry exports the same as index', async () => {
    const bundle = await import('../_bundle.js')
    const index = await import('../index.js')
    expect(Object.keys(bundle).sort()).toEqual(Object.keys(index).sort())
  })

  test('every optional peer is declared as a peer', () => {
    expect(Object.keys(pkg.peerDependencies)).toEqual(
      expect.arrayContaining(Object.keys(pkg.peerDependenciesMeta)),
    )
  })

  test('the react-native entry is built and typed', () => {
    const entry = pkg.exports['.']['react-native']
    expect(entry.types).toBe('./dist/index.d.ts')
    expect(pkg['react-native']).toBe(entry.default)
    expect(existsSync(join(out, entry.default.replace('./dist/', '')))).toBe(true)
  })

  // Metro ignores require() calls that are not literal, and mixes up the dependencies of a file
  // when an optional one is missing
  test.each([
    ['load-expo-router.js', 'expo-router'],
    ['load-react-navigation.js', '@react-navigation/native'],
  ])('native/%s has a literal require of its peer and nothing else', (file, peer) => {
    const code = readFileSync(join(out, 'native', file), 'utf8')
    expect([...code.matchAll(/\brequire\("([^"]+)"\)/g)].map(([, name]) => name)).toEqual([peer])
  })
})
