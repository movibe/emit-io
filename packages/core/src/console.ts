import { getErrorDetails } from './error.js'
import { safeStringify } from './serialize.js'
import type { AnalyticsProvider, LogEntry, Transport } from './types.js'
import { LEVEL_LABELS, LogLevel, resolveEnabled } from './types.js'

const RESET = '\x1b[0m'
const LEVEL_COLORS: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: '\x1b[90m',
  [LogLevel.INFO]: '\x1b[34m',
  [LogLevel.WARN]: '\x1b[33m',
  [LogLevel.ERROR]: '\x1b[31m',
  [LogLevel.FATAL]: '\x1b[41;97m',
}

function formatError(error: Error): string {
  const stack = error.stack ?? ''
  // WebKit and Hermes stacks may hold only the frames, without the message
  const text = stack.includes(error.message) ? stack : `${error.name}: ${error.message}\n${stack}`
  const details = Object.entries(getErrorDetails(error)).map(
    ([key, value]) => `\n  ${key}: ${value}`,
  )
  return text + details.join('')
}

function formatEntry(entry: LogEntry, pretty: boolean): string {
  const label = LEVEL_LABELS[entry.level]
  const level = pretty ? `${LEVEL_COLORS[entry.level]}${label}${RESET}` : `[${label}]`
  const ctx = entry.context ? ` ${safeStringify(entry.context)}` : ''
  const err = entry.error ? `\n  ${formatError(entry.error)}` : ''
  return `${entry.timestamp.toISOString()} ${level} ${entry.message}${ctx}${err}`
}

export type ConsoleTransportOptions = {
  name?: string
  minLevel?: LogLevel
  /** Color the level (default true). Both formats include context, error and ISO timestamp. */
  pretty?: boolean
  enabled?: boolean
}

export class ConsoleTransport implements Transport {
  readonly name: string
  readonly minLevel: LogLevel
  enabled: boolean
  private pretty: boolean

  constructor(options?: ConsoleTransportOptions) {
    this.name = options?.name ?? 'console'
    this.minLevel = options?.minLevel ?? LogLevel.DEBUG
    this.pretty = options?.pretty ?? true
    this.enabled = resolveEnabled(options)
  }

  log(entry: LogEntry): void {
    const formatted = formatEntry(entry, this.pretty)
    const fn =
      entry.level >= LogLevel.ERROR
        ? console.error
        : entry.level === LogLevel.WARN
          ? console.warn
          : console.log
    fn(formatted)
  }

  flush(): void {}
}

export type ConsoleProviderOptions = {
  name?: string
  enabled?: boolean
}

export class ConsoleProvider implements AnalyticsProvider {
  readonly name: string
  readonly enabled: boolean

  constructor(options?: ConsoleProviderOptions) {
    this.name = options?.name ?? 'console-analytics'
    this.enabled = options?.enabled ?? true
  }

  init(): void {
    console.log(`[${this.name}] initialized`)
  }

  event(name: string, properties?: Record<string, any>): void {
    console.log(`[${this.name}] event: ${name}`, properties ?? '')
  }

  identify(user: { id: string; [key: string]: any }): void {
    console.log(`[${this.name}] identify:`, user.id, user)
  }

  screen(name: string, params?: Record<string, any>): void {
    console.log(`[${this.name}] screen: ${name}`, params ?? '')
  }

  error(
    feature: string,
    name: string,
    critical: boolean,
    error: Error,
    extra?: Record<string, unknown>,
  ): void {
    console.error(
      `[${this.name}] error: [${feature}] ${name} (critical: ${critical})`,
      error,
      extra ?? '',
    )
  }

  flush(): void {}
  reset(): void {}
}
