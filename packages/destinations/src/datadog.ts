import { HTTPTransport, type LogEntry } from 'emit-io-core'
import { type DeliveryOptions, levelName, serializeEach } from './http.js'

export type DatadogTransportOptions = DeliveryOptions & {
  apiKey: string
  /** The site of your account, e.g. `datadoghq.eu` (default `datadoghq.com`) */
  site?: string
  service?: string
  /** E.g. `{ env: 'production', version: '1.2.0' }` */
  tags?: Record<string, string>
}

/** `message`, `status`, `service`, `error.kind`... are names that Datadog gives a meaning to. */
function toLog(entry: LogEntry, common: Record<string, unknown>) {
  const { error } = entry
  return {
    ...common,
    message: entry.message,
    status: levelName(entry),
    timestamp: entry.timestamp,
    context: entry.context,
    error: error && {
      kind: error.name,
      message: error.message,
      stack: error.stack,
      details: error,
    },
  }
}

/** Sends logs to [Datadog](https://www.datadoghq.com). */
export class DatadogTransport extends HTTPTransport {
  constructor({
    apiKey,
    site = 'datadoghq.com',
    service,
    tags,
    ...delivery
  }: DatadogTransportOptions) {
    const ddtags = tags && Object.entries(tags).map(([key, value]) => `${key}:${value}`)
    const common = { ddsource: 'nodejs', service, ddtags: ddtags?.join(',') }
    super({
      name: 'datadog',
      ...delivery,
      url: `https://http-intake.logs.${site}/api/v2/logs`,
      headers: { 'dd-api-key': apiKey },
      serializer: (entries) => `[${serializeEach(entries, (entry) => toLog(entry, common))}]`,
    })
  }
}
