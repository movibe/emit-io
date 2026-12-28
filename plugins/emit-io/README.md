# emit-io plugin for Claude Code

A skill that teaches Claude Code to set up and use [emit-io](https://movibe.github.io/emit-io/): one typed API for logs, product events and errors in Node.js, Cloudflare Workers, the browser and React Native.

## Install

```bash
claude plugin marketplace add movibe/emit-io
claude plugin install emit-io@emit-io
```

For Codex, Cursor and other agents:

```bash
npx skills add movibe/emit-io
```

## Use

Ask in your own words, for example:

- "Add structured logging to this Next.js app"
- "Send purchases to PostHog and errors to Sentry"
- "Log how much each LLM call costs"
- "Connect login, logout and the cookie banner"
- "Put the user, the session and the device in every log"
- "Add a browser fingerprint to our fraud checks"
- "Find out why this checkout failed"
- "Move our logs from Datadog to Grafana"

The skill looks at your `package.json`, picks the packages, and says so when a simpler tool is enough.

It has instructions only: no hooks, no MCP server and no scripts. It sends nothing anywhere. What your app sends depends on the tools you connect to it.

## License

MIT
