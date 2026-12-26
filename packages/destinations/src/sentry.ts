import {
  type AnalyticsProvider,
  type LogEntry,
  LogLevelEnum,
  safeStringify,
  type Transport,
} from 'emit-io-core'
import { levelName } from './http.js'

type LogMethod = (message: string, attributes?: Record<string, unknown>) => unknown

/** The parts of a Sentry SDK (node, browser, react-native, cloudflare...) that are used here */
export type SentryClient = {
  captureException(error: unknown, hint?: any): unknown
  setUser(user: Record<string, any> | null): unknown
  addBreadcrumb(breadcrumb: any): unknown
  flush?(timeoutMs?: number): unknown
}

export type SentryLogger = {
  logger: Record<'debug' | 'info' | 'warn' | 'error' | 'fatal', LogMethod>
  flush?(timeoutMs?: number): unknown
}

const FLUSH_TIMEOUT_MS = 5000

export type SentryProviderOptions = {
  /** Your SDK, after `Sentry.init()`: `import * as Sentry from '@sentry/node'` */
  sentry: SentryClient
  name?: string
  enabled?: boolean
}

/**
 * `captureError()` creates an issue in [Sentry](https://sentry.io), with the user and the latest
 * events and screens as breadcrumbs.
 */
export class SentryProvider implements AnalyticsProvider {
  readonly name: string
  enabled: boolean
  private readonly sentry: SentryClient

  constructor({ sentry, name = 'sentry', enabled = true }: SentryProviderOptions) {
    this.sentry = sentry
    this.name = name
    this.enabled = enabled
  }

  event(name: string, properties?: Record<string, any>): void {
    this.sentry.addBreadcrumb({ category: 'event', message: name, data: properties })
  }

  screen(name: string, params?: Record<string, any>): void {
    this.sentry.addBreadcrumb({ category: 'navigation', message: name, data: params })
  }

  identify({ name, ...user }: { id: string; [key: string]: any }): void {
    this.sentry.setUser({ ...user, ...(name !== undefined && { username: name }) })
  }

  error(
    feature: string,
    name: string,
    critical: boolean,
    error: Error,
    extra?: Record<string, unknown>,
  ): void {
    this.sentry.captureException(error, {
      level: critical ? 'fatal' : 'error',
      tags: { feature, name },
      extra,
    })
  }

  flush(): unknown {
    return this.sentry.flush?.(FLUSH_TIMEOUT_MS)
  }

  reset(): void {
    this.sentry.setUser(null)
  }
}

export type SentryTransportOptions = {
  /** Your SDK, after `Sentry.init()`. Versions 9 and 10 also need its `enableLogs: true`. */
  sentry: SentryLogger
  name?: string
  minLevel?: LogLevelEnum
  enabled?: boolean
}

/** Attributes of a Sentry log are strings, numbers and booleans. Anything else becomes JSON. */
function toAttributes(entry: LogEntry): Record<string, unknown> {
  const { context, error } = entry
  const source = {
    ...context,
    ...(error && {
      'error.type': error.name,
      'error.message': error.message,
      'error.stack': error.stack,
    }),
  }
  const attributes: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null) continue
    const isPrimitive = ['string', 'number', 'boolean'].includes(typeof value)
    attributes[key] = isPrimitive ? value : safeStringify(value)
  }
  return attributes
}

/** Sends log entries to Sentry Logs. Use `SentryProvider` for issues. */
export class SentryTransport implements Transport {
  readonly name: string
  readonly minLevel: LogLevelEnum
  enabled: boolean
  private readonly sentry: SentryLogger

  constructor(options: SentryTransportOptions) {
    this.sentry = options.sentry
    this.name = options.name ?? 'sentry'
    this.minLevel = options.minLevel ?? LogLevelEnum.INFO
    this.enabled = options.enabled ?? true
  }

  log(entry: LogEntry): void {
    const method = levelName(entry) as keyof SentryLogger['logger']
    this.sentry.logger[method](entry.message, toAttributes(entry))
  }

  async flush(): Promise<void> {
    await this.sentry.flush?.(FLUSH_TIMEOUT_MS)
  }
}
