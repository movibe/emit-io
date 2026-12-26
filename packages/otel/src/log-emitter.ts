import otel from '@opentelemetry/api'
import { type Logger, type LoggerProvider, type LogRecord, logs } from '@opentelemetry/api-logs'
import { forceFlush, SCOPE_VERSION } from './sdk.js'

type StableLogsApi = {
  getLoggerProvider(): LoggerProvider
  getLogger(name: string, version?: string): Logger & { enabled(record: LogRecord): boolean }
}

// SDK 3 registers its global provider only here, out of reach of api-logs. Undefined before
// @opentelemetry/api 1.10; read from the default export because bundlers reject a named import
// that does not exist.
const stableLogs = (otel as unknown as { logs?: StableLogsApi }).logs

/** `eventName` exists in the logs API since 0.203. */
export type LogEvent = LogRecord & { eventName?: string }

/** Emits to the given provider or, by default, to the one registered globally. */
export class LogEmitter {
  private readonly provider?: LoggerProvider
  private readonly stableLogger?: ReturnType<StableLogsApi['getLogger']>
  private readonly logger: Logger

  constructor(name: string, provider?: LoggerProvider) {
    this.provider = provider
    if (!provider) this.stableLogger = stableLogs?.getLogger(name, SCOPE_VERSION)
    this.logger = (provider ?? logs.getLoggerProvider()).getLogger(name, SCOPE_VERSION)
  }

  emit(record: LogEvent): void {
    // Never enabled while no provider is registered in the stable API
    const logger = this.stableLogger?.enabled(record) ? this.stableLogger : this.logger

    // SDKs without enabled() may predate eventName, and would silently lose it
    if (record.eventName && !('enabled' in logger)) {
      const attributes = { ...record.attributes, 'event.name': record.eventName }
      logger.emit({ ...record, attributes })
      return
    }
    logger.emit(record)
  }

  async flush(): Promise<void> {
    const providers = this.provider
      ? [this.provider]
      : [stableLogs?.getLoggerProvider(), logs.getLoggerProvider()]
    await Promise.all([...new Set(providers)].map(forceFlush))
  }
}
