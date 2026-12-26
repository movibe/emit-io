# Site

The landing page, in English (`/`) and Portuguese (`/pt/`): https://movibe.github.io/emit-io/

```bash
bun run site                        # writes site/dist
python3 -m http.server -d site/dist # http://localhost:8000
```

- `copy.mjs`: the texts of both languages. Change them together.
- `page.mjs`: the page. `octopus.mjs`: the drawing of the hero.
- `snippets/`: the code on the page. `bun run check:examples` type-checks it, so it cannot go out of date in silence.
- `icons/`: the logos of the tools, with their sources.
- `public/live.js`: the live dashboards. The build uses it too, for the first state. `world.mjs` is their map.
- `public/`: styles, scripts, fonts and images, copied as they are.

The page has four color versions, one per octopus species, dark by default. Each one is a `[data-color]` block of six colors at the top of `public/styles.css`; the rest is mixed from those. To add one, write the block and add its name to `colors` in `page.mjs` and to `colors.names` in `copy.mjs`.

`.github/workflows/site.yml` publishes it when `site/` changes on `main`. `SITE_URL` changes the public address used in the canonical links.
