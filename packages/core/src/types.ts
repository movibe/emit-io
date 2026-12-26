import type { EventRegistry } from './event-registry.js'
import type { MaskOptions } from './plugins/mask.js'

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4,
}

export type LogEntry = {
  level: LogLevel
  message: string
  timestamp: Date
  context?: Record<string, unknown>
  error?: Error
}

export type Transport = {
  readonly name: string
  readonly minLevel: LogLevel
  enabled?: boolean
  log(entry: LogEntry): void | Promise<void>
  flush?(): void | Promise<void>
  close?(): void | Promise<void>
}

export const LEVEL_LABELS: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: 'DEBUG',
  [LogLevel.INFO]: 'INFO',
  [LogLevel.WARN]: 'WARN',
  [LogLevel.ERROR]: 'ERROR',
  [LogLevel.FATAL]: 'FATAL',
}

export function resolveEnabled(options?: { enabled?: boolean }): boolean {
  return options?.enabled ?? true
}

/**
 * Transforms an entry before it reaches the transports; return null to drop it. A plugin that
 * throws also drops the entry, because it may not have finished redacting it.
 */
export type Plugin = {
  (entry: LogEntry): LogEntry | null
  /**
   * Set to true to also run on analytics payloads before they reach providers: event properties,
   * screen params, captureError extra and logFeature properties. The payload arrives as
   * `entry.context` and only the returned `context` is used; returning null drops the call. Traits
   * from setUser never go through plugins.
   */
  events?: boolean
}

/**
 * Analytics destination. Methods may be sync or async: a throw or a rejected promise is reported
 * through console.error and never reaches the caller. `flush()` and `close()` promises are awaited by
 * the emitter's flush() and close(); any other return value is ignored.
 */
export interface AnalyticsProvider<
  // Follows EventRegistry once augmented: an emitter infers its events from its providers, so a
  // looser default would turn off the checks on event()
  TEvent extends Record<string, any> = keyof EventRegistry extends never
    ? Record<string, any>
    : EventRegistry,
  TUser extends { id: string } = { id: string },
> {
  readonly name: string
  enabled: boolean
  init?(): unknown
  event?<K extends keyof TEvent & string>(name: K, properties?: TEvent[K]): unknown
  identify?(user: TUser): unknown
  screen?(name: string, params?: Record<string, any>): unknown
  error?(
    feature: string,
    name: string,
    critical: boolean,
    error: Error,
    extra?: Record<string, unknown>,
  ): unknown
  flush?(): unknown
  /** Releases what the provider owns, such as timers. Called by the emitter's close(), after flush(). */
  close?(): unknown
  reset?(): unknown
}

// ============================================================
// Event Registry — module-augmentation hook
// ============================================================

export * from './event-registry.js'

export type RegisteredEvents = keyof EventRegistry extends never ? EVENT_TAGS : EventRegistry

export type ConsentState = {
  analytics?: boolean
  errors?: boolean
}

export interface EmitIoStrategyConfig<
  TEvent extends Record<string, any> = RegisteredEvents,
  TUser extends { id: string } = User,
> {
  providers?: AnalyticsProvider<TEvent, TUser>[]
  transports?: Transport[]
  plugins?: Plugin[]
  emitAppOpenOnInit?: boolean
  preInitBuffer?: { size?: number }
  consent?: ConsentState
  /**
   * Mask credentials, card numbers and email addresses in every log entry (default true). Pass
   * options to adjust it, or false to log values as they are. See `mask()`.
   */
  mask?: boolean | MaskOptions
}

export type EVENT_TAGS = Record<string, Record<string, unknown>>

export type User = {
  id: string
  email?: string
  name?: string
  phone?: string
  status?: string
  [key: string]: any
}
