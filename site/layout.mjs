/** What the landing page and the guides share. */
import { readFileSync } from 'node:fs'

export const repo = 'https://github.com/movibe/emit-io'
export const install = 'npm install emit-io-core'
export const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
/** The logo with the colors of the theme, which the stylesheet sets. */
export const mark = read('./public/mark.svg')
  .replace('<svg ', '<svg class="mark" aria-hidden="true" ')
  .replace('fill="#b9ece5"', 'class="skin"')
  .replace('stroke="#b9ece5"', 'class="limbs"')
  .replace('fill="#ffb066"', 'class="lights"')

/** Runs before the page is painted: marks that scripts work and restores the theme the visitor chose. */
const restore = `(function (root) {
root.classList.add('js')
try {
if (localStorage.getItem('emit-io-scheme') === 'light') root.dataset.scheme = 'light'
} catch (e) {}
})(document.documentElement)`

/** From the doctype to the styles. `paths` are the versions of the page in each language. */
export const head = ({
  lang,
  locale,
  title,
  description,
  path,
  paths,
  base,
  site,
  type = 'website',
}) => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#053c46">
<script>${restore}</script>
<link rel="canonical" href="${site}${path}">
${paths.map((p) => `<link rel="alternate" hreflang="${p.lang}" href="${site}${p.path}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${site}${paths[0].path}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${site}${path}">
<meta property="og:locale" content="${locale.replace('-', '_')}">
<meta property="og:image" content="${site}og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="emit-io">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${base}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${base}fonts/aleo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}fonts/atkinson-next.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}styles.css">
<script src="${base}scheme.js" defer></script>`

export const schemeButton = (display) =>
  `<button type="button" id="scheme"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="moon" d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1Z"/><g class="sun"><circle cx="12" cy="12" r="4.6"/><path d="M12 1.8v2.6M12 19.6v2.6M1.8 12h2.6M19.6 12h2.6M4.8 4.8l1.8 1.8M17.4 17.4l1.8 1.8M4.8 19.2l1.8-1.8M17.4 6.6l1.8-1.8"/></g></svg><span class="hidden sun">${display.light}</span><span class="hidden moon">${display.dark}</span></button>`

export const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const tokens =
  /(?<comment>\/\/.*)|(?<key>"[^"\n]*"(?=:))|(?<string>'[^'\n]*'|"[^"\n]*")|(?<keyword>\b(?:import|from|export|default|const|class|new|async|await|function|return|if|throw|declare|module|interface|type|true|false|null)\b)|(?<number>\b\d+(?:\.\d+)?\b)/g

export const highlight = (code) => {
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
export const snippet = (name) => {
  const source = read(`./snippets/${name}`)
  const [, shown] = source.match(/\/\/ #region show\n([\s\S]*?)\/\/ #endregion/)
  return shown.replace(/^\s*\/\/ @ts-expect-error\n/gm, '').trimEnd()
}

export const pre = (html, label) =>
  `<pre tabindex="0" role="region" aria-label="${label}"><code>${html}</code></pre>`
export const code = (name) => pre(highlight(snippet(name)), name)
