/**
 * Runs after `changeset version`. The packages are released together, so each one asks for the
 * emit-io-core of its own release. Changesets only touches a peer range that no longer matches.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageDirs } from './utils.mjs'

for (const dir of packageDirs()) {
  const file = join(dir, 'package.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  if (!manifest.peerDependencies?.['emit-io-core']) continue
  manifest.peerDependencies['emit-io-core'] = `^${manifest.version}`
  writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
}
