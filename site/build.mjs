/** Writes the site to site/dist: one page per language and the files in public/. No dependencies. */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { pages } from './copy.mjs'
import { page } from './page.mjs'

const site = process.env.SITE_URL ?? 'https://movibe.github.io/emit-io/'
const dist = new URL('./dist/', import.meta.url)

rmSync(dist, { recursive: true, force: true })
cpSync(new URL('./public/', import.meta.url), dist, { recursive: true })
for (const t of pages) {
  const dir = new URL(t.path, dist)
  mkdirSync(dir, { recursive: true })
  writeFileSync(new URL('index.html', dir), page(t, { site, pages }))
}
console.log(`Built ${pages.length} pages in site/dist`)
