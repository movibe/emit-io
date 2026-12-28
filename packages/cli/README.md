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
- names of logs and events that are not in English `snake_case`, such as `user_logged`, or that change with their values. It finds the loggers by the name of the variable they are created in, so it can also point at another library that uses the same one, and it cannot tell English from another language without accents. These are warnings.
- names that emit-io renamed in version 5, such as `request-complete`

`--json` prints the result for scripts. The exit code is 1 when something has to be fixed.

## logs

```bash
npx emit-io-cli logs                                  # the files of FileTransport in logs/
npx emit-io-cli logs -f --level warn                  # keep watching
npx emit-io-cli logs --since 2h --where requestId=abc
npx emit-io-cli logs --where gen_ai.request.model=my-model --json
node app.js | npx emit-io-cli logs -                  # the output of JSONTransport
```

`--where` can be repeated. It looks in the context, with paths such as `audit.actor.id`, and in the fields of the line: `msg=request_failed`, `level=ERROR`, `error.name=TypeError`. The value has to be equal; use `--grep` for a part of it. Lines that are not log entries are left out.

A log can hold text that somebody outside sent, also text written to give orders to an agent. `--no-text` prints only names, numbers, short ids and codes, and `[text]` in the place of the rest, such as messages of errors, paths, emails and stacks:

```bash
npx emit-io-cli logs --since 1h --level error --no-text
```

Let an agent start there and open the whole text of one request only when it needs to. The filters still look at the whole entry. This lowers the risk and does not remove it: a value of two words can also come from outside, and names of entries and fields may have four, because they come from your code. It is not a filter for personal data either: a first name or a phone number passes.

## audit verify

```bash
AUDIT_SECRET=... npx emit-io-cli audit verify audit/
```

Checks the records that `auditTrail()` sealed with that secret and lists the ones that were changed, or that come after missing ones. It cannot notice records removed from the end of a chain, or a whole chain: compare the number of records with another copy for that.

`--json` prints `{ records, chains, problems }`, each problem with its type and record. The exit code is 1 when there are problems.

## License

MIT
