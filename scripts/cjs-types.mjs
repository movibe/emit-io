/**
 * Copies the declarations of the package in the current directory to dist/cjs, next to a
 * package.json of type "commonjs". The packages are "type": "module", so without this TypeScript
 * reads the types behind the `require` condition as ESM and rejects them in CommonJS files (TS1479).
 * Directories given as arguments hold CommonJS code in .js files and get the same package.json.
 */
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dist = resolve('dist')
const out = join(dist, 'cjs')

rmSync(out, { recursive: true, force: true })
const declarations = readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.d.ts'))
mkdirSync(out)
for (const directory of [out, ...process.argv.slice(2)]) {
  writeFileSync(join(directory, 'package.json'), '{ "type": "commonjs" }\n')
}
for (const file of declarations) cpSync(join(dist, file), join(out, file))
