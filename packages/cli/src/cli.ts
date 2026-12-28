import { parseArgs } from 'node:util'
import { verifyFiles } from './audit.js'
import { diagnose } from './doctor.js'
import { formatLine, parseSince, printLogs } from './logs.js'
import { withoutText } from './text.js'

const HELP = `
emit-io: check the setup of a project, read log files and verify audit trails

USAGE
  emit-io doctor [dir] [--json]
  emit-io logs [file or dir ...] [options]
  emit-io audit verify <file or dir ...> [--json]

DOCTOR
  Looks for problems in the project in dir (default: the current one). Exits with 1 if it finds
  something that has to be fixed.

LOGS
  Reads the files written by FileTransport or JSONTransport (default: logs/). "-" is the standard
  input: node app.js | emit-io logs -

  --level <level>        This level and above: debug, info, warn, error, fatal
  --since <time>         30s, 10m, 2h, 7d or a date
  --where <key=value>    Entries with this value in their context, or in msg, level or error.name.
                         Can be repeated.
  --grep <text>          Lines that contain this text
  -n, --lines <number>   Only the last ones
  -f, --follow           Keep printing what is written to the newest file
  --json                 Print the original lines
  --no-text              Only names, numbers, short ids and codes. The rest is shown as [text]:
                         start with this when an agent reads the logs

AUDIT
  Checks records written through auditTrail() with a secret, which is read from the environment
  variable AUDIT_SECRET. Exits with 1 if records were changed or removed. --json prints the number
  of records and chains, and the problems with their records.
`

class UsageError extends Error {}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        level: { type: 'string' },
        since: { type: 'string' },
        where: { type: 'string', multiple: true },
        grep: { type: 'string' },
        lines: { type: 'string', short: 'n' },
        follow: { type: 'boolean', short: 'f' },
        json: { type: 'boolean' },
        'no-text': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
}

const SYMBOLS = { ok: '✓', warn: '!', fail: '✗' }

function doctor(dir: string, json = false): number {
  const checks = diagnose(dir)
  if (json) {
    console.log(JSON.stringify(checks, null, 2))
  } else {
    for (const { status, message, fix } of checks) {
      console.log(`${SYMBOLS[status]} ${message}`)
      if (fix) console.log(`  → ${fix}`)
    }
  }
  return checks.some((check) => check.status === 'fail') ? 1 : 0
}

async function audit(paths: string[], json = false): Promise<number> {
  const secret = process.env.AUDIT_SECRET
  if (!secret) throw new UsageError('Set AUDIT_SECRET to the secret of auditTrail()')
  const { records, chains, problems } = await verifyFiles(paths, secret)
  if (records === 0) throw new UsageError('No audit records found')
  const exitCode = problems.length > 0 ? 1 : 0
  if (json) {
    console.log(JSON.stringify({ records, chains, problems }, null, 2))
    return exitCode
  }
  for (const { type, record } of problems) {
    const what = {
      changed: 'was changed',
      missing: 'comes after records that are missing',
      unsealed: 'has no seal',
    }[type]
    console.log(`✗ ${record.at} ${record.action} (${record.id}) ${what}`)
  }
  const summary = `${records} records in ${chains} chains`
  console.log(
    problems.length > 0 ? `${summary}, ${problems.length} problems` : `✓ ${summary}, intact`,
  )
  return exitCode
}

function parseFilters(values: ReturnType<typeof parse>['values']) {
  const { level, since, where = [], grep, lines } = values
  const LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
  const minLevel = level === undefined ? 0 : LEVELS.indexOf(level.toUpperCase())
  if (minLevel === -1) throw new UsageError(`Unknown level: ${level}`)
  const from = since === undefined ? undefined : parseSince(since)
  if (Number.isNaN(from)) throw new UsageError(`Unknown time: ${since}`)
  if (lines !== undefined && !/^\d+$/.test(lines)) throw new UsageError(`Not a number: ${lines}`)
  return {
    levels: LEVELS.slice(minLevel),
    since: from,
    where: where.map((condition) => {
      const [key, ...value] = condition.split('=')
      if (value.length === 0) throw new UsageError(`Expected key=value: ${condition}`)
      return [key, value.join('=')] as const
    }),
    grep,
    last: lines === undefined ? undefined : Number(lines),
  }
}

/** Returns the exit code. */
export async function run(args: string[]): Promise<number> {
  try {
    const { values, positionals } = parse(args)
    const [command, ...rest] = positionals
    if (values.help || command === undefined) {
      console.log(HELP)
      return values.help ? 0 : 1
    }
    if (command === 'doctor') return doctor(rest[0] ?? '.', values.json)
    if (command === 'logs') {
      await printLogs(rest.length > 0 ? rest : ['logs'], {
        ...parseFilters(values),
        follow: values.follow,
        format: (line, original) => {
          const entry = values['no-text'] ? withoutText(original) : original
          if (!values.json) return formatLine(entry)
          return values['no-text'] ? JSON.stringify(entry) : line
        },
      })
      return 0
    }
    if (command === 'audit' && rest[0] === 'verify' && rest.length > 1) {
      return await audit(rest.slice(1), values.json)
    }
    throw new UsageError(`Unknown command: ${positionals.join(' ')}`)
  } catch (error) {
    // Anything else, such as a file that does not exist, also needs no stack here
    console.error((error as Error).message)
    if (error instanceof UsageError) console.error('Run emit-io --help')
    return 1
  }
}
