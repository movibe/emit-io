import { HTTPTransport, type LogEntry } from 'emit-io-core'
import { basicAuth, type DeliveryOptions, levelName, serializeEach, trimSlash } from './http.js'

export type LokiTransportOptions = DeliveryOptions & {
  /** The server, e.g. `http://localhost:3100` */
  url: string
  /** Of every line, next to `level`. Few values each, e.g. `{ service: 'api' }`: Loki indexes them. */
  labels?: Record<string, string>
  /** Grafana Cloud: the user is the instance id and the password an access token */
  username?: string
  password?: string
  /** For a server with several tenants */
  tenantId?: string
}

function serialize(entries: LogEntry[], labels: Record<string, string>): string {
  const lines = serializeEach(entries, (entry) => ({
    message: entry.message,
    context: entry.context,
    error: entry.error,
  }))
  const streams = new Map<string, { stream: Record<string, string>; values: string[][] }>()
  entries.forEach((entry, i) => {
    const level = levelName(entry)
    const stream = streams.get(level) ?? { stream: { ...labels, level }, values: [] }
    streams.set(level, stream)
    // Nanoseconds
    stream.values.push([`${entry.timestamp.getTime()}000000`, lines[i]])
  })
  return JSON.stringify({ streams: [...streams.values()] })
}

/** Sends logs to [Grafana Loki](https://grafana.com/oss/loki/). Query the fields with `| json`. */
export class LokiTransport extends HTTPTransport {
  constructor({
    url,
    labels = { service_name: 'emit-io' },
    username,
    password,
    tenantId,
    ...delivery
  }: LokiTransportOptions) {
    super({
      name: 'loki',
      ...delivery,
      url: `${trimSlash(url)}/loki/api/v1/push`,
      headers: {
        ...(username !== undefined && { authorization: basicAuth(username, password ?? '') }),
        ...(tenantId !== undefined && { 'x-scope-orgid': tenantId }),
      },
      serializer: (entries) => serialize(entries, labels),
    })
  }
}
