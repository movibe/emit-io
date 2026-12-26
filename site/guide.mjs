/** Renders a guide of guides.mjs as a page and as Markdown. */
import { guides, labels } from './guides.mjs'
import {
  code,
  escapeHtml,
  head,
  install,
  mark,
  pre,
  repo,
  schemeButton,
  snippet,
} from './layout.mjs'

export const guidePath = (t, slug) => `${t.path}guides/${slug}/`

/** `code`, **bold** and [links](url). A link to guide:<slug> goes to that guide in the same language. */
const inline = (text, link) =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => `<a href="${link(url)}">${label}</a>`)

/** Keeps the name in one line: browsers may break at its hyphen. */
const whole = (html) => html.replaceAll('emit-io', '<span class="name">emit-io</span>')

const cell = (tag, html, scope) =>
  html ? `<${tag}${scope ? ` scope="${scope}"` : ''}>${html}</${tag}>` : '<td></td>'

function block(item, link) {
  if (item.h2) return `<h2>${whole(inline(item.h2, link))}</h2>`
  if (item.p) return `<p>${inline(item.p, link)}</p>`
  if (item.ul) return `<ul>${item.ul.map((text) => `<li>${inline(text, link)}</li>`).join('')}</ul>`
  if (item.sh) return pre(escapeHtml(item.sh), 'Terminal')
  if (item.code) return code(item.code)
  const [titles, ...rows] = item.table.map((row) => row.map((text) => inline(text, link)))
  const body = rows.map(
    ([name, ...values]) =>
      `<tr>${cell('th', name, 'row')}${values.map((value, i) => `<td data-label="${titles[i + 1].replace(/<[^>]+>/g, '')}">${value}</td>`).join('')}</tr>`,
  )
  return `<table><thead><tr>${titles.map((title) => cell('th', title, 'col')).join('')}</tr></thead><tbody>${body.join('')}</tbody></table>`
}

function markdownBlock(item, link) {
  const links = (text) => text.replace(/\]\(([^)]+)\)/g, (_, url) => `](${link(url)})`)
  if (item.h2) return `## ${item.h2}`
  if (item.p) return links(item.p)
  if (item.ul) return item.ul.map((text) => `- ${links(text)}`).join('\n')
  if (item.sh) return `\`\`\`bash\n${item.sh}\n\`\`\``
  if (item.code)
    return `\`\`\`${item.code.endsWith('x') ? 'tsx' : 'ts'}\n${snippet(item.code)}\n\`\`\``
  const [titles, ...rows] = item.table
  const line = (cells) => `| ${cells.map(links).join(' | ')} |`
  return [line(titles), `|${titles.map(() => '---|').join('')}`, ...rows.map(line)].join('\n')
}

export function guideMarkdown(guide, t, { site }) {
  const { title, description, blocks } = guide[t.path ? 'pt' : 'en']
  const link = (url) =>
    url.startsWith('guide:') ? `${site}${guidePath(t, url.slice(6))}index.md` : url
  return `${[`# ${title}`, `> ${description}`, ...blocks.map((item) => markdownBlock(item, link))].join('\n\n')}\n`
}

export function guidePage(guide, t, { site, pages, version }) {
  const lang = t.path ? 'pt' : 'en'
  const { title, description, blocks } = guide[lang]
  const text = labels[lang]
  const base = t.path ? '../../../' : '../../'
  const other = pages.find((p) => p !== t)
  const link = (url) => (url.startsWith('guide:') ? `../${url.slice(6)}/` : url)

  return `${head({
    lang: t.lang,
    locale: t.locale,
    title: `${title} | emit-io`,
    description,
    path: guidePath(t, guide.slug),
    paths: pages.map((p) => ({ lang: p.lang, path: guidePath(p, guide.slug) })),
    base,
    site,
    type: 'article',
  })}
<link rel="alternate" type="text/markdown" href="index.md">
</head>
<body class="guide">
<a class="skip" href="#content">${t.skip}</a>
<header>
<div class="top">
<a class="brand" href="../../" aria-label="emit-io">${mark}<span>emit-io</span></a>
<nav aria-label="${t.nav.label}">
<a href="${repo}#quick-start">${t.nav.docs}</a>
<a class="extra" href="${repo}">GitHub</a>
<a class="lang" href="${base}${guidePath(other, guide.slug)}" lang="${t.other.lang}" hreflang="${t.other.lang}">${t.other.label}</a>
</nav>
<div class="display with-js" role="group" aria-label="${t.display.label}">
${schemeButton(t.display)}
</div>
</div>
</header>
<main id="content">
<article>
<h1>${whole(title)}</h1>
${blocks.map((item) => block(item, link)).join('\n')}
<p class="limit">${text.updated.replace('{version}', version)} <a href="index.md">${text.markdown}</a></p>
</article>
</main>
<footer>
<nav class="guides" aria-label="${text.others}">
<h2>${text.others}</h2>
${guideList(t, guide.slug, '../')}
</nav>
<p class="legal"><code>${install}</code></p>
<p class="legal">${t.footer}</p>
</footer>
</body>
</html>
`
}

/** Links to the guides, but for the one that is open. */
export const guideList = (t, open, base) =>
  `<ul>${guides
    .filter((guide) => guide.slug !== open)
    .map(
      (guide) =>
        `<li><a href="${base}${guide.slug}/">${guide[t.path ? 'pt' : 'en'].title}</a></li>`,
    )
    .join('')}</ul>`
