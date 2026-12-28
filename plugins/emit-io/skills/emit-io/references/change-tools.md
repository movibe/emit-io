# Change from one tool to another

Read this when the user wants to move, for example from Datadog to Grafana Loki, or from another analytics tool to PostHog. The calls in the app stay the same: only the file that creates the emitter changes.

1. **List what depends on the old tool:** dashboards, alerts, saved searches, exports and who uses them. This is most of the work, and code does not move it.
2. **Send to both.** Add the new transport or provider next to the old one:

```typescript
import { EmitIoStrategy } from 'emit-io-core'
import { DatadogTransport, LokiTransport } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  transports: [
    new DatadogTransport({ apiKey: process.env.DD_API_KEY!, service: 'shop' }),
    new LokiTransport({ url: process.env.LOKI_URL!, labels: { service_name: 'shop' } }),
  ],
})
```

3. **Compare for a full cycle of the business**, at least a week. Count the same names per day in both, such as `request_failed` and `purchase`. Small differences are normal, because each tool drops late or repeated entries in its own way. Explain the big ones before you go on.
4. **Move the alerts, then make each one fire once** in the new tool.
5. **Remove the old one** in its own change, so that it can be undone. Ask the user first, and about the old data: how long it must be kept, and whether it has to be exported.

- Sending to both costs both for that time. Tell the user before you start.
- Do not rename events during the move, or no number will match.
- A tool that is not in `emit-io-destinations` needs a `Transport` for logs or an `AnalyticsProvider` for events. Both are small: read their types in `emit-io-core`.
