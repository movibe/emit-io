# Migrating to version 5

Version 5 has one format for names: `snake_case` in English, such as `user_logged`. The API is the same. What changes are the names that emit-io itself writes, so check the dashboards, alerts and saved searches that use them.

Upgrade every `emit-io-*` package to 5.0.0 together, then run `npx emit-io-cli doctor`. It lists the old names that are still in your code.

## Renamed

| Version 4 | Version 5 | Written by |
|---|---|---|
| `request-start`, `request-complete`, `request-failed`, `request-aborted` | `request_start`, `request_complete`, `request_failed`, `request_aborted` | Every server adapter and `instrumentFetch` |
| `route-handled`, `route-failed` | `route_handled`, `route_failed` | `instrumentRoute` in `emit-io-next` |
| `ai-complete`, `ai-failed`, `ai-aborted` | `ai_complete`, `ai_failed`, `ai_aborted` | `emit-io-ai` |
| `app-open` | `app_open` | `emit.init()` |
| `app-foreground`, `app-background` | `app_foreground`, `app_background` | `emit-io-react-native` |
| `form-submit-start`, `form-submit-complete` | `form_submit_start`, `form_submit_complete` | `useFormAnalytics` in `emit-io-react` |
| `[checkout] payment` | `checkout_payment` | The log entry of `captureError()` and `logFeature()` |

The entries of `captureError()` and `logFeature()` now also have the `feature` in their context, so you can filter by it. Providers such as PostHog and Sentry still receive the feature and the name as you passed them.

`app_open`, `app_foreground`, `app_background` and the form events go to your analytics tool. There the old and the new name are two events: include both in charts that cover the time before the upgrade.

In log searches, accept both names until the old entries expire:

```
message in ('request-failed', 'request_failed')
```

## Your own names

emit-io does not change the names you pass to `info()`, `event()` and the other methods, so nothing breaks if you keep them. For new ones use `snake_case`. `doctor` and `emit-io-codegen` point out the names in another format, as warnings. See [Names](../README.md#names).
