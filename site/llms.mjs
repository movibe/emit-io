/** The site for coding agents: llms.txt lists the documentation and llms-full.txt has all of it. */
import { readFileSync } from 'node:fs'
import { guideMarkdown, guidePath } from './guide.mjs'
import { guides } from './guides.mjs'

const repo = 'https://github.com/movibe/emit-io'
const raw = 'https://raw.githubusercontent.com/movibe/emit-io/main'
const root = new URL('../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')

const packages = [
  'core',
  'destinations',
  'ai',
  'next',
  'react',
  'react-native',
  'express',
  'fastify',
  'hono',
  'nestjs',
  'web',
  'otel',
  'cli',
  'codegen',
].map((dir) => ({ dir, ...JSON.parse(read(`packages/${dir}/package.json`)) }))

export const { version } = packages[0]

const intro = `# emit-io

> TypeScript library with one typed API for logs, product events and errors. It runs in Node.js 22 or later, Cloudflare Workers, the browser and React Native, and sends to tools such as PostHog, OpenPanel, Sentry, Axiom, Datadog, Grafana Loki and ClickHouse. MIT license, current version ${version}.

The main package on npm is \`emit-io-core\`. It is not related to emit.io or to the Rust library emit.

- It fits when the same code sends logs and also product events or errors, or runs on more than one runtime.
- For logs only in Node with the highest speed, pino is the better choice.
- emit-io has no storage and no dashboards of its own.
- \`emit.error()\` only writes a log. \`emit.captureError()\` also reaches error trackers such as Sentry.
`

export const llms = (en, site) => `${intro}
## Guides

${guides.map((guide) => `- [${guide.en.title}](${site}${guidePath(en, guide.slug)}index.md): ${guide.en.description}`).join('\n')}

## Packages

${packages.map(({ dir, name, description }) => `- [${name}](${raw}/packages/${dir}/README.md): ${description}`).join('\n')}

## Optional

- [All the documentation in one file](${site}llms-full.txt)
- [Examples](${repo}/tree/main/examples): runnable code for each framework
- [Migration from version 4 to 5](${raw}/docs/MIGRATION_v4_to_v5.md)
- [Migration from version 3 to 4](${raw}/docs/MIGRATION_v3_to_v4.md)
- [Benchmarks against pino and winston](${raw}/BENCHMARKS.md)
`

/** Links of a README that are relative to its package, made absolute. */
const absolute = (text, dir) =>
  text.replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, path) => {
    const { pathname } = new URL(path, `https://x/packages/${dir}/`)
    // GitHub has files under blob and directories under tree
    const kind = /\.\w+$/.test(pathname) ? 'blob' : 'tree'
    return `](${repo}/${kind}/main${pathname}${path.includes('#') ? `#${path.split('#')[1]}` : ''})`
  })

export const llmsFull = (en, site) =>
  `${intro}\n${[
    ...guides.map((guide) => guideMarkdown(guide, en, { site })),
    ...packages.map(({ dir }) => absolute(read(`packages/${dir}/README.md`), dir)),
  ]
    .map((text) => text.trim())
    .join('\n\n---\n\n')}\n`
