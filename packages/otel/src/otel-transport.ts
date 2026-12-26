import { type LoggerProvider, SeverityNumber } from '@opentelemetry/api-logs'
import type { LogEntry, LogLevel, Transport } from 'emit-io-core'
import { LogLevelEnum } from 'emit-io-core'
import { exceptionAttributes, toLogAttributes } from './attributes.js'
import { LogEmitter } from './log-emitter.js'
import { DEFAULT_SCOPE_NAME } from './sdk.js'

const SEVERITY: Record<number, SeverityNumber> = {
  [LogLevelEnum.DEBUG]: SeverityNumber.DEBUG,
  [LogLevelEnum.INFO]: SeverityNumber.INFO,
  [LogLevelEnum.WARN]: SeverityNumber.WARN,
  [LogLevelEnum.ERROR]: SeverityNumber.ERROR,
  [LogLevelEnum.FATAL]: SeverityNumber.FATAL,
}

export type OTelTransportOptions = {
  name?: string
  minLevel?: LogLevel
  loggerName?: string
  loggerProvider?: LoggerProvider
  enabled?: boolean
}

export class OTelTransport implements Transport {
  readonly name: string
  readonly minLevel: LogLevel
  enabled: boolean
  private readonly emitter: LogEmitter

  constructor(opts?: OTelTransportOptions) {
    this.name = opts?.name ?? 'otel'
    this.minLevel = (opts?.minLevel ?? LogLevelEnum.DEBUG) as LogLevel
    this.enabled = opts?.enabled ?? true
    this.emitter = new LogEmitter(opts?.loggerName ?? DEFAULT_SCOPE_NAME, opts?.loggerProvider)
  }

  log(entry: LogEntry): void {
    const { error } = entry
    this.emitter.emit({
      severityNumber: SEVERITY[entry.level],
      severityText: LogLevelEnum[entry.level as number],
      body: entry.message,
      // A number would be read as milliseconds, or as performance.now() when it is small
      timestamp: entry.timestamp,
      attributes: toLogAttributes({
        ...entry.context,
        ...(error && {
          ...exceptionAttributes(error),
          // Names used before the semantic conventions, kept for existing queries
          'error.message': error.message,
          'error.stack': error.stack ?? '',
          'error.name': error.name,
        }),
      }),
    })
  }

  flush(): Promise<void> {
    return this.emitter.flush()
  }
}
