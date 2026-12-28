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

/** The parts of posthog-js and posthog-react-native that are used here */
export type PostHogClient = {
  capture(event: string, properties?: Properties): unknown
  identify(distinctId: string, properties?: Properties): unknown
  captureException(error: unknown, properties?: Properties): unknown
  reset(): unknown
  flush?(): unknown
  screen?(name: string, properties?: Properties): unknown
}

export type PostHogProviderOptions =
  | {
      /** In browsers and apps: your posthog-js or posthog-react-native instance */
      client: PostHogClient
      name?: string
      enabled?: boolean
    }
  | (Pick<DeliveryOptions, 'batchSize' | 'flushIntervalMs' | 'fetch' | 'onError'> & {
      /** On servers: the project API key. Events are sent over HTTP. */
      apiKey: string
      /** Default `https://us.i.posthog.com` */
      host?: string
      /**
       * Who the current event is about (default: `userId` of the request context). An event without
       * it is anonymous. `setUser()` does not change it, because a server has many users at once.
       */
      distinctId?: () => string | undefined
      /**
       * The PostHog session of the current event, sent as `$session_id` to connect it to the
       * browser. It has to be an id that PostHog made: `posthog.get_session_id()` of posthog-js.
       */
      sessionId?: () => string | undefined
      name?: string
      enabled?: boolean
    })

/** Attributes of emit-io-ai, and the names that the AI dashboards of PostHog read */
const AI_PROPERTIES: Record<string, string> = {
  'gen_ai.request.model': '$ai_model',
  'gen_ai.provider.name': '$ai_provider',
  'gen_ai.usage.input_tokens': '$ai_input_tokens',
  'gen_ai.usage.output_tokens': '$ai_output_tokens',
  'gen_ai.usage.cache_read.input_tokens': '$ai_cache_read_input_tokens',
  'gen_ai.usage.cache_write.input_tokens': '$ai_cache_creation_input_tokens',
  'gen_ai.usage.reasoning.output_tokens': '$ai_reasoning_tokens',
  'gen_ai.response.time_to_first_chunk': '$ai_time_to_first_token',
  'ai.cost_usd': '$ai_total_cost_usd',
  'ai.name': '$ai_span_name',
}

function toAIEvent(name: string, properties: Properties): { name: string; properties: Properties } {
  const operation = properties['gen_ai.operation.name']
  if (typeof operation !== 'string') return { name, properties }
  const { durationMs, status, ...rest } = properties
  const result: Properties = {
    $ai_trace_id: getContext()?.requestId ?? createId(),
    $ai_latency: durationMs / 1000,
    $ai_is_error: status === 'failed',
    // The input tokens of emit-io-ai include the cached ones
    $ai_cache_reporting_exclusive: false,
    status,
  }
  for (const [key, value] of Object.entries(rest)) result[AI_PROPERTIES[key] ?? key] = value
  return {
    name: operation === 'embeddings' ? '$ai_embedding' : '$ai_generation',
    properties: result,
  }
}

const FRAME = /^\s*at (?:(.+?) \()?(?:file:\/\/)?(.+?):(\d+):(\d+)\)?$/

/** The frames of a V8 stack, with the place of the error last, as PostHog expects */
function parseStack(stack = ''): Properties[] {
  return stack
    .split('\n')
    .map((line) => FRAME.exec(line))
    .filter((match) => match !== null)
    .map(([, fn, filename, line, column]) => ({
      platform: 'node:javascript',
      function: fn ?? '?',
      filename,
      lineno: Number(line),
      colno: Number(column),
      in_app: !filename.startsWith('node:') && !filename.includes('node_modules'),
    }))
    .reverse()
}

function toExceptionList(error: Error): Properties[] {
  const list: Properties[] = []
  let current: unknown = error
  // A chain of causes may have a loop
  while (current instanceof Error && list.length < 5) {
    list.push({
      type: current.name,
      value: current.message,
      mechanism: {
        type: list.length === 0 ? 'generic' : 'chained',
        handled: true,
        synthetic: false,
      },
      stacktrace: { type: 'raw', frames: parseStack(current.stack) },
    })
    current = current.cause
  }
  return list
}

/** Speaks the capture API with the interface of the client libraries. */
function createHttpClient(options: Extract<PostHogProviderOptions, { apiKey: string }>) {
  const {
    apiKey,
    host = 'https://us.i.posthog.com',
    distinctId = () => getContext()?.userId as string | undefined,
    sessionId,
    batchSize,
    flushIntervalMs,
    fetch,
    onError,
  } = options
  const transport = new HTTPTransport({
    name: 'posthog',
    url: `${trimSlash(host)}/batch/`,
    batchSize,
    flushIntervalMs,
    fetch,
    onError,
    // The entries only carry the events through the queue
    serializer: (entries) =>
      safeStringify({ api_key: apiKey, batch: entries.map((entry) => entry.context) }),
  })

  const send = (event: string, properties: Properties = {}, id = distinctId()) => {
    const timestamp = new Date()
    const session = sessionId?.()
    const context = {
      event,
      timestamp,
      // PostHog drops the copy of an event that a retry sent twice
      uuid: createId(),
      properties: {
        ...properties,
        ...(session && { $session_id: session }),
        distinct_id: id ?? createId(),
        // Otherwise every anonymous event would create a person
        ...(id === undefined && { $process_person_profile: false }),
        $lib: 'emit-io',
      },
    }
    // Now, because the caller may change the object before the batch is sent
    transport.log({
      level: LogLevelEnum.INFO,
      message: event,
      timestamp,
      context: JSON.parse(safeStringify(context)),
    })
  }

  return {
    capture: send,
    identify: (id: string, $set: Properties) => send('$identify', { $set }, id),
    captureException: (error: Error, properties?: Properties) =>
      send('$exception', { ...properties, $exception_list: toExceptionList(error) }),
    reset() {},
    flush: () => transport.flush(),
    close: () => transport.close(),
  } satisfies PostHogClient & { close(): unknown }
}

/**
 * Sends events, users, screens and errors to [PostHog](https://posthog.com). The events of
 * emit-io-ai become the `$ai_generation` and `$ai_embedding` events of its AI dashboards.
 */
export class PostHogProvider implements AnalyticsProvider {
  readonly name: string
  enabled: boolean
  private readonly client: PostHogClient
  /** Not the one of your own instance, which may be in use elsewhere */
  private readonly closeClient?: () => unknown

  constructor(options: PostHogProviderOptions) {
    this.name = options.name ?? 'posthog'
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
    const event = toAIEvent(name, properties)
    return this.client.capture(event.name, event.properties)
  }

  identify({ id, ...traits }: { id: string; [key: string]: any }): unknown {
    return this.client.identify(id, traits)
  }

  screen(name: string, params?: Properties): unknown {
    if (this.client.screen) return this.client.screen(name, params)
    return this.client.capture('$screen', { ...params, $screen_name: name })
  }

  error(
    feature: string,
    name: string,
    critical: boolean,
    error: Error,
    extra?: Record<string, unknown>,
  ): unknown {
    return this.client.captureException(error, { ...extra, feature, name, critical })
  }

  flush(): unknown {
    return this.client.flush?.()
  }

  close(): unknown {
    return this.closeClient?.()
  }

  reset(): unknown {
    return this.client.reset()
  }
}
