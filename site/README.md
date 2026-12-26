# Site

The landing page, in English (`/`) and Portuguese (`/pt/`): https://movibe.github.io/emit-io/

```bash
bun run site                        # writes site/dist
python3 -m http.server -d site/dist # http://localhost:8000
```

- `copy.mjs`: the texts of both languages. Change them together.
- `page.mjs`: the page. `octopus.mjs`: the drawing of the hero.
- `snippets/`: the code on the page. `bun run check:examples` type-checks it, so it cannot go out of date in silence.
- `public/`: styles, script, fonts and images, copied as they are.

`.github/workflows/site.yml` publishes it when `site/` changes on `main`. `SITE_URL` changes the public address used in the canonical links.
