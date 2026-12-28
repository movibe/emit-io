/**
 * Writes docs7/, the documentation site on Docs7 (https://context7.com/docs/docs7), from the READMEs and docs/.
 * Edit those, not docs7/. With --check nothing is written, and it fails when docs7/ is out of date.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { root } from './utils.mjs'

const out = join(root, 'docs7')
const repo = 'https://github.com/movibe/emit-io'
const site = 'https://movibe.github.io/emit-io/'
const pkg = (name) => `packages/${name}/README.md`

/** `from` is a file, or a file and the `## ` sections to take from it. */
const groups = {
  'Get started': [
    {
      path: 'index',
      title: 'Introduction',
      description:
        'One typed API for logs, product events and errors, everywhere your TypeScript runs.',
      from: ['README.md', 'Why emit-io?', 'Ecosystem'],
    },
    {
      path: 'quickstart',
      title: 'Quickstart',
      description: 'Install the core and send your first log, event and error.',
      from: ['README.md', 'Quick Start'],
      only: ['Install', 'Core', 'Fetch handlers'],
    },
    {
      path: 'coding-agents',
      title: 'Coding agents',
      description: 'Teach Claude Code, Codex, Cursor and others to install and use emit-io.',
      from: ['README.md', 'Use It with a Coding Agent'],
    },
    {
      path: 'guides',
      title: 'Guides',
      description: 'Comparisons and complete setups, on the emit-io website.',
      from: ['README.md', 'Guides'],
    },
  ],
  Concepts: [
    {
      path: 'concepts/names',
      title: 'Names',
      description: 'One format for logs and events: snake_case in English, such as user_logged.',
      from: ['README.md', 'Names'],
    },
    {
      path: 'concepts/typed-events',
      title: 'Typed events',
      description:
        'Declare the names and properties of your events once, and TypeScript checks every call.',
      from: ['README.md', 'Type-Safe Events'],
    },
    {
      path: 'concepts/request-entries',
      title: 'One entry per request',
      description:
        'Collect what a request learned in one searchable entry, with errors that explain themselves.',
      from: ['README.md', 'One Entry per Request'],
    },
    {
      path: 'concepts/context',
      title: 'Child loggers and context',
      description: 'Add a request id or a trace id to every log entry without passing it around.',
      from: ['README.md', 'Child Loggers + ALS Context'],
    },
    {
      path: 'concepts/plugins',
      title: 'Plugins and masking',
      description: 'Hide secrets, sample, limit and change entries before they are sent.',
      from: ['README.md', 'Plugins'],
    },
    {
      path: 'concepts/consent',
      title: 'Consent',
      description: 'Send no product event and no error to a provider until the person agrees.',
      from: ['README.md', 'Consent Gate'],
    },
    {
      path: 'concepts/audit',
      title: 'Audit records',
      description:
        'Record who did what, in a trail that shows when a record was changed or is missing.',
      from: ['README.md', 'Audit'],
    },
    {
      path: 'concepts/circuit-breaker',
      title: 'Circuit breaker',
      description: 'Stop calling a provider that keeps failing, and try again later.',
      from: ['README.md', 'Circuit Breaker'],
    },
  ],
  Frameworks: [
    ['nextjs', 'next', 'Next.js', 'Log requests, route handlers and server errors in Next.js.'],
    ['nestjs', 'nestjs', 'NestJS', 'A NestJS module with request context and error capture.'],
    [
      'express',
      'express',
      'Express',
      'Express middleware with a request id and a logger per request.',
    ],
    [
      'fastify',
      'fastify',
      'Fastify',
      'A Fastify plugin with a request id and a logger per request.',
    ],
    ['hono', 'hono', 'Hono', 'Hono middleware for Workers, Bun, Deno and Node.js.'],
    [
      'web',
      'web',
      'SvelteKit, Nuxt, Astro and others',
      'SvelteKit, Nuxt, Nitro, Elysia, React Router, TanStack Start and Astro.',
    ],
    ['react', 'react', 'React', 'Hooks and a provider for React.'],
    [
      'react-native',
      'react-native',
      'React Native',
      'Hooks, screens and app state for React Native and Expo.',
    ],
  ].map(([path, name, title, description]) => ({
    path: `frameworks/${path}`,
    title,
    description,
    from: [pkg(name)],
  })),
  'Where data goes': [
    {
      path: 'data/transports',
      title: 'Transports',
      description: 'Write logs to the console, to standard output or to an HTTP endpoint.',
      from: ['README.md', 'Transports'],
    },
    {
      path: 'data/destinations',
      title: 'Destinations',
      description:
        'PostHog, OpenPanel, Sentry, Axiom, Datadog, Grafana Loki, ClickHouse, Better Stack and files.',
      from: [pkg('destinations')],
    },
    {
      path: 'data/opentelemetry',
      title: 'OpenTelemetry',
      description: 'Send logs and events as OpenTelemetry logs and spans.',
      from: [pkg('otel')],
    },
    {
      path: 'data/ai',
      title: 'AI calls',
      description: 'Tokens, cost, tools and time of the AI SDK, Anthropic and OpenAI.',
      from: [pkg('ai')],
    },
  ],
  Reference: [
    {
      path: 'reference/core',
      title: 'Core API',
      description: 'The methods, transports, plugins and helpers of emit-io-core.',
      from: [pkg('core')],
    },
    {
      path: 'reference/codegen',
      title: 'Codegen',
      description: 'Define events in YAML, generate a typed tracker and find changes in CI.',
      from: [pkg('codegen')],
    },
    {
      path: 'reference/cli',
      title: 'Command line',
      description: 'Check a setup, read log files and verify audit trails.',
      from: [pkg('cli')],
    },
    {
      path: 'reference/examples',
      title: 'Examples',
      description: 'Complete apps that run, one for each integration.',
      from: ['README.md', 'Examples'],
    },
    {
      path: 'reference/benchmarks',
      title: 'Benchmarks',
      description: 'How fast emit-io is next to pino and winston.',
      from: ['README.md', 'Benchmarks'],
    },
    {
      path: 'reference/migrate-to-v5',
      title: 'Migrate to version 5',
      description: 'The names that emit-io writes changed to snake_case. How to find the old ones.',
      from: ['docs/MIGRATION_v4_to_v5.md'],
    },
    {
      path: 'reference/migrate-to-v4',
      title: 'Migrate to version 4',
      description: 'What was removed, what changed, and how to find it in your code.',
      from: ['docs/MIGRATION_v3_to_v4.md'],
    },
  ],
}

const config = {
  $schema: 'https://context7.com/schema/docs7.json',
  theme: 'mint',
  name: 'emit-io',
  description:
    'One typed API for logs, product events and errors, in Node.js, Cloudflare Workers, the browser and React Native.',
  colors: { primary: '#0a6672', light: '#b9ece5', dark: '#053c46' },
  logo: { light: '/logo/light.svg', dark: '/logo/dark.svg' },
  favicon: '/favicon.svg',
  navigation: {
    groups: Object.entries(groups).map(([group, pages]) => ({
      group,
      pages: pages.map((p) => p.path),
    })),
  },
  navbar: {
    links: [{ label: 'Website', href: site }],
    primary: { type: 'github', href: repo },
  },
  agentSetup: [
    {
      title: 'Copy skills command',
      description: 'Teaches your coding agent to install and use emit-io.',
      copy: 'npx skills add movibe/emit-io',
    },
    { title: 'See the setup for each agent', href: '/coding-agents' },
  ],
}

const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .trim()
    .replaceAll(' ', '-')

/** The lines of a file, each with its heading level. A `#` inside a code block is not a heading. */
function read(file) {
  let fenced = false
  return readFileSync(join(root, file), 'utf8')
    .split('\n')
    .map((text) => {
      if (text.startsWith('```')) fenced = !fenced
      const level = fenced ? 0 : (/^(#+) /.exec(text)?.[1].length ?? 0)
      return { text, level, heading: level ? text.slice(level + 1).trim() : undefined, fenced }
    })
}

const skipped = new Set(['License', 'Contributing', 'Table of Contents'])

/** The lines from the heading to the next one of the same level or above. */
function section(lines, heading, level) {
  const start = lines.findIndex((l) => l.level === level && l.heading === heading)
  if (start < 0) throw new Error(`No heading "${heading}"`)
  const length = lines.slice(start + 1).findIndex((l) => l.level && l.level <= level)
  return lines.slice(start, length < 0 ? undefined : start + 1 + length)
}

function body({ from: [file, ...sections], only }) {
  const lines = read(file)
  if (only) {
    const parent = section(lines, sections[0], 2)
    return only.flatMap((h) =>
      section(parent, h, 3).map((l) => ({ ...l, level: l.level && l.level - 1 })),
    )
  }
  if (sections.length > 1) return sections.flatMap((h) => section(lines, h, 2))
  // One section: its heading is the title of the page, so the ones below it go up
  if (sections.length) {
    return section(lines, sections[0], 2)
      .slice(1)
      .map((l) => ({ ...l, level: l.level && l.level - 1 }))
  }
  const dropped = new Set(
    [...skipped].flatMap((h) =>
      lines.some((l) => l.level === 2 && l.heading === h) ? section(lines, h, 2) : [],
    ),
  )
  return lines.filter((l) => l.level !== 1 && !dropped.has(l))
}

const pages = Object.values(groups)
  .flat()
  .map((page) => ({ ...page, lines: body(page) }))

/** Where a heading or a file of the repository is in the documentation. */
const targets = new Map()
const add = (key, value) => targets.has(key) || targets.set(key, value)
for (const {
  path,
  from: [file, ...sections],
  lines,
} of pages) {
  if (!sections.length) add(file, `/${path}`)
  if (sections.length === 1) add(`${file}#${slug(sections[0])}`, `/${path}`)
  for (const l of lines)
    if (l.level) add(`${file}#${slug(l.heading)}`, `/${path}#${slug(l.heading)}`)
}
// Sections of the README that have a whole page
for (const { path, from, title } of pages) {
  if (from.length === 1) add(`README.md#${slug(title)}`, `/${path}`)
}
add('README.md#ai', '/data/ai')

function link(url, file) {
  if (/^[a-z]+:/.test(url)) return url
  const [path, anchor] = url.split('#')
  let target = path ? relative(root, join(root, dirname(file), path)) : file
  if (path && existsSync(join(root, target, 'README.md')) && target.startsWith('packages/'))
    target += '/README.md'
  const found = targets.get(anchor ? `${target}#${anchor}` : target)
  if (found) return found
  if (!path || !existsSync(join(root, target))) throw new Error(`${file}: broken link ${url}`)
  const kind = statSync(join(root, target)).isDirectory() ? 'tree' : 'blob'
  return `${repo}/${kind}/main/${target}${anchor ? `#${anchor}` : ''}`
}

function render({ title, description, from: [file], lines }) {
  const text = lines
    .filter((l) => l.fenced || l.text !== '---')
    .map((l) => {
      if (l.level) return `${'#'.repeat(l.level)} ${l.heading}`
      if (l.fenced) return l.text
      return l.text.replace(/\]\(([^)\s]+)\)/g, (_, url) => `](${link(url, file)})`)
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\n---\n\n{/* Written by scripts/docs7.mjs from ${file}. Edit that file. */}\n\n${text}\n`
}

const files = new Map([
  ['docs.json', `${JSON.stringify(config, null, 2)}\n`],
  ['logo/light.svg', readFileSync(join(root, 'assets/logo.svg'), 'utf8')],
  ['logo/dark.svg', readFileSync(join(root, 'assets/logo-dark.svg'), 'utf8')],
  ['favicon.svg', readFileSync(join(root, 'site/public/favicon.svg'), 'utf8')],
  ...pages.map((page) => [`${page.path}.mdx`, render(page)]),
])

if (process.argv.includes('--check')) {
  const current = existsSync(out)
    ? readdirSync(out, { recursive: true }).filter((f) => statSync(join(out, f)).isFile())
    : []
  const wrong = [...new Set([...files.keys(), ...current])].filter(
    (f) =>
      !files.has(f) || !current.includes(f) || readFileSync(join(out, f), 'utf8') !== files.get(f),
  )
  if (wrong.length) {
    console.error(`docs7/ is out of date. Run "bun run docs7" and commit it:\n${wrong.join('\n')}`)
    process.exit(1)
  }
} else {
  rmSync(out, { recursive: true, force: true })
  for (const [file, content] of files) {
    mkdirSync(dirname(join(out, file)), { recursive: true })
    writeFileSync(join(out, file), content)
  }
}
console.log(`docs7: ${pages.length} pages`)
