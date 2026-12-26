import { HTTPTransport } from 'emit-io-core'
import { type DeliveryOptions, levelName, serializeEach } from './http.js'

export type BetterStackTransportOptions = DeliveryOptions & {
  /** The token of the source */
  sourceToken: string
  /** The ingesting host of the source, as `https://...` (default `https://in.logs.betterstack.com`) */
  url?: string
}

/** Sends logs to a [Better Stack](https://betterstack.com) source. */
export class BetterStackTransport extends HTTPTransport {
  constructor({
    sourceToken,
    url = 'https://in.logs.betterstack.com',
    ...delivery
  }: BetterStackTransportOptions) {
    super({
      name: 'better-stack',
      ...delivery,
      url,
      headers: { authorization: `Bearer ${sourceToken}` },
      serializer: (entries) =>
        `[${serializeEach(entries, (entry) => ({
          dt: entry.timestamp,
          level: levelName(entry),
          message: entry.message,
          context: entry.context,
          error: entry.error,
        }))}]`,
    })
  }
}
