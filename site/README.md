# Site

The landing page, in English (`/`) and Portuguese (`/pt/`): https://movibe.github.io/emit-io/

```bash
bun run site                        # writes site/dist
python3 -m http.server -d site/dist # http://localhost:8000
```

- `copy.mjs`: the texts of both languages. Change them together.
- `page.mjs`: the page. `octopus.mjs`: the drawing of the hero.
- `guides.mjs`: the guides in both languages. `guide.mjs` turns each into a page and a Markdown file.
- `llms.mjs`: `llms.txt` and `llms-full.txt`, made from the READMEs of the packages, for coding agents.
- `layout.mjs`: what all the pages share.
- `snippets/`: the code on the page. `bun run check:examples` type-checks it, so it cannot go out of date in silence.
- `icons/`: the logos of the tools, with their sources.
- `public/live.js`: the live dashboards. The build uses it too, for the first state. `world.mjs` is their map.
- `public/`: styles, scripts, fonts and images, copied as they are.

The page has one color theme, dark by default and with a light version. Six colors at the top of `public/styles.css` set it; the rest is mixed from those.

`.github/workflows/site.yml` publishes it when `site/` or the README or `package.json` of a package changes on `main`. `SITE_URL` changes the public address used in the canonical links.
