/**
 * Checks the examples: type-checks the snippets and the code shown on the site, builds or tests the standalone apps with the packed
 * packages, and bundles the Expo app. The dist directories must be built (the package script does it).
 */
import { execFile } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { mapLimit, packageDirs, root } from './utils.mjs'

const examples = join(root, 'examples')
const temp = mkdtempSync(join(tmpdir(), 'emit-io-examples-'))
const env = { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', NEXT_TELEMETRY_DISABLED: '1' }
const exec = promisify(execFile)
const run = (command, args, cwd) => exec(command, args, { cwd, env, maxBuffer: 2 ** 26 })
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

const tscOptions =
  '--noEmit --strict --skipLibCheck --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM,DOM.Iterable --types node --jsx react-jsx --experimentalDecorators --emitDecoratorMetadata'
const checkTypes = (files) => run('npx', ['tsc', ...tscOptions.split(' '), ...files], root)

/** The apps that are not workspace members, with the npm scripts that check them. */
const standalone = {
  'hono-worker': ['typecheck', 'test'],
  'next-app': ['build'],
  'otel-bridge': ['build'],
  'react-vite': ['build'],
}

/** Installs the app as its README says, but with the packages of this repository. */
async function checkStandalone(app, tarballs) {
  const dir = join(temp, app)
  const generated = /[\\/](node_modules|dist|\.next)$/
  cpSync(join(examples, app), dir, { recursive: true, filter: (file) => !generated.test(file) })
  const file = join(dir, 'package.json')
  const manifest = readJson(file)
  for (const name of Object.keys(manifest.dependencies)) {
    if (tarballs[name]) manifest.dependencies[name] = `file:${tarballs[name]}`
  }
  writeFileSync(file, JSON.stringify(manifest))
  await run('npm', ['install', '--legacy-peer-deps', '--no-audit', '--no-fund'], dir)
  for (const script of standalone[app]) await run('npm', ['run', script], dir)
}

try {
  const packed = await mapLimit(packageDirs(), 4, async (dir) => {
    const args = ['pack', '--ignore-scripts', '--json', '--pack-destination', temp]
    const { stdout } = await run('npm', args, dir)
    const [{ filename }] = JSON.parse(stdout)
    return [readJson(join(dir, 'package.json')).name, join(temp, filename)]
  })
  const tarballs = Object.fromEntries(packed)

  // Module augmentations are global to a program, so the snippet that declares one is checked alone
  const snippets = [
    ...readdirSync(examples).map((file) => join(examples, file)),
    ...readdirSync(join(root, 'site/snippets'), { recursive: true }).map((file) =>
      join(root, 'site/snippets', file),
    ),
  ].filter((file) => /\.tsx?$/.test(file))
  const augments = (file) => /^declare module/m.test(readFileSync(file, 'utf8'))
  const coreExample = join(root, 'packages/core/examples/node-js/index.ts')
  const expoApp = join(examples, 'react-native-expo')

  const checks = [
    ['snippets', () => checkTypes([...snippets.filter((file) => !augments(file)), coreExample])],
    ...snippets.filter(augments).map((file) => ['typed events', () => checkTypes([file])]),
    [
      'fastify-server types',
      () => run('npx', ['tsc', '--noEmit'], join(examples, 'fastify-server')),
    ],
    ['react-native-expo types', () => run('npx', ['tsc', '--noEmit'], expoApp)],
    [
      'react-native-expo bundles',
      () =>
        run(
          'npx',
          ['expo', 'export', '--platform', 'all', '--output-dir', join(temp, 'expo')],
          expoApp,
        ),
    ],
    ...Object.keys(standalone).map((app) => [app, () => checkStandalone(app, tarballs)]),
  ]
  await mapLimit(checks, 3, async ([name, check]) => {
    try {
      await check()
      console.log(`ok   ${name}`)
    } catch (error) {
      process.exitCode = 1
      console.log(`FAIL ${name}\n${error.stdout ?? ''}${error.stderr ?? error.stack}`)
    }
  })
} finally {
  rmSync(temp, { recursive: true, force: true })
}
