import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { toSnakeCase } from 'emit-io-core'
import { buildSnapshot, diffSnapshots, loadSnapshot, saveSnapshot } from './check.js'
import { eventsToAvroFiles } from './export-avro.js'
import { eventsToJSONSchemaFiles } from './export-json-schema.js'
import { generate, generateSingleFile } from './generator.js'
import { parseSchema } from './parser.js'
import { detectPII } from './pii.js'
import type { ParsedEvent } from './types.js'

const HELP = `
emit-io-codegen — Generate typed analytics tracker from YAML schema

USAGE
  npx emit-io-codegen generate <schema.yaml> [options]
  npx emit-io-codegen check <schema.yaml> [options]
  npx emit-io-codegen export <schema.yaml> --format=<fmt> [options]

  The schema can also be given as --input <schema.yaml>.

GENERATE OPTIONS
  --output <file.ts>  Write types and tracker to this one file
  --out <dir>         Write two files to this directory (default: same as schema file)
  --detect-pii        Warn about suspected PII fields (stderr)
  --strict-pii        Exit 1 if any PII fields are detected
  --strict-names      Exit 1 if an event name is not in snake_case, such as user_logged

CHECK OPTIONS
  --output <file.ts>  Also fail if this generated file is out of date
  --out <dir>         Also fail if the two generated files in this directory are out of date
  --update            Accept the detected changes and update the snapshot
  --strict            Fail on any change, including additions
  --detect-pii        Warn about suspected PII fields (stderr)
  --strict-pii        Exit 1 if any PII fields are detected
  --strict-names      Exit 1 if an event name is not in snake_case, such as user_logged

EXPORT OPTIONS
  --format <fmt>      Output format: json-schema or avro (required)
  --out <dir>         Output directory (default: same as schema file)

EXAMPLES
  npx emit-io-codegen generate analytics-schema.yaml
  npx emit-io-codegen generate --input events.yml --output src/tracker.ts
  npx emit-io-codegen generate schema.yaml --out src/analytics --detect-pii
  npx emit-io-codegen check schema.yaml
  npx emit-io-codegen check schema.yaml --strict
  npx emit-io-codegen check schema.yaml --update
  npx emit-io-codegen check --input events.yml --output src/tracker.ts
  npx emit-io-codegen export schema.yaml --format json-schema --out schemas/
  npx emit-io-codegen export schema.yaml --format avro --out schemas/
`

const TYPES_FILE = 'analytics-events.types.ts'
const TRACKER_FILE = 'analytics-tracker.ts'

type GeneratedFile = { path: string; content: string }

class UsageError extends Error {}

function parseCommandLine(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        input: { type: 'string' },
        output: { type: 'string' },
        out: { type: 'string' },
        format: { type: 'string' },
        'detect-pii': { type: 'boolean' },
        'strict-pii': { type: 'boolean' },
        'strict-names': { type: 'boolean' },
        update: { type: 'boolean' },
        strict: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
}

type Options = ReturnType<typeof parseCommandLine>['values']

function resolveSchemaPath(positionals: string[], input: string | undefined): string {
  const candidates = input === undefined ? positionals : [input, ...positionals]
  if (candidates.length === 0 || candidates[0] === '') {
    throw new UsageError('Missing schema file: pass <schema.yaml> or --input <schema.yaml>')
  }
  if (candidates.length > 1) {
    throw new UsageError(`Expected one schema file, got: ${candidates.join(', ')}`)
  }
  const schemaPath = resolve(candidates[0])
  if (!existsSync(schemaPath)) throw new Error(`Schema file not found: ${schemaPath}`)
  return schemaPath
}

/** `--out` and `--output` name the same thing, except that only `--output` can be a file. */
function outputTarget({ out, output }: Options): string | undefined {
  if (out !== undefined && output !== undefined) {
    throw new UsageError('Use either --out or --output, not both')
  }
  const target = output ?? out
  if (target === '') throw new UsageError('--out and --output need a value')
  return target
}

function buildGeneratedFiles(
  events: ParsedEvent[],
  schemaPath: string,
  options: Options,
): GeneratedFile[] {
  const target = outputTarget(options)
  if (options.output !== undefined && /\.d\.[cm]?ts$/.test(options.output)) {
    throw new UsageError('--output must not be a .d.ts file: the tracker contains runtime code')
  }
  if (options.output !== undefined && /\.[cm]?tsx?$/.test(options.output)) {
    const path = resolve(options.output)
    return [{ path, content: generateSingleFile(events, schemaPath, path) }]
  }

  const outDir = target === undefined ? dirname(schemaPath) : resolve(target)
  const { types, tracker } = generate(events, schemaPath, outDir, TYPES_FILE)
  return [
    { path: resolve(outDir, TYPES_FILE), content: types },
    { path: resolve(outDir, TRACKER_FILE), content: tracker },
  ]
}

function writeFiles(files: GeneratedFile[]): void {
  for (const { path, content } of files) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, 'utf-8')
  }
}

function isUpToDate({ path, content }: GeneratedFile): boolean {
  // Git may check the file out with CRLF line endings.
  return existsSync(path) && readFileSync(path, 'utf-8').replace(/\r\n/g, '\n') === content
}

/** Returns false when `--strict-pii` must stop the command. */
function reportPII(events: ParsedEvent[], options: Options): boolean {
  if (!options['detect-pii'] && !options['strict-pii']) return true
  const matches = detectPII(events)
  for (const m of matches) {
    console.error(
      `[PII WARN] event '${m.event}' property '${m.property}' suspected PII (matched: ${m.pattern})`,
    )
  }
  return !options['strict-pii'] || matches.length === 0
}

/** Returns false when `--strict-names` must stop the command. */
function reportNames(events: ParsedEvent[], options: Options): boolean {
  // A leading $ marks the events that PostHog defines
  const format = /^\$?[a-z0-9]+(?:_[a-z0-9]+)*$/
  const invalid = events.filter(({ name }) => !format.test(name))
  for (const { name } of invalid) {
    const expected = toSnakeCase(name)
    const fix = format.test(expected) ? `'${expected}'` : "an English name such as 'user_logged'"
    console.error(`[NAME WARN] event '${name}' is not in English snake_case, use ${fix}`)
  }
  return !options['strict-names'] || invalid.length === 0
}

function runGenerate(schemaPath: string, options: Options): number {
  const events = parseSchema(schemaPath)
  const files = buildGeneratedFiles(events, schemaPath, options)
  const isPIIAllowed = reportPII(events, options)
  if (!reportNames(events, options) || !isPIIAllowed) return 1

  writeFiles(files)
  console.log(`\nGenerated:\n${files.map((f) => `  ${f.path}`).join('\n')}`)
  return 0
}

function runCheck(schemaPath: string, options: Options): number {
  const events = parseSchema(schemaPath)
  const files =
    outputTarget(options) === undefined ? [] : buildGeneratedFiles(events, schemaPath, options)
  const isPIIAllowed = reportPII(events, options)
  if (!reportNames(events, options) || !isPIIAllowed) return 1

  const outdated = files.filter((f) => !isUpToDate(f))
  for (const { path } of outdated) {
    console.error(`[DRIFT] Generated file is out of date, run "generate" again: ${path}`)
  }

  const snapshotPath = resolve(dirname(schemaPath), '.analytics-schema.snapshot.json')
  const currentSnapshot = buildSnapshot(events)
  const prevSnapshot = loadSnapshot(snapshotPath)

  if (prevSnapshot === null) {
    if (outdated.length > 0) return 1
    saveSnapshot(snapshotPath, currentSnapshot)
    console.log(`Snapshot created: ${snapshotPath}`)
    return 0
  }

  const drift = diffSnapshots(currentSnapshot, prevSnapshot)
  const property = (d: { event: string; property: string }) =>
    `event '${d.event}' property '${d.property}'`
  const breaking = [
    ...drift.removed.map((name) => `Event removed: '${name}'`),
    ...drift.propsRemoved.map((d) => `Property removed: ${property(d)}`),
    ...drift.propsTypeChanged.map(
      (d) => `Property type changed: ${property(d)} from ${d.from} to ${d.to}`,
    ),
    ...drift.propsMadeRequired.map((d) => `Property became required: ${property(d)}`),
    ...drift.methodsRenamed.map(
      (d) => `Tracker method renamed: event '${d.event}' from ${d.from}() to ${d.to}()`,
    ),
  ]
  const compatible = [
    ...drift.added.map((name) => `Event added: '${name}'`),
    ...drift.propsAdded.map((d) => `Property added: ${property(d)}`),
    ...drift.propsMadeOptional.map((d) => `Property became optional: ${property(d)}`),
  ]

  const accepted =
    options.update || (breaking.length === 0 && (!options.strict || compatible.length === 0))
  if (breaking.length > 0 || !accepted) {
    for (const line of [...breaking, ...(options.strict ? compatible : [])]) {
      console.error(`[DRIFT] ${line}`)
    }
  }
  if (!accepted || outdated.length > 0) return 1

  saveSnapshot(snapshotPath, currentSnapshot)
  if (breaking.length > 0) {
    console.log(`Snapshot updated (breaking changes acknowledged): ${snapshotPath}`)
  } else if (compatible.length > 0) {
    console.log(`Schema has compatible changes — snapshot updated: ${snapshotPath}`)
  } else {
    console.log('Schema is in sync with snapshot.')
  }
  return 0
}

function runExport(schemaPath: string, options: Options): number {
  const { format } = options
  if (format !== 'json-schema' && format !== 'avro') {
    throw new UsageError('--format must be json-schema or avro')
  }
  const outDir = resolve(outputTarget(options) ?? dirname(schemaPath))
  const events = parseSchema(schemaPath)
  const files = (format === 'avro' ? eventsToAvroFiles : eventsToJSONSchemaFiles)(events).map(
    (f) => ({ path: resolve(outDir, f.filename), content: f.content }),
  )

  writeFiles(files)
  for (const { path } of files) console.log(`Generated: ${path}`)
  return 0
}

const COMMANDS = { generate: runGenerate, check: runCheck, export: runExport }

/** Runs the CLI and returns its exit code. */
export function run(argv: string[]): number {
  try {
    const { values: options, positionals } = parseCommandLine(argv)
    const [command, ...rest] = positionals

    if (argv.length === 0 || options.help) {
      console.log(HELP)
      return 0
    }
    if (command === undefined) throw new UsageError('Missing command: generate, check or export')
    if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`Unknown command: ${command}`)

    const schemaPath = resolveSchemaPath(rest, options.input)
    return COMMANDS[command as keyof typeof COMMANDS](schemaPath, options)
  } catch (error) {
    console.error((error as Error).message)
    if (error instanceof UsageError) {
      console.error('Run "emit-io-codegen --help" for usage.')
    }
    return 1
  }
}
