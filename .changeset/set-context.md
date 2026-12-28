---
"emit-io-core": minor
"emit-io-destinations": minor
"emit-io-cli": patch
---

- `emit.setContext({ userId, sessionId, deviceId })` adds fields to every log, event, screen and error of a browser or an app, until `emit.reset()`. On a server keep using `runWithContext()`.
- `PostHogProvider` on a server has the option `sessionId`, which connects its events to the session in the browser.
- `emit-io doctor` also finds the names used by a child of a child logger, in any order of files.
