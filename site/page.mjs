import { readdirSync, readFileSync } from 'node:fs'
import { destinations, narrow, octopus, wide } from './octopus.mjs'

const repo = 'https://github.com/movibe/emit-io'
const install = 'npm install emit-io-core'
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
/** The logo with the colors of the chosen species, which the stylesheet sets. */
const mark = read('./public/mark.svg')
  .replace('<svg ', '<svg class="mark" aria-hidden="true" ')
  .replace('fill="#f2705c"', 'class="skin"')
  .replace('stroke="#f2705c"', 'class="limbs"')
  .replace('fill="#a9f5e4"', 'class="lights"')

/** The logos of site/icons, once per page, for <use>. */
const symbol = (file) => {
  const [, viewBox, shapes] = read(`./icons/${file}`).match(
    /viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/,
  )
  return `<symbol id="i-${file.slice(0, -4)}" viewBox="${viewBox}">${shapes}</symbol>`
}
const sprite = `<svg class="sprite" aria-hidden="true">${readdirSync(
  new URL('./icons/', import.meta.url),
)
  .filter((file) => file.endsWith('.svg'))
  .map(symbol)
  .join('')}</svg>`
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`

const colors = ['glow', 'blue-ringed', 'dumbo', 'glass']
const tools = [
  ['axiom', 'Axiom'],
  ['betterstack', 'Better Stack'],
  ['datadog', 'Datadog'],
  ['grafana', 'Grafana Loki'],
  ['clickhouse', 'ClickHouse'],
  ['sentry', 'Sentry'],
  ['posthog', 'PostHog'],
  ['openpanel', 'OpenPanel'],
  ['opentelemetry', 'OpenTelemetry'],
]

/** Runs before the page is painted: marks that scripts work and restores the choices of the visitor. */
const restore = `(function (root) {
root.classList.add('js')
try {
var color = localStorage.getItem('emit-io-color')
if (${JSON.stringify(colors)}.indexOf(color) > 0) root.dataset.color = color
if (localStorage.getItem('emit-io-scheme') === 'light') root.dataset.scheme = 'light'
} catch (e) {}
})(document.documentElement)`

/** Specks that sink through the water. The pattern is 480 high, as far as the animation moves it. */
const snow = [
  [640, 26],
  [820, 14],
]
  .map(([width, count], layer) => {
    const specks = Array.from({ length: count }, (_, i) => {
      // Steps of the golden ratio spread the specks evenly without rows
      const x = Math.round(((i * 0.618034 + layer * 0.3) % 1) * (width - 12)) + 6
      const y = Math.round(((i * 0.754878 + layer * 0.5) % 1) * 468) + 6
      return `<circle cx="${x}" cy="${y}" r="${[0.9, 1.6, 1.1, 2.3][i % 4] + layer * 0.5}"/>`
    })
    return `<svg><defs><pattern id="snow-${layer}" width="${width}" height="480" patternUnits="userSpaceOnUse">${specks.join('')}</pattern></defs><rect width="100%" height="100%" fill="url(#snow-${layer})"/></svg>`
  })
  .join('')

/** Pigment cells, large at the hero and small at the page: the edge between the two. */
const cells = (id) => {
  const dots = [18, 13.5, 10, 7, 4.2, 2].flatMap((r, row) => {
    const y = row * 20
    return row % 2 ? [0, 28].map((x) => [x, y, r]) : [[14, y, r]]
  })
  return `<svg class="cells" aria-hidden="true"><defs><pattern id="${id}" width="28" height="120" patternUnits="userSpaceOnUse"><rect width="28" height="11"/>${dots.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</pattern></defs><rect width="100%" height="120" fill="url(#${id})"/></svg>`
}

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
    ([name, , logo], i) =>
      `<button type="button" role="tab" id="${id}-${i}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ''}>${logo ? icon(logo) : ''}${name}</button>`,
  )
  const panels = items.map(
    ([name, html], i) =>
      `<div role="tabpanel" aria-labelledby="${id}-${i}"${i ? '' : ' class="open"'}><h3 class="without-js">${name}</h3>${html}</div>`,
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
  const list = `${destinations.logs.slice(0, -1).join(', ')} ${t.and} ${destinations.logs.at(-1)}`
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
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#4a0e20">
<script>${restore}</script>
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
${sprite}
<a class="skip" href="#content">${t.skip}</a>
<header>
<div class="top">
<a class="brand" href="./" aria-label="emit-io">${mark}<span>emit-io</span></a>
<nav aria-label="${t.nav.label}">
<a href="${repo}#quick-start">${t.nav.docs}</a>
<a class="extra" href="${repo}">GitHub</a>
<a class="extra" href="https://www.npmjs.com/package/emit-io-core">npm</a>
<a class="lang" href="${base}${other.path || './'}" lang="${t.other.lang}" hreflang="${t.other.lang}">${t.other.label}</a>
</nav>
<div class="display with-js" role="group" aria-label="${t.display.label}">
<button type="button" id="scheme"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1Z"/><g class="sun"><circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8"/></g></svg><span class="hidden sun">${t.display.light}</span><span class="hidden moon">${t.display.dark}</span></button>
<button type="button" id="motion" aria-label="${t.display.pause}" data-other="${t.display.play}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="pause" d="M7 4.5v15M17 4.5v15"/><path class="play" d="M7 4.5v15l12-7.5Z"/></svg></button>
</div>
</div>
</header>
<main id="content">
<div class="hero">
<div class="snow" aria-hidden="true">${snow}</div>
<div class="opening">
<h1>${t.heading}</h1>
<div class="lead">
<p>${t.intro}</p>
<div class="install">
<code id="install">${install}</code>
<button class="with-js" type="button" command="--copy" commandfor="install" aria-label="${t.copy.name}" data-done="${t.copy.done}" data-failed="${t.copy.failed}">${t.copy.action}</button>
<span class="tip" role="status"></span>
</div>
<a href="${repo}">${t.source}</a>
</div>
</div>
<form class="demo" data-and="${t.and}" data-goes="${t.demo.goes}" data-denied="${t.demo.notes.denied}">
<fieldset class="with-js">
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
<label class="consent with-js"><input type="checkbox" name="consent" checked> ${t.demo.consent}</label>
</div>
</form>
<fieldset class="colors with-js">
<legend>${t.colors.legend}</legend>
<div>
${colors.map((color, i) => `<label data-color="${color}"><input type="radio" name="color" value="${color}"${i ? '' : ' checked'}><span>${mark}${t.colors.names[i]}</span></label>`).join('\n')}
</div>
</fieldset>
</div>
${cells('cells-top')}

<div class="sections">
<div class="spine" aria-hidden="true"><i></i></div>
<section class="split">
<div>
${text(t.setup.heading, t.setup.body)}
<div class="tools">
<h3>${t.setup.tools}</h3>
<ul>${tools.map(([id, name], i) => `<li style="--i:${i}">${icon(id)}${name}</li>`).join('')}</ul>
</div>
</div>
${code('setup.ts')}
</section>

<section class="split">
${text(t.frameworks.heading, t.frameworks.body)}
${tabs('framework', t.frameworks.tabs, [
  ['Express', code('express.ts'), 'express'],
  ['NestJS', code('nestjs.ts'), 'nestjs'],
  ['Next.js', code('nextjs.ts'), 'nextdotjs'],
  ['Fastify', code('fastify.ts'), 'fastify'],
  ['Hono', code('hono.ts'), 'hono'],
  ['SvelteKit', code('sveltekit.ts'), 'svelte'],
  ['Nuxt', code('nuxt.ts'), 'nuxt'],
  ['React Native', code('react-native.tsx'), 'react'],
  ['Workers', code('fetch.ts'), 'cloudflareworkers'],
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
<div><h3>${t.secrets.after}</h3>${pre(highlight(masked).replace(/<span class="string">('[^']*[*[][^']*')<\/span>/g, '<mark class="ink">$1</mark>'), t.secrets.after)}</div>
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
  ['AI SDK', code('ai-sdk.ts'), 'vercel'],
  ['Anthropic', code('ai-anthropic.ts'), 'anthropic'],
  ['OpenAI', code('ai-openai.ts'), 'openai'],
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
<button class="with-js" type="button" id="tamper" data-restore="${t.audit.restore}">${t.audit.change}</button>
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

${cells('cells-bottom')}
<footer>
<div class="start">
${mark}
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
