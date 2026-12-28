import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { toSnakeCase } from 'emit-io-core'

export type Check = { status: 'ok' | 'warn' | 'fail'; message: string; fix?: string }

type Manifest = {
  version?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

const MIN_NODE = 22

/** The adapter of each server framework. The first match wins: NestJS apps also have Express. */
const ADAPTERS: Array<[dependency: string, adapter: string]> = [
  ['next', 'emit-io-next'],
  ['@nestjs/core', 'emit-io-nestjs'],
  ['nuxt', 'emit-io-web'],
  ['nitro', 'emit-io-web'],
  ['nitropack', 'emit-io-web'],
  ['@sveltejs/kit', 'emit-io-web'],
  ['@react-router/dev', 'emit-io-web'],
  ['@tanstack/react-start', 'emit-io-web'],
  ['astro', 'emit-io-web'],
  ['elysia', 'emit-io-web'],
  ['hono', 'emit-io-hono'],
  ['fastify', 'emit-io-fastify'],
  ['express', 'emit-io-express'],
  ['react-native', 'emit-io-react-native'],
]

const AI_SDKS = ['ai', '@anthropic-ai/sdk', 'openai']

/**
 * API of version 3 that version 4 does not have. The methods may belong to another library, such as
 * Firebase, so they are warnings.
 */
const REMOVED: Array<[pattern: RegExp, replacement: string]> = [
  [/\bLoggerStrategy\b/, 'EmitIoStrategy'],
  [/\bLoggerStrategy(?:Type|Constructor)\b/, 'an AnalyticsProvider or a Transport'],
  [/\bnew EmitIoStrategy(?:<[^>]*>)?\(\s*\[/, 'new EmitIoStrategy({ providers: [...] })'],
  [/\.logBeginCheckout\(/, "event('begin_checkout', ...)"],
  [/\.logPaymentSuccess\(/, "event('purchase', ...)"],
  [/\.setUserPropert(?:y|ies)\(/, 'setUser({ id, ...properties })'],
  [/\.setUserId\(/, 'setUser({ id })'],
  [/\.getStrategy\(/, 'getProvider(name)'],
  [/\.hasStrategy\(/, 'getProvider(name)'],
  [/\buseNavigationAnalytics\b/, 'useScreenTracking or useNavigationTracking'],
]

/** Names emit-io wrote with hyphens up to version 4. Filters and tests that have them match nothing. */
const RENAMED =
  /(['"`])(app-(?:open|foreground|background)|request-(?:start|complete|failed|aborted)|route-(?:handled|failed)|ai-(?:complete|failed|aborted)|form-submit-(?:start|complete))\1/g

/** How many names out of the format are listed one by one */
const MAX_NAMES = 10

const readJson = (path: string): Manifest | undefined => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** Where Node would find a package from `dir`. Not require.resolve(): exports may hide the file. */
function findPackage(name: string, dir: string): { dir: string; manifest: Manifest } | undefined {
  for (let current = resolve(dir); ; current = dirname(current)) {
    const path = join(current, 'node_modules', name)
    const manifest = readJson(join(path, 'package.json'))
    if (manifest) return { dir: realpathSync(path), manifest }
    if (dirname(current) === current) return undefined
  }
}

function checkVersions(dir: string, names: string[]): Check[] {
  const checks: Check[] = []
  const byVersion = new Map<string, string[]>()
  const cores = new Set<string>()
  for (const name of names) {
    const found = findPackage(name, dir)
    if (!found) {
      checks.push({
        status: 'fail',
        message: `${name} is in package.json but not installed`,
        fix: 'Install the dependencies of the project',
      })
      continue
    }
    const { version = '?' } = found.manifest
    byVersion.set(version, [...(byVersion.get(version) ?? []), name])
    const core = name === 'emit-io-core' ? found : findPackage('emit-io-core', found.dir)
    if (core) cores.add(core.dir)
  }
  if (byVersion.size > 1) {
    const list = [...byVersion].map(([version, packages]) => `${packages.join(', ')} ${version}`)
    checks.push({
      status: 'fail',
      message: `The emit-io packages have different versions: ${list.join('; ')}`,
      fix: 'Install the latest version of all of them: from 4.0.0 on they are released together',
    })
  } else if (byVersion.size === 1) {
    checks.push({ status: 'ok', message: `${names.join(', ')} ${[...byVersion.keys()][0]}` })
  }
  if (cores.size > 1) {
    checks.push({
      status: 'fail',
      message: `emit-io-core is installed ${cores.size} times, so the request context is not shared: ${[...cores].map((core) => relative(dir, core)).join(', ')}`,
      fix: 'Install one version in the whole project, then deduplicate (npm dedupe)',
    })
  }
  return checks
}

function checkIntegrations(dir: string, dependencies: Record<string, string>): Check[] {
  const checks: Check[] = []
  const [framework, adapter] = ADAPTERS.find(([name]) => dependencies[name]) ?? []
  if (framework && adapter) {
    checks.push(
      dependencies[adapter]
        ? { status: 'ok', message: `${adapter} for ${framework}` }
        : {
            status: 'warn',
            message: `${framework} without ${adapter}: requests are not logged`,
            fix: `Install ${adapter}`,
          },
    )
  }
  const sdk = AI_SDKS.find((name) => dependencies[name])
  if (sdk && !dependencies['emit-io-ai']) {
    checks.push({
      status: 'warn',
      message: `${sdk} without emit-io-ai: tokens and cost of AI calls are not logged`,
      fix: 'Install emit-io-ai',
    })
  }
  const aiVersion = dependencies.ai && findPackage('ai', dir)?.manifest.version
  if (dependencies['emit-io-ai'] && aiVersion && Number.parseInt(aiVersion, 10) < 7) {
    checks.push({
      status: 'warn',
      message: `The telemetry of emit-io-ai needs AI SDK 7, found ${aiVersion}`,
      fix: 'Upgrade the package ai, or record the calls with ai.startRun()',
    })
  }
  return checks
}

function checkWorkers(dir: string): Check[] {
  const file = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'].find((name) =>
    existsSync(join(dir, name)),
  )
  if (!file) return []
  const config = readFileSync(join(dir, file), 'utf8').replace(/^\s*(?:#|\/\/).*$/gm, '')
  if (config.includes('nodejs_compat'))
    return [{ status: 'ok', message: `nodejs_compat in ${file}` }]
  return [
    {
      status: 'fail',
      message: `${file} without nodejs_compat: logs do not get the context of their request`,
      fix: 'Add "nodejs_compat" to compatibility_flags',
    },
  ]
}

const SKIPPED = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor'])

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sourceFiles(path)
    else if (/\.(?:[cm]?[jt]sx?|svelte|vue|astro)$/.test(entry.name)) yield path
  }
}

function checkRemovedApi(dir: string): Check[] {
  const checks: Check[] = []
  for (const path of sourceFiles(dir)) {
    const source = readFileSync(path, 'utf8')
    // Names such as setUserId() also belong to other libraries
    if (!/['"]emit-io-/.test(source)) continue
    source.split('\n').forEach((line, i) => {
      for (const [pattern, replacement] of REMOVED) {
        const [found] = pattern.exec(line) ?? []
        if (!found) continue
        const name = found.replace(/^\.|\($/g, '')
        checks.push({
          status: found.startsWith('.') ? 'warn' : 'fail',
          message: `${relative(dir, path)}:${i + 1} uses ${name}, removed from emit-io in version 4`,
          fix: `Use ${replacement}`,
        })
      }
    })
  }
  return checks
}

const LOGGER = /\b(?:const|let|var)\s+(\w+)[^=\n]*=\s*(?:new EmitIoStrategy\b|(\w+)\.child\()/g
const NAME = /^\$?[a-z0-9]+(?:_[a-z0-9]+)*$/
/** A string literal, with its quote as group number `group` and its content as the next one */
const literal = (group: number) => {
  const quote = `\\${group}`
  return String.raw`(['"\`])((?:\\.|(?!${quote})[^\\\n])*)${quote}`
}

function nameProblem(name: string): Pick<Check, 'message' | 'fix'> | undefined {
  if (name.includes('${')) {
    return {
      message: `the name \`${name}\` changes with its values, so it cannot be counted or searched`,
      fix: 'Use a fixed name such as user_logged, and pass the values as the second argument',
    }
  }
  if (name === '' || NAME.test(name)) return undefined
  const expected = toSnakeCase(name)
  const isEnglish = /^[\x20-\x7e]+$/.test(name) && NAME.test(expected)
  return {
    message: `the name '${name}' is not in English snake_case`,
    fix: isEnglish ? `Use '${expected}'` : "Use an English name such as 'user_logged'",
  }
}

/** Variables that hold an emitter the project creates, or a child of one */
function findLoggers(sources: string[]): Set<string> {
  const loggers = new Set<string>()
  const children: Array<[name: string, parent: string]> = []
  for (const source of sources) {
    const isEmitIo = /['"]emit-io-/.test(source)
    for (const [, name, parent] of source.matchAll(LOGGER)) {
      if (parent) children.push([name, parent])
      else if (isEmitIo) loggers.add(name)
    }
  }
  // A child may be found before its parent. The set also visits what is added on the way
  for (const logger of loggers) {
    for (const [name, parent] of children) if (parent === logger) loggers.add(name)
  }
  return loggers
}

/**
 * Names of logs and events that are written in the code. Loggers are told apart by the name of their
 * variable, so another library with the same name is also checked: these are only warnings.
 */
function checkNames(dir: string): Check[] {
  const sources = [...sourceFiles(dir)].map((path) => ({ path, text: readFileSync(path, 'utf8') }))
  const loggers = findLoggers(sources.map((source) => source.text))
  if (loggers.size === 0) return []
  const call = new RegExp(
    String.raw`\b(?:${[...loggers].join('|')})\.(?:(?:debug|info|warn|error|fatal|event)\(\s*${literal(1)}|(?:captureError|logFeature)\(\s*${literal(3)}\s*,\s*${literal(5)})`,
    'g',
  )
  const checks: Check[] = []
  for (const { path, text } of sources) {
    const at = (index: number) =>
      `${relative(dir, path)}:${text.slice(0, index).split('\n').length}`
    for (const { index, 2: name, 4: feature, 6: errorName } of text.matchAll(call)) {
      for (const value of [name, feature, errorName]) {
        // Renamed by emit-io: the loop below has the reason
        if (value === undefined || `'${value}'`.match(RENAMED)) continue
        const problem = nameProblem(value)
        if (!problem) continue
        checks.push({ status: 'warn', ...problem, message: `${at(index)} ${problem.message}` })
      }
    }
    for (const { index, 2: name } of text.matchAll(RENAMED)) {
      checks.push({
        status: 'warn',
        message: `${at(index)} has '${name}', which emit-io renamed in version 5`,
        fix: `Use '${toSnakeCase(name)}'`,
      })
    }
  }
  if (checks.length <= MAX_NAMES) return checks
  return [
    ...checks.slice(0, MAX_NAMES),
    { status: 'warn', message: `${checks.length - MAX_NAMES} more names are not in the format` },
  ]
}

/** Looks at the project in `dir` without running or changing anything. */
export function diagnose(dir: string, nodeVersion = process.versions.node): Check[] {
  const root = resolve(dir)
  const checks: Check[] = []
  checks.push(
    Number.parseInt(nodeVersion, 10) >= MIN_NODE
      ? { status: 'ok', message: `Node.js ${nodeVersion}` }
      : {
          status: 'fail',
          message: `Node.js ${nodeVersion} is too old`,
          fix: `Use Node.js ${MIN_NODE} or later`,
        },
  )
  const manifest = readJson(join(root, 'package.json'))
  if (!manifest) {
    return [...checks, { status: 'fail', message: `No package.json in ${root}` }]
  }
  const dependencies = { ...manifest.devDependencies, ...manifest.dependencies }
  const names = Object.keys(dependencies).filter(
    (name) => name.startsWith('emit-io-') && name !== 'emit-io-cli',
  )
  if (!names.includes('emit-io-core')) {
    checks.push({
      status: 'fail',
      message: 'emit-io-core is not in package.json',
      fix: 'Install emit-io-core',
    })
  }
  return [
    ...checks,
    ...checkVersions(root, names),
    ...checkIntegrations(root, dependencies),
    ...checkWorkers(root),
    ...checkRemovedApi(root),
    ...checkNames(root),
  ]
}
