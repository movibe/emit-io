/**
 * Checks the packages as published: packs them, runs publint and attw on the tarballs, installs
 * them in a temporary project and uses them from Node, TypeScript, Chrome and workerd.
 * The dist directories must be built (the package script does it).
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'
import { publint } from 'publint'
import { formatMessage } from 'publint/utils'
import { mapLimit, packageDirs, root } from './utils.mjs'

const bin = join(root, 'node_modules')
const temp = mkdtempSync(join(tmpdir(), 'emit-io-packages-'))
const consumer = join(temp, 'consumer')

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const installedVersion = (name) =>
  readJson(join(root, 'node_modules', name, 'package.json')).version

function run(command, args, cwd = root) {
  return new Promise((done, fail) => {
    execFile(command, args, { cwd, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
      if (error) fail(new Error(`${basename(command)} ${args.join(' ')}\n${stdout}${stderr}`))
      else done(stdout)
    })
  })
}

const packages = packageDirs().map((dir) => ({
  dir,
  manifest: readJson(join(dir, 'package.json')),
}))
const libraries = packages.filter(({ manifest }) => manifest.exports)

async function pack(pkg) {
  const args = ['pack', '--ignore-scripts', '--json', '--pack-destination', temp]
  const [{ filename }] = JSON.parse(await run('npm', args, pkg.dir))
  pkg.tarball = join(temp, filename)
}

async function checkPublint({ manifest, tarball }) {
  const { messages } = await publint({
    pack: { tarball: new Uint8Array(readFileSync(tarball)).buffer },
    strict: true,
  })
  const report = messages.map((message) => formatMessage(message, manifest, { color: false }))
  assert.equal(report.length, 0, report.join('\n'))
}

const checkTypes = ({ tarball }) =>
  run(process.execPath, [join(bin, '@arethetypeswrong/cli/dist/index.js'), '--no-color', tarball])

/** npm refuses to install when a peer range does not accept the version next to it. */
async function installConsumer() {
  cpSync(join(root, 'scripts/consumer'), consumer, { recursive: true })
  const reactNative = join(consumer, 'react-native')
  writeFileSync(
    join(reactNative, 'package.json'),
    JSON.stringify({ name: 'react-native', version: installedVersion('react-native') }),
  )
  const dependencies = {}
  for (const name of ['@types/express', '@types/node', '@types/react', '@types/react-dom']) {
    dependencies[name] = installedVersion(name)
  }
  for (const { manifest, tarball } of packages) {
    dependencies[manifest.name] = `file:${tarball}`
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (manifest.peerDependenciesMeta?.[peer]?.optional || peer === 'emit-io-core') continue
      // The real one is Flow source that only Metro can load
      dependencies[peer] ??=
        peer === 'react-native' ? `file:${reactNative}` : installedVersion(peer)
    }
  }
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ private: true, dependencies }))
  const args = ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline']
  await run('npm', args, consumer)
}

function checkRuntime() {
  const entries = libraries.flatMap(({ manifest }) =>
    Object.keys(manifest.exports).map((path) => manifest.name + path.slice(1)),
  )
  return run(process.execPath, ['smoke.mjs', ...entries], consumer)
}

async function checkConsumerTypes() {
  const cli = join(consumer, 'node_modules/.bin/emit-io-codegen')
  await run(cli, ['generate', '--input', 'events.yml', '--output', 'tracker.ts'], consumer)
  cpSync(join(consumer, 'types.ts'), join(consumer, 'types.mts'))
  cpSync(join(consumer, 'types.ts'), join(consumer, 'types.cts'))
  const programs = [
    // node16 is the strictest about files of one module kind importing the other
    [['types.mts'], 'node16', 'node16'],
    [['types.cts'], 'node16', 'node16'],
    [['types.ts'], 'commonjs', 'node10'],
    [['types.ts'], 'esnext', 'bundler'],
    [['codegen.ts'], 'esnext', 'bundler'],
    // Alone: nothing else imports the module that the generated file augments
    [['tracker.ts'], 'nodenext', 'nodenext'],
  ]
  // TypeScript 7 no longer has the node10 resolution
  const runs = ['typescript', 'typescript-5'].flatMap((compiler) =>
    programs
      .filter(([, , resolution]) => compiler === 'typescript-5' || resolution !== 'node10')
      .map((program) => [compiler, ...program]),
  )
  await mapLimit(runs, 2, ([compiler, files, module, moduleResolution]) => {
    const flags = [
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--target',
      'es2022',
      '--types',
      'node',
    ]
    const modes = ['--module', module, '--moduleResolution', moduleResolution]
    const tsc = join(bin, compiler, 'bin/tsc')
    return run(process.execPath, [tsc, ...flags, '--esModuleInterop', ...modes, ...files], consumer)
  })
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]
  return candidates.find((path) => path && existsSync(path))
}

/** Serves a page that logs through HTTPTransport and waits for the batch to arrive. */
async function checkBrowser() {
  const chrome = findChrome()
  if (!chrome) {
    if (process.env.CI) throw new Error('Chrome not found, set CHROME_PATH')
    return 'skipped: Chrome not found, set CHROME_PATH'
  }
  const core = join(consumer, 'node_modules/emit-io-core')
  const entry = readJson(join(core, 'package.json')).exports['.'].browser.default
  const files = {
    '/': [join(consumer, 'browser.html'), 'text/html'],
    '/core.js': [join(core, entry), 'text/javascript'],
  }
  const posted = Promise.withResolvers()
  const server = createServer(async (req, res) => {
    if (req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      res.end()
      posted.resolve({ url: req.url, body })
    } else if (files[req.url]) {
      const [file, type] = files[req.url]
      res.setHeader('content-type', type).end(readFileSync(file))
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const child = spawn(chrome, [
    '--headless=new',
    '--no-sandbox',
    '--no-first-run',
    '--disable-gpu',
    `--user-data-dir=${join(temp, 'chrome')}`,
    `http://127.0.0.1:${server.address().port}/`,
  ])
  const exited = new Promise((done) => child.once('exit', done))
  child.once('error', posted.reject)
  const timer = setTimeout(() => posted.reject(new Error('nothing was sent in 30s')), 30_000)
  try {
    const { url, body } = await posted.promise
    assert.equal(url, '/logs', `the transport failed: ${body}`)
    const [logged] = JSON.parse(body).entries
    assert.equal(logged.message, 'from the browser')
    assert.deepEqual(logged.context, { page: '/' })
  } finally {
    clearTimeout(timer)
    child.kill()
    await exited
    server.closeAllConnections()
    server.close()
  }
}

/** Bundles the test Worker with the workerd condition. */
async function bundleWorker() {
  const { outputFiles } = await build({
    entryPoints: [join(consumer, 'worker.js')],
    bundle: true,
    write: false,
    format: 'esm',
    conditions: ['workerd', 'worker', 'browser'],
    logLevel: 'silent',
  })
  return outputFiles[0].text
}

/** The delivery of a request that ended may never settle: it must not hold the ones that follow. */
async function checkWorkerdDelivery() {
  const delivered = new Set()
  const worker = new Miniflare({
    modules: true,
    script: await bundleWorker(),
    compatibilityDate: '2025-01-01',
    cf: false,
    outboundService: async (request) => {
      const { entries } = await request.json()
      await new Promise((done) => setTimeout(done, 100))
      for (const { message } of entries) delivered.add(message)
      return new Response('ok')
    },
  })
  try {
    const send = async (query) =>
      (await worker.dispatchFetch(`http://localhost/?send=${query}`)).text()
    await send('0&abandon')
    for (const id of ['1', '2', '3']) await send(id)
    const deadline = Date.now() + 5000
    while (!['1', '2', '3'].every((id) => delivered.has(id))) {
      assert.ok(Date.now() < deadline, `only delivered: ${[...delivered]}`)
      await new Promise((done) => setTimeout(done, 20))
    }
  } finally {
    await worker.dispose()
  }
}

/** Overlaps two requests in the real runtime. */
async function checkWorkerdContext() {
  const script = await bundleWorker()
  for (const compatibilityFlags of [['nodejs_compat'], []]) {
    const worker = new Miniflare({
      modules: true,
      script,
      compatibilityDate: '2025-01-01',
      compatibilityFlags,
      cf: false,
    })
    try {
      const contexts = await Promise.all(
        ['id=slow&ms=60', 'id=fast&ms=5'].map(async (query) =>
          (await worker.dispatchFetch(`http://localhost/?${query}`)).json(),
        ),
      )
      // Without the flag there is no AsyncLocalStorage: logging works, the context is not propagated
      const expected = compatibilityFlags.length
        ? [{ requestId: 'slow' }, { requestId: 'fast' }]
        : [{}, {}]
      assert.deepEqual(contexts, expected)
    } finally {
      await worker.dispose()
    }
  }
}

async function step([name, check]) {
  const start = Date.now()
  try {
    const note = await check()
    const seconds = ((Date.now() - start) / 1000).toFixed(1)
    console.log(`ok   ${name} (${note?.startsWith?.('skipped') ? note : `${seconds}s`})`)
  } catch (error) {
    process.exitCode = 1
    console.log(`FAIL ${name}\n${error.message}\n`)
  }
}

try {
  await mapLimit(packages, 4, pack)
  const installed = installConsumer()
  const useConsumer = (check) => async () => {
    await installed
    return check()
  }
  await mapLimit(
    [
      ['install tarballs', () => installed],
      ...packages.map((pkg) => [`publint ${pkg.manifest.name}`, () => checkPublint(pkg)]),
      ...libraries.map((pkg) => [`attw ${pkg.manifest.name}`, () => checkTypes(pkg)]),
      ['import and require', useConsumer(checkRuntime)],
      ['consumer types', useConsumer(checkConsumerTypes)],
      ['HTTPTransport in Chrome', useConsumer(checkBrowser)],
      ['runWithContext in workerd', useConsumer(checkWorkerdContext)],
      ['HTTPTransport in workerd', useConsumer(checkWorkerdDelivery)],
    ],
    4,
    step,
  )
} finally {
  // The helper processes of Chrome may still write for a moment. rmSync would not look again.
  await rm(temp, { recursive: true, force: true, maxRetries: 10 })
}
