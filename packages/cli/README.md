# emit-io-cli

Command line for [emit-io](https://github.com/movibe/emit-io). Runs without being installed: `npx emit-io-cli <command>`.

## doctor

```bash
npx emit-io-cli doctor
```

Looks for problems in the project without running or changing it:

- Node.js version, packages with different versions, `emit-io-core` installed more than once
- a framework or an AI SDK without its adapter
- Cloudflare Workers without `nodejs_compat`
- API removed in version 4, with file and line. TypeScript finds the uses in files that do not import an emit-io package.

`--json` prints the result for scripts. The exit code is 1 when something has to be fixed.

## logs

```bash
npx emit-io-cli logs                                  # the files of FileTransport in logs/
npx emit-io-cli logs -f --level warn                  # keep watching
npx emit-io-cli logs --since 2h --where requestId=abc
npx emit-io-cli logs --where gen_ai.request.model=my-model --json
node app.js | npx emit-io-cli logs -                  # the output of JSONTransport
```

`--where` can be repeated and accepts paths such as `audit.actor.id`. Lines that are not log entries are left out.

## audit verify

```bash
AUDIT_SECRET=... npx emit-io-cli audit verify audit/
```

Checks the records that `auditTrail()` sealed with that secret and lists the ones that were changed, or that come after missing ones. It cannot notice records removed from the end of a chain, or a whole chain: compare the number of records with another copy for that.

## License

MIT
