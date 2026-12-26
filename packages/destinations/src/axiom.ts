import { HTTPTransport } from 'emit-io-core'
import { type DeliveryOptions, levelName, serializeEach, trimSlash } from './http.js'

export type AxiomTransportOptions = DeliveryOptions & {
  dataset: string
  /** API token with ingest permission for the dataset */
  token: string
  /** Default `https://api.axiom.co` */
  url?: string
}

/** Sends logs to an [Axiom](https://axiom.co) dataset. */
export class AxiomTransport extends HTTPTransport {
  constructor({
    dataset,
    token,
    url = 'https://api.axiom.co',
    ...delivery
  }: AxiomTransportOptions) {
    super({
      name: 'axiom',
      ...delivery,
      url: `${trimSlash(url)}/v1/datasets/${encodeURIComponent(dataset)}/ingest`,
      headers: { authorization: `Bearer ${token}` },
      serializer: (entries) =>
        `[${serializeEach(entries, (entry) => ({
          _time: entry.timestamp,
          level: levelName(entry),
          message: entry.message,
          context: entry.context,
          error: entry.error,
        }))}]`,
    })
  }
}
