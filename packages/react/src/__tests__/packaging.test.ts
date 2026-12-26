import { execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const root = resolve(__dirname, '../..')
const bins = [join(root, 'node_modules/.bin'), join(root, '../../node_modules/.bin')]
let out: string
const read = (file: string) => readFileSync(join(out, file), 'utf8')

// Runs the real build script, writing to a temporary directory
beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'emit-io-react-'))
  const { build } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts
  execSync(build.replaceAll('=dist/', `=${out}/`), {
    cwd: root,
    stdio: 'pipe',
    env: { ...process.env, PATH: [...bins, process.env.PATH].join(delimiter) },
  })
})

afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('build output', () => {
  test.each(['index.js', 'index.cjs'])('%s is a client module', (file) => {
    expect(read(file)).toMatch(/^(["']use strict["'];)?["']use client["'];/)
  })

  test.each(['server.js', 'server.cjs'])('%s is not a client module', (file) => {
    expect(read(file)).not.toContain('use client')
  })

  test('does not import useFormStatus by name, because React 18 has no such export', () => {
    expect(read('index.js')).not.toMatch(/import\s*\{[^}]*useFormStatus/)
  })
})
