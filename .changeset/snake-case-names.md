---
"emit-io-core": major
"emit-io-ai": major
"emit-io-cli": major
"emit-io-codegen": major
"emit-io-express": major
"emit-io-fastify": major
"emit-io-hono": major
"emit-io-nestjs": major
"emit-io-next": major
"emit-io-react": major
"emit-io-react-native": major
"emit-io-web": major
---

One format for the names of logs and events: `snake_case` in English, such as `user_logged`.

- **Breaking:** the names emit-io writes changed, such as `request-complete` to `request_complete` and `app-open` to `app_open`. The log entry of `captureError('checkout', 'payment', ...)` is now `checkout_payment` instead of `[checkout] payment`, with `feature` in its context. Update dashboards, alerts and searches that use them: see [the migration guide](https://github.com/movibe/emit-io/blob/main/docs/MIGRATION_v4_to_v5.md).
- The names you pass are sent as they are.
- `emit-io doctor` lists the names in another format, and the old names of emit-io, as warnings.
- `emit-io-codegen` warns about event names in another format. `--strict-names` makes it fail.
- `toSnakeCase()` in `emit-io-core`.
