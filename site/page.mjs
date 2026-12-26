import { readFileSync } from 'node:fs'
import { destinations, narrow, octopus, wide } from './octopus.mjs'

const repo = 'https://github.com/movibe/emit-io'
const install = 'npm install emit-io-core'
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const mark = read('./public/mark.svg').replace('<svg ', '<svg aria-hidden="true" ')

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const tokens =
  /(?<comment>\/\/.*)|(?<key>"[^"\n]*"(?=:))|(?<string>'[^'\n]*'|"[^"\n]*")|(?<keyword>\b(?:import|from|export|default|const|class|new|async|await|function|return|if|throw|declare|module|interface|type|true|false|null)\b)|(?<number>\b\d+(?:\.\d+)?\b)/g

const highlight = (code) => {
  let html = ''
  let last = 0
  for (const match of code.matchAll(tokens)) {
    const [kind] = Object.entries(match.groups).find(([, value]) => value !== undefined)
    html += `${escapeHtml(code.slice(last, match.index))}<span class="${kind}">${escapeHtml(match[0])}</span>`
    last = match.index + match[0].length
  }
  return html + escapeHtml(code.slice(last))
}

/** The part of a snippet between its region marks. scripts/check-examples.mjs type-checks the files. */
const snippet = (name) => {
  const source = read(`./snippets/${name}`)
  const [, shown] = source.match(/\/\/ #region show\n([\s\S]*?)\/\/ #endregion/)
  return shown.replace(/^\s*\/\/ @ts-expect-error\n/gm, '').trimEnd()
}

const pre = (html, label) =>
  `<pre tabindex="0" role="region" aria-label="${label}"><code>${html}</code></pre>`
const code = (name) => pre(highlight(snippet(name)), name)
const json = (value, label) => pre(highlight(JSON.stringify(value, null, 2)), label)

const tabs = (id, label, items) => {
  const buttons = items.map(
    ([name], i) =>
      `<button type="button" role="tab" id="${id}-${i}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${name}</button>`,
  )
  const panels = items.map(
    ([, html], i) =>
      `<div role="tabpanel" aria-labelledby="${id}-${i}"${i ? ' hidden' : ''}>${html}</div>`,
  )
  return `<div class="tabs"><div class="tablist" role="tablist" aria-label="${label}">${buttons.join('')}</div>${panels.join('')}</div>`
}

const text = (heading, body) =>
  `<div class="text"><h2>${heading}</h2>${[body]
    .flat()
    .map((p) => `<p>${p}</p>`)
    .join('')}</div>`

// What the library wrote for the two requests of snippets/request.ts, with a shorter request id
const context = {
  requestId: '3e818f0e',
  method: 'POST',
  path: '/checkout',
  user: { id: 'u_82', plan: 'pro' },
  cart: { items: 3, total: 149.9 },
}
const accepted = {
  level: 'INFO',
  msg: 'request-complete',
  context: { ...context, status: 201, durationMs: 92 },
}
const declined = {
  level: 'ERROR',
  msg: 'request-failed',
  context: { ...context, status: 402, durationMs: 87 },
  error: {
    message: 'Card declined',
    code: 'CARD_DECLINED',
    why: 'The bank refused the charge',
    fix: 'Ask for another card',
  },
}
const masked = `{
  email: 'a***@***.com',
  password: '[REDACTED]',
  card: '****4242',
  apiKey: '[REDACTED]',
  plan: 'pro'
}`

const records = [
  { action: 'member.role', actor: 'u_7', target: 'u_31', outcome: 'success', hash: '04e7681e' },
  { action: 'invoice.refund', actor: 'u_31', target: 'inv_1', outcome: 'denied', hash: 'f1c61d6f' },
  { action: 'invoice.refund', actor: 'u_7', target: 'inv_1', outcome: 'success', hash: '629ce51e' },
]
const intact = '✓ 3 records in 1 chains, intact'
const changed =
  '✗ 2026-12-26T10:43:54.969Z invoice.refund (aae8d5ab) was changed\n3 records in 1 chains, 1 problems'

const terminal = `<span class="prompt">npx emit-io-cli logs --level error --where user.id=u_82</span>
2026-12-26 10:44:16.304 ERROR request-failed requestId=3e818f0e method=POST path=/checkout user={ id: 'u_82', plan: 'pro' } status=402 durationMs=87 error=Card declined

<span class="prompt">npx emit-io-cli doctor</span>
✓ Node.js 24.15.1
✗ The emit-io packages have different versions: emit-io-core 3.0.0; emit-io-fastify 4.0.0
  → Install the latest version of all of them: from 4.0.0 on they are released together
✓ emit-io-fastify for fastify`

/** `base` is the way from this page to the root of the site; `site` is its public address. */
export function page(t, { site, pages }) {
  const base = t.path ? '../' : ''
  const other = pages.find((candidate) => candidate !== t)
  const number = new Intl.NumberFormat(t.locale)
  const cost = new Intl.NumberFormat(t.locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 5,
  })
  const [first] = t.demo.calls
  const list = new Intl.ListFormat(t.lists).format(destinations.logs)
  const alternates = pages.map(
    (p) => `<link rel="alternate" hreflang="${p.lang}" href="${site}${p.path}">`,
  )

  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${t.description}">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#4a0e20">
<link rel="canonical" href="${site}${t.path}">
${alternates.join('\n')}
<link rel="alternate" hreflang="x-default" href="${site}">
<meta property="og:type" content="website">
<meta property="og:title" content="${t.title}">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${site}${t.path}">
<meta property="og:locale" content="${t.locale.replace('-', '_')}">
<meta property="og:image" content="${site}og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="emit-io">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${base}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${base}fonts/aleo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}fonts/atkinson-next.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}styles.css">
<script src="${base}main.js" defer></script>
</head>
<body>
<a class="skip" href="#content">${t.skip}</a>
<header>
<div class="top">
<a class="brand" href="./" aria-label="emit-io">${mark}<span>emit-io</span></a>
<nav aria-label="${t.nav.label}">
<a href="${repo}#quick-start">${t.nav.docs}</a>
<a href="${repo}">GitHub</a>
<a class="npm" href="https://www.npmjs.com/package/emit-io-core">npm</a>
<a class="lang" href="${base}${other.path || './'}" lang="${t.other.lang}" hreflang="${t.other.lang}">${t.other.label}</a>
</nav>
</div>
</header>
<main id="content">
<div class="hero">
<div class="opening">
<h1>${t.heading}</h1>
<div class="lead">
<p>${t.intro}</p>
<div class="install">
<code id="install">${install}</code>
<button type="button" command="--copy" commandfor="install" aria-label="${t.copy.name}" data-done="${t.copy.done}" data-failed="${t.copy.failed}">${t.copy.action}</button>
<span class="tip" role="status"></span>
</div>
<a href="${repo}">${t.source}</a>
</div>
</div>
<form class="demo" data-lists="${t.lists}" data-goes="${t.demo.goes}" data-denied="${t.demo.notes.denied}">
<fieldset>
<legend>${t.demo.legend}</legend>
<div class="calls">
${t.demo.calls.map((call, i) => `<label><input type="radio" name="call" value="${call.id}" data-code="${escapeHtml(call.code).replaceAll('"', '&quot;')}" data-note="${t.demo.notes[call.id]}"${i ? '' : ' checked'}><span>${call.name}</span></label>`).join('\n')}
</div>
</fieldset>
<code class="call">${escapeHtml(first.code)}</code>
${octopus(wide)}
${octopus(narrow)}
<div class="result">
<output>${t.demo.goes.replace('{list}', list)} ${t.demo.notes.log}</output>
<label class="consent"><input type="checkbox" name="consent" checked> ${t.demo.consent}</label>
</div>
</form>
</div>

<div class="sections">
<section class="split">
${text(t.setup.heading, t.setup.body)}
${code('setup.ts')}
</section>

<section class="split">
${text(t.frameworks.heading, t.frameworks.body)}
${tabs('framework', t.frameworks.tabs, [
  ['Express', code('express.ts')],
  ['NestJS', code('nestjs.ts')],
  ['Next.js', code('nextjs.ts')],
  ['Fastify', code('fastify.ts')],
  ['Hono', code('hono.ts')],
  ['SvelteKit', code('sveltekit.ts')],
  ['Nuxt', code('nuxt.ts')],
  ['React Native', code('react-native.tsx')],
  ['Workers', code('fetch.ts')],
])}
</section>

<section class="wide-section">
${text(t.request.heading, t.request.body)}
<div class="pair">
${code('request.ts')}
${tabs('payment', t.request.tabs, [
  [t.request.declined, json(declined, t.request.declined)],
  [t.request.accepted, json(accepted, t.request.accepted)],
])}
</div>
</section>

<section class="wide-section">
${text(t.secrets.heading, t.secrets.body)}
<div class="pair">
<div><h3>${t.secrets.before}</h3>${code('private.ts')}</div>
<div><h3>${t.secrets.after}</h3>${pre(highlight(masked), t.secrets.after)}</div>
</div>
</section>

<section class="split">
<div class="text"><h2>${t.ai.heading}</h2><p>${t.ai.body}</p><p>${t.ai.privacy}</p></div>
<div>
<ol class="timeline" aria-label="${t.ai.timeline}">
<li style="--from:0;--for:310"><span class="bar"></span><span>${t.ai.first}</span><span>310 ms</span></li>
<li class="failed" style="--from:310;--for:47"><span class="bar"></span><span><code>${t.ai.tool}</code> ${t.ai.failed}</span><span>47 ms</span></li>
<li style="--from:357;--for:427"><span class="bar"></span><span>${t.ai.second}</span><span>427 ms</span></li>
</ol>
<dl class="facts">
<div><dt>${t.ai.facts.input}</dt><dd>${number.format(3950)}</dd></div>
<div><dt>${t.ai.facts.cached}</dt><dd>${number.format(1200)}</dd></div>
<div><dt>${t.ai.facts.output}</dt><dd>${number.format(308)}</dd></div>
<div><dt>${t.ai.facts.cost}</dt><dd>${cost.format(0.02205)}</dd></div>
</dl>
${tabs('ai', t.ai.tabs, [
  ['AI SDK', code('ai-sdk.ts')],
  ['Anthropic', code('ai-anthropic.ts')],
  ['OpenAI', code('ai-openai.ts')],
])}
</div>
</section>

<section class="split">
${text(t.typed.heading, t.typed.body)}
<div class="editor">
${pre(highlight(snippet('typed.ts')).replace("'purchse'", '<mark>$&</mark>'), 'typed.ts')}
<p class="problem"><code>Argument of type '"purchse"' is not assignable to parameter of type '"purchase"'.</code></p>
</div>
</section>

<section class="wide-section audit">
${text(t.audit.heading, t.audit.body)}
<ol class="chain" aria-label="${t.audit.records}">
${records.map((r) => `<li><code>${r.action}</code><span>${t.audit.by.replace('{actor}', r.actor).replace('{target}', r.target)}</span><strong>${r.outcome}</strong><code class="hash">${r.hash}</code></li>`).join('\n')}
</ol>
<div class="verify">
<button type="button" id="tamper" data-restore="${t.audit.restore}">${t.audit.change}</button>
<pre role="status" data-changed="${changed}"><span class="prompt">npx emit-io-cli audit verify audit/</span>
<span class="verdict">${intact}</span></pre>
</div>
<p class="limit">${t.audit.limit}</p>
</section>

<section class="wide-section">
${text(t.cli.heading, t.cli.body)}
${pre(terminal, 'emit-io-cli').replace('<pre ', '<pre class="terminal" ')}
</section>
</div>
</main>

<footer>
<div class="start">
<h2>${t.start.heading}</h2>
<p>${t.start.body}</p>
<code>${install}</code>
<p class="links"><a href="${repo}#quick-start">${t.start.guide}</a> <a href="${repo}/blob/main/docs/MIGRATION_v3_to_v4.md">${t.start.migrate}</a></p>
</div>
<p class="legal">${t.footer}</p>
</footer>
</body>
</html>
`
}
