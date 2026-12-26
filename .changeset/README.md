# Changesets

This monorepo uses [changesets](https://github.com/changesets/changesets) for versioning.

## Adding a changeset

```bash
bun run changeset
```

Follow prompts: select packages, pick semver bump, write summary.

## Versions

All packages are in one `fixed` group: any release gives every package the same version.

The adapters have `emit-io-core` as a peer dependency. By default Changesets turns every minor release of a peer dependency into a major release of its dependents; `onlyUpdatePeerDependentsWhenOutOfRange` limits that to releases that leave the peer range. `bun run version` then sets the range to `^<new version>`, so an adapter always asks for the core of its own release. Do not edit these ranges by hand.

## Release flow

1. PR with changeset(s) merged to main
2. GitHub Action creates a "Version Packages" PR
3. Merge that PR → automatic npm publish for all bumped packages
