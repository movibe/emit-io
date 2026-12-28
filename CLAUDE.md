# CLAUDE.md — emit-io

## Release rules (MANDATORY)

Every `feat/*` or `fix/*` branch MUST have a changeset before pushing:

```bash
bun run changeset    # select packages + patch/minor/major
git add .changeset/
git commit -m "chore: add changeset"
```

The lefthook pre-push hook blocks pushes without a changeset on these branches.
Skip only for non-release changes (docs, CI, typos): `git push --no-verify`

All 14 packages share one version (Changesets `fixed` group) — bumping one bumps all.

## Build

- `emit-io-core` and `emit-io-codegen`: `bun build` (single entry, works)
- All others: `esbuild --bundle` (barrel re-exports + Bun = broken 260B stubs)
- `emit-io-react-native`: uses `src/_bundle.ts` as entry (re-exports `src/index.ts`) and also emits unbundled CJS to `dist/native` for Metro
- `build:types` also writes the CommonJS declarations (`scripts/cjs-types.mjs`)
- After code changes: `bun run build` to regenerate dist/

## Tests

```bash
bun run test              # all tests
bun run test:coverage     # with coverage
bun run typecheck         # sources and test files of every package
bun run check:packages    # builds, packs and tests the packages as published
bun run check:examples    # type-checks, builds and bundles everything in examples/ and the code of the site
```

All packages use vitest. Run from repo root.

## Site

`site/` is the landing page, in English and Portuguese (`site/copy.mjs` has both; change them together).
`bun run site` writes `site/dist`. The code shown on it lives in `site/snippets/`.
The guides are in `site/guides.mjs`, also in both languages. `llms.txt`, `llms-full.txt` and `sitemap.xml` are generated.

## Documentation on Docs7

`docs7/` is generated from the READMEs and `docs/MIGRATION_*.md`: never edit it. After changing one of them, run `bun run docs7` and commit the result, or CI fails.
A new page goes in the list of `scripts/docs7.mjs`.

## For coding agents

`plugins/emit-io/skills/` has the public skills (Claude Code plugin and `npx skills add`): `emit-io` for the setup and `emit-io-investigate` for reading logs. Keep log reading and external links out of `emit-io`. `context7.json` has the rules of Context7.
When the public API changes, update the skills and `context7.json`, and raise `version` in `plugins/emit-io/.claude-plugin/plugin.json`. Check with `claude plugin validate plugins/emit-io --profile directory --strict`.

## Lint

```bash
bun run lint              # Biome across all packages
bun run format            # Biome format --write
```

## CI / GitHub Actions

- `LEFTHOOK=0` is set in release.yml — prevents git hooks from running during `changesets/action` git push
- GitHub Actions workflow permissions: `default_workflow_permissions: write` + `can_approve_pull_request_reviews: true` (repo setting, not in code)
- Release flow: push to main → changesets/action opens "Version Packages" PR → merge that PR → packages published

## Tag scheme

- Canonical format: **aggregate `vX.Y.Z`** (all 14 packages share one version)
- Tags + GitHub Releases created automatically by `release.yml` on every publish
- Do NOT create per-package tags (`emit-io-core@x.y.z`) manually — use aggregate only
- Local tag line: `v1.0.0` … `v1.0.6` (contiguous, matching npm)

## Key patterns

- Names of logs and events are in English `snake_case` (`user_logged`), also in docs, examples and the site. Renaming one that emit-io writes is a breaking change.
- `Transport` interface requires `close?()` — implement to clean up timers/sockets
- `EmitIoStrategy` is the main class
- `EventRegistry` module augmentation for type-safe events
- Use `createTestEmitter()` from `emit-io-core/test` in tests
