import {
  type AnalyticsProvider,
  createId,
  getContext,
  HTTPTransport,
  LogLevelEnum,
  safeStringify,
} from 'emit-io-core'
import { type DeliveryOptions, trimSlash } from './http.js'

type Properties = Record<string, any>

type Profile = {
  profileId: string
  firstName?: string
  lastName?: string
  email?: string
  avatar?: string
  properties?: Properties
}

/** The parts of @openpanel/web and @openpanel/react-native that are used here */
export type OpenPanelClient = {
  track(name: string, properties?: Properties): unknown
  identify(profile: Profile): unknown
  clear(): unknown
  screenView?(path: string, properties?: Properties): unknown
  ai?(payload: any): unknown
  flush?(): unknown
}

export type OpenPanelProviderOptions =
  | {
      /** In browsers and apps: your @openpanel/web or @openpanel/react-native instance */
      client: OpenPanelClient
      name?: string
      enabled?: boolean
    }
  | (Pick<DeliveryOptions, 'fetch' | 'onError'> & {
      /** On servers. Events are sent over HTTP. */
      clientId: string
      clientSecret: string
      /** For a server of your own (default `https://api.openpanel.dev`) */
      apiUrl?: string
      /**
       * Who the current event is about (default: `userId` of the request context). `setUser()` does
       * not change it, because a server has many users at once.
       */
      profileId?: () => string | undefined
      name?: string
      enabled?: boolean
    })

/** The attributes of emit-io-ai as an AI event, or undefined for another event */
function toAIPayload(properties: Properties): Properties | undefined {
  const {
    'gen_ai.operation.name': operation,
    'gen_ai.request.model': model,
    'gen_ai.provider.name': provider,
    // Required by OpenPanel, but a call that failed has none
    'gen_ai.usage.input_tokens': inputTokens = 0,
    'gen_ai.usage.output_tokens': outputTokens = 0,
    'gen_ai.usage.cache_read.input_tokens': cacheReadTokens,
    'gen_ai.usage.cache_write.input_tokens': cacheWriteTokens,
    'gen_ai.usage.reasoning.output_tokens': reasoningTokens,
    'gen_ai.response.time_to_first_chunk': timeToFirstChunk,
    'gen_ai.response.finish_reasons': finishReasons,
    'ai.cost_usd': cost,
    'ai.name': name,
    durationMs: latencyMs,
    ...rest
  } = properties
  if (typeof operation !== 'string') return undefined
  const requestId = getContext()?.requestId
  return {
    kind: operation === 'embeddings' ? 'embedding' : 'generation',
    // A request id may have characters that OpenPanel rejects
    traceId: requestId
      ? String(requestId)
          .replace(/[^\w.:@()!'|~-]/g, '_')
          .slice(0, 128)
      : createId(),
    name,
    model,
    provider,
    usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens },
    cost,
    latencyMs,
    timeToFirstTokenMs: timeToFirstChunk === undefined ? undefined : timeToFirstChunk * 1000,
    stopReason: finishReasons?.at(-1),
    // The message of an error is only in the logs
    ...(rest.status === 'failed' && { error: { message: 'failed' } }),
    properties: { operation, ...rest },
  }
}

const LANES = 10

/** Speaks the track API with the interface of the client libraries. */
function createHttpClient(options: Extract<OpenPanelProviderOptions, { clientId: string }>) {
  const {
    clientId,
    clientSecret,
    apiUrl = 'https://api.openpanel.dev',
    profileId = () => getContext()?.userId as string | undefined,
    fetch,
    onError,
  } = options
  // The API takes one event per request, and a transport sends one request at a time
  const lanes = Array.from(
    { length: LANES },
    () =>
      new HTTPTransport({
        name: 'openpanel',
        url: `${trimSlash(apiUrl)}/track`,
        headers: {
          'openpanel-client-id': clientId,
          'openpanel-client-secret': clientSecret,
          'openpanel-sdk-name': 'emit-io',
        },
        batchSize: 1,
        maxBufferSize: 1000,
        fetch,
        onError,
        serializer: ([entry]) => safeStringify(entry.context),
      }),
  )
  let next = 0

  const send = (type: string, payload: Properties) => {
    lanes[next].log({
      level: LogLevelEnum.INFO,
      message: type,
      timestamp: new Date(),
      // Now, because the caller may change the object before it is sent
      context: JSON.parse(safeStringify({ type, payload })),
    })
    next = (next + 1) % LANES
  }

  const track = (name: string, properties: Properties = {}) =>
    send('track', {
      name,
      profileId: profileId(),
      properties: {
        __timestamp: new Date(),
        // Without the address of the visitor, it would be the location of this server
        ...(properties.__ip === undefined && { __geo: false }),
        ...properties,
      },
    })

  return {
    track,
    identify: (profile: Profile) => send('identify', profile),
    ai: (payload: Properties) =>
      send('ai', { ...payload, profileId: profileId(), timestamp: new Date() }),
    clear() {},
    flush: () => Promise.all(lanes.map((lane) => lane.flush())),
    close: () => Promise.all(lanes.map((lane) => lane.close())),
  } satisfies OpenPanelClient & { close(): unknown }
}

/**
 * Sends events, users and screens to [OpenPanel](https://openpanel.dev), and the events of
 * emit-io-ai as AI generations and embeddings. OpenPanel has no error tracking, so
 * `captureError()` does not reach it.
 */
export class OpenPanelProvider implements AnalyticsProvider {
  readonly name: string
  enabled: boolean
  private readonly client: OpenPanelClient
  /** Not the one of your own instance, which may be in use elsewhere */
  private readonly closeClient?: () => unknown

  constructor(options: OpenPanelProviderOptions) {
    this.name = options.name ?? 'openpanel'
    this.enabled = options.enabled ?? true
    if ('client' in options) {
      this.client = options.client
    } else {
      const client = createHttpClient(options)
      this.client = client
      this.closeClient = client.close
    }
  }

  event(name: string, properties: Properties = {}): unknown {
    const payload = this.client.ai && toAIPayload(properties)
    return payload ? this.client.ai?.(payload) : this.client.track(name, properties)
  }

  identify({
    id,
    name,
    firstName = name,
    lastName,
    email,
    avatar,
    ...properties
  }: {
    id: string
    [key: string]: any
  }): unknown {
    return this.client.identify({
      profileId: id,
      firstName,
      lastName,
      email,
      avatar,
      properties,
    })
  }

  screen(name: string, params?: Properties): unknown {
    if (this.client.screenView) return this.client.screenView(name, params)
    return this.client.track('screen_view', { ...params, __path: name })
  }

  flush(): unknown {
    return this.client.flush?.()
  }

  close(): unknown {
    return this.closeClient?.()
  }

  reset(): unknown {
    return this.client.clear()
  }
}
