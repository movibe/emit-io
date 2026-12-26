// Loads every entry point given as an argument through import and require.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const names = (exports) =>
  Object.keys(exports)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort()

for (const entry of process.argv.slice(2)) {
  const esm = names(await import(entry))
  assert.ok(esm.length > 0, `${entry} has no exports`)
  assert.deepEqual(names(require(entry)), esm, `${entry}: import and require differ`)
}

for (const core of [await import('emit-io-core'), require('emit-io-core')]) {
  const contexts = []
  const emit = new core.EmitIoStrategy({
    transports: [
      { name: 'memory', minLevel: 0, log: (entry) => void contexts.push(entry.context) },
    ],
  })
  await core.runWithContext({ requestId: 'r1' }, async () => {
    await new Promise((resolve) => setTimeout(resolve, 1))
    emit.info('hello')
  })
  assert.deepEqual(contexts, [{ requestId: 'r1' }])
}
