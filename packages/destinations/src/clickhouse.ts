import { HTTPTransport, type LogEntry, safeStringify } from 'emit-io-core'
import { type DeliveryOptions, levelName, serializeRows, trimSlash } from './http.js'

export type ClickHouseTransportOptions = DeliveryOptions & {
  /** The HTTP interface, e.g. `http://localhost:8123` */
  url: string
  /** Default `logs`. See the README for its columns. */
  table?: string
  database?: string
  username?: string
  password?: string
  /** The columns of another table */
  toRow?: (entry: LogEntry) => Record<string, unknown>
}

const toJson = (value: unknown) => (value === undefined ? '' : safeStringify(value))

const toDefaultRow = (entry: LogEntry): Record<string, unknown> => ({
  // The text format of DateTime64, in UTC
  timestamp: entry.timestamp.toISOString().replace('T', ' ').replace('Z', ''),
  level: levelName(entry),
  message: entry.message,
  context: toJson(entry.context),
  error: toJson(entry.error),
})

/** Inserts logs into a [ClickHouse](https://clickhouse.com) table over HTTP. */
export class ClickHouseTransport extends HTTPTransport {
  constructor({
    url,
    table = 'logs',
    database = 'default',
    username = 'default',
    password = '',
    toRow = toDefaultRow,
    ...delivery
  }: ClickHouseTransportOptions) {
    const params = new URLSearchParams({
      database,
      query: `INSERT INTO ${table} FORMAT JSONEachRow`,
      // The server groups small inserts, and still answers only after the data is stored
      async_insert: '1',
      wait_for_async_insert: '1',
    })
    super({
      name: 'clickhouse',
      ...delivery,
      url: `${trimSlash(url)}/?${params}`,
      headers: { 'x-clickhouse-user': username, 'x-clickhouse-key': password },
      serializer: (entries) => serializeRows(entries, toRow, delivery.onError).join('\n'),
    })
  }
}
