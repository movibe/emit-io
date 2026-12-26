/** Writes the site to site/dist: the landing page and the guides per language, and the files in public/. No dependencies. */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { pages } from './copy.mjs'
import { guideMarkdown, guidePage, guidePath } from './guide.mjs'
import { guides } from './guides.mjs'
import { llms, llmsFull, version } from './llms.mjs'
import { page } from './page.mjs'

const site = process.env.SITE_URL ?? 'https://movibe.github.io/emit-io/'
const dist = new URL('./dist/', import.meta.url)
const write = (path, text) => {
  const file = new URL(path, dist)
  mkdirSync(new URL('./', file), { recursive: true })
  writeFileSync(file, text)
}

rmSync(dist, { recursive: true, force: true })
cpSync(new URL('./public/', import.meta.url), dist, { recursive: true })
for (const t of pages) {
  write(`${t.path}index.html`, page(t, { site, pages }))
  for (const guide of guides) {
    const path = guidePath(t, guide.slug)
    write(`${path}index.html`, guidePage(guide, t, { site, pages, version }))
    write(`${path}index.md`, guideMarkdown(guide, t, { site }))
  }
}

/** Every address with its versions in the other languages. */
const groups = [
  pages.map((t) => [t.lang, t.path]),
  ...guides.map(({ slug }) => pages.map((t) => [t.lang, guidePath(t, slug)])),
]
const urls = groups.flatMap((group) => {
  const links = group
    .map(([lang, path]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${site}${path}"/>`)
    .join('')
  return group.map(([, path]) => `<url><loc>${site}${path}</loc>${links}</url>`)
})
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`,
)
write('llms.txt', llms(pages[0], site))
write('llms-full.txt', llmsFull(pages[0], site))
console.log(`Built ${urls.length} pages in site/dist`)
