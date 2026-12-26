import { SpanStatusCode, type Tracer, trace } from '@opentelemetry/api'
import { type LoggerProvider, SeverityNumber } from '@opentelemetry/api-logs'
import type { AnalyticsProvider } from 'emit-io-core'
import { exceptionAttributes, toLogAttributes, toSpanAttributes } from './attributes.js'
import { LogEmitter } from './log-emitter.js'
import { DEFAULT_SCOPE_NAME, forceFlush, SCOPE_VERSION } from './sdk.js'

export type OTelProviderOptions = {
  name?: string
  enabled?: boolean
  /** Instrumentation scope name, for spans and for log-based events */
  tracerName?: string
  /**
   * 'spans' (default) records each call as a zero-duration span. 'logs' records it as a log-based
   * event with the same name, correlated to the active span.
   */
  signal?: 'spans' | 'logs'
  /** Used when signal is 'logs'. Default: the provider registered globally */
  loggerProvider?: LoggerProvider
  /** User traits that identify() exports besides the id. Default: none, as they may be personal data */
  identifyTraits?: string[]
}

export class OTelProvider implements AnalyticsProvider {
  readonly name: string
  enabled: boolean
  private readonly tracer: Tracer
  private readonly emitter?: LogEmitter
  private readonly identifyTraits: string[]

  constructor(opts?: OTelProviderOptions) {
    const scopeName = opts?.tracerName ?? DEFAULT_SCOPE_NAME
    this.name = opts?.name ?? 'otel'
    this.enabled = opts?.enabled ?? true
    this.identifyTraits = opts?.identifyTraits ?? []
    this.tracer = trace.getTracer(scopeName, SCOPE_VERSION)
    if (opts?.signal === 'logs') this.emitter = new LogEmitter(scopeName, opts.loggerProvider)
  }

  init(): void {
    // no-op; OTel SDK should be initialized externally
  }

  event(name: string, properties?: Record<string, any>): void {
    this.record(`analytics.${name}`, { 'analytics.event.name': name, ...properties })
  }

  identify(user: { id: string; [key: string]: any }): void {
    const attributes: Record<string, unknown> = { 'analytics.user.id': user.id }
    for (const trait of this.identifyTraits) attributes[`analytics.user.${trait}`] = user[trait]
    this.record('analytics.identify', attributes)
  }

  screen(name: string, params?: Record<string, any>): void {
    this.record(`analytics.screen.${name}`, { 'analytics.screen.name': name, ...params })
  }

  error(
    feature: string,
    name: string,
    critical: boolean,
    err: Error,
    extra?: Record<string, any>,
  ): void {
    const eventName = `analytics.error.${feature}.${name}`
    const attributes = {
      'analytics.error.feature': feature,
      'analytics.error.name': name,
      'analytics.error.critical': critical,
    }

    if (this.emitter) {
      this.emitter.emit({
        eventName,
        severityNumber: SeverityNumber.ERROR,
        severityText: 'ERROR',
        body: err.message,
        attributes: toLogAttributes({ ...attributes, ...exceptionAttributes(err), ...extra }),
      })
      return
    }

    const span = this.tracer.startSpan(eventName, {
      attributes: toSpanAttributes({
        ...attributes,
        'error.message': err.message,
        'error.stack': err.stack ?? '',
        ...extra,
      }),
    })
    span.recordException(err)
    span.setStatus({ code: SpanStatusCode.ERROR, message: err.message })
    span.end()
  }

  /** Exports what the SDK has buffered, when its provider supports it. */
  flush(): Promise<void> {
    return this.emitter ? this.emitter.flush() : forceFlush(trace.getTracerProvider())
  }

  reset(): void {}

  private record(name: string, attributes: Record<string, unknown>): void {
    if (this.emitter) {
      this.emitter.emit({
        eventName: name,
        severityNumber: SeverityNumber.INFO,
        severityText: 'INFO',
        attributes: toLogAttributes(attributes),
      })
      return
    }
    this.tracer.startSpan(name, { attributes: toSpanAttributes(attributes) }).end()
  }
}
