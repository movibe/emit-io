import { type AuditEvent, type AuditRecord, markAudit } from './audit.js'
import { bindRequest, captureContext, getBoundRequest, getContext } from './context.js'
import { guard, settlesWithin } from './guard.js'
import { createId } from './id.js'
import { toSnakeCase } from './names.js'
import { mask } from './plugins/mask.js'
import type {
  AnalyticsProvider,
  ConsentState,
  EmitIoStrategyConfig,
  LogEntry,
  Plugin,
  RegisteredEvents,
  Transport,
  User,
} from './types.js'
import { LogLevel as LogLevelEnum } from './types.js'

/** How long flush() and close() wait for a provider that does not finish its own */
const PROVIDER_TIMEOUT_MS = 5000

/** Sets only the given values: consent that is undefined or null is unknown, not granted. */
function mergeConsent(current: ConsentState, update: Partial<ConsentState>): ConsentState {
  return {
    analytics: update.analytics ?? current.analytics,
    errors: update.errors ?? current.errors,
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function mergeFields(
  current: Record<string, unknown>,
  update: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...current }
  for (const [key, value] of Object.entries(update)) {
    const previous = Object.hasOwn(current, key) ? current[key] : undefined
    merged[key] =
      isPlainObject(previous) && isPlainObject(value) ? mergeFields(previous, value) : value
  }
  return merged
}

/** Shared by reference between an emitter and all its descendants. */
type SharedState<TProvider> = {
  readonly providers: TProvider[]
  readonly transports: Transport[]
  readonly plugins: Plugin[]
  /** Runs after the plugins, so that it also sees what they add */
  mask?: Plugin
  consent: ConsentState
  /** Set by setContext() */
  context: Record<string, unknown>
  initialized: boolean
  emitAppOpenOnInit: boolean
  /** Analytics calls waiting for init(); undefined when not buffering */
  preInitBuffer?: Array<{ run: () => void; isReset: boolean }>
  preInitBufferSize: number
}

/** Moves an Error passed as `context.err` to `error`, where transports look for the stack. */
function promoteErr(context?: Record<string, unknown>): {
  context?: Record<string, unknown>
  error?: Error
} {
  if (!(context?.err instanceof Error)) return { context }
  const { err, ...rest } = context
  return { context: Object.keys(rest).length > 0 ? rest : undefined, error: err as Error }
}

export class EmitIoStrategy<
  TEvent extends Record<string, any> = RegisteredEvents,
  TUser extends { id: string } = User,
> {
  private state: SharedState<AnalyticsProvider<TEvent, TUser>> = {
    providers: [],
    transports: [],
    plugins: [],
    mask: mask(),
    consent: { analytics: true, errors: true },
    context: {},
    initialized: false,
    emitAppOpenOnInit: true,
    preInitBufferSize: 100,
  }
  private bindings: Record<string, unknown> = {}

  /** Read at runtime by emit-io-react */
  private get providers(): AnalyticsProvider<TEvent, TUser>[] {
    return this.state.providers
  }

  constructor(config: EmitIoStrategyConfig<TEvent, TUser> = {}) {
    if (Array.isArray(config)) {
      throw new TypeError(
        'EmitIoStrategy no longer accepts an array of strategies: pass { providers: [...] }',
      )
    }
    const { state } = this
    state.providers.push(...(config.providers ?? []).filter((p) => p.enabled))
    state.transports.push(...(config.transports ?? []))
    state.plugins.push(...(config.plugins ?? []))
    if (config.mask !== undefined) {
      state.mask = config.mask ? mask(config.mask === true ? {} : config.mask) : undefined
    }
    state.emitAppOpenOnInit = config.emitAppOpenOnInit ?? true
    if (config.preInitBuffer) {
      state.preInitBufferSize = config.preInitBuffer.size ?? 100
      state.preInitBuffer = []
    }
    if (config.consent) state.consent = mergeConsent(state.consent, config.consent)
  }

  /**
   * Updates consent for this emitter, its parent and all children. Keys that are missing, undefined
   * or null keep their current value. Revoking `analytics` also discards the calls that wait for
   * init().
   */
  setConsent(state: Partial<ConsentState>): void {
    this.state.consent = mergeConsent(this.state.consent, state)
    if (this.state.consent.analytics === false) {
      this.state.preInitBuffer = this.state.preInitBuffer?.filter(({ isReset }) => isReset)
    }
  }

  getConsent(): ConsentState {
    return { ...this.state.consent }
  }

  /**
   * Adds fields to every log, event, screen and error from now on, for this emitter, its parent and
   * all children, until `reset()`. For browsers and apps, where there is one person at a time:
   *
   * ```ts
   * logger.setContext({ userId: user.id, sessionId, deviceId })
   * ```
   *
   * Fields are added to the ones already there, and undefined or null removes one. What a call
   * passes wins. In logs, so do the bindings of a child and the context of a request. On a server
   * use `runWithContext()` instead: these fields would go to the logs of everybody.
   */
  setContext(fields: Record<string, unknown>): void {
    this.state.context = Object.fromEntries(
      Object.entries({ ...this.state.context, ...fields }).filter(([, value]) => value != null),
    )
  }

  /** Adds the fields of setContext() to an analytics payload. */
  private withContext<T>(payload: T): T {
    const { context } = this.state
    const canMerge = payload === undefined || typeof payload === 'object'
    if (!canMerge || Object.keys(context).length === 0) return payload
    return { ...context, ...payload }
  }

  /** Runs an analytics call if consent allows it, or buffers it until init(). */
  private track(fn: () => void): void {
    if (this.state.consent.analytics === false) return
    if (this.state.preInitBuffer) this.buffer(fn)
    else fn()
  }

  private buffer(fn: () => void, isReset = false): void {
    const { preInitBuffer, preInitBufferSize } = this.state
    if (!preInitBuffer) return
    if (preInitBuffer.length >= preInitBufferSize) preInitBuffer.shift()
    // Providers may read the user of the call from its context
    const restore = captureContext()
    preInitBuffer.push({ run: () => restore(fn), isReset })
  }

  // ============================================================
  // Plugin + Transport Pipeline
  // ============================================================

  addPlugin(plugin: Plugin): void {
    this.state.plugins.push(plugin)
  }

  addTransport(transport: Transport): void {
    this.state.transports.push(transport)
  }

  addProvider(provider: AnalyticsProvider<TEvent, TUser>): void {
    if (provider.enabled) {
      this.state.providers.push(provider)
    }
  }

  private runPipeline(entry: LogEntry, plugins: Plugin[], canDrop = true): LogEntry | null {
    let current = entry
    try {
      for (const plugin of plugins) {
        const next = plugin(current)
        if (next) current = next
        else if (canDrop) return null
      }
      return current
    } catch (e) {
      // Fail closed: redaction may not have run
      console.error('[EmitIoStrategy] plugin error, entry dropped:', e)
      return null
    }
  }

  /**
   * Runs the plugins that opted in through `Plugin.events` on an analytics payload.
   * Returns null when the payload must not be delivered.
   */
  private preparePayload<T>(
    name: string,
    payload: T,
    error?: Error,
  ): { payload: T; error?: Error } | null {
    const plugins = this.state.plugins.filter((p) => p.events)
    const canRun = payload === undefined || (typeof payload === 'object' && payload !== null)
    if (plugins.length === 0 || !canRun) return { payload, error }
    const entry = this.runPipeline(
      {
        level: error ? LogLevelEnum.ERROR : LogLevelEnum.INFO,
        message: name,
        timestamp: new Date(),
        context: payload as Record<string, unknown> | undefined,
        error,
      },
      plugins,
    )
    return entry && { payload: entry.context as T, error: entry.error }
  }

  /**
   * Creates an emitter that adds `bindings` to every log entry. Everything else (providers,
   * transports, plugins, consent, init state and pre-init buffer) is shared with this emitter.
   */
  child(bindings: Record<string, unknown>): EmitIoStrategy<TEvent, TUser> {
    const c = new EmitIoStrategy<TEvent, TUser>()
    c.state = this.state
    c.bindings = { ...this.bindings, ...bindings }
    bindRequest(c, getBoundRequest(this))
    return c
  }

  /**
   * Adds fields to the entry that ends the current request (`request_complete`, `request_failed` or
   * `request_aborted`), so that one entry tells the whole story. Plain objects are merged, anything
   * else is replaced. Pass a function to compute the fields from the ones already there.
   *
   * ```ts
   * logger.set({ user: { plan: 'pro' }, cart: { items: 3 } })
   * logger.set((fields) => ({ queries: Number(fields.queries ?? 0) + 1 }))
   * ```
   *
   * Works on the logger of a request, and on any logger inside its async context. Returns false,
   * and does nothing, outside a request or after it has ended.
   */
  set(
    fields:
      | Record<string, unknown>
      | ((current: Readonly<Record<string, unknown>>) => Record<string, unknown>),
  ): boolean {
    const request = getBoundRequest(this) ?? getBoundRequest(getContext())
    if (!request?.open) return false
    const update = typeof fields === 'function' ? fields(request.values) : fields
    request.values = mergeFields(request.values, update)
    return true
  }

  /**
   * Records who did what to what, as an INFO entry `audit` with the record in `context.audit`.
   * Plugins may change it, but not drop it: `sample()` and `rateLimit()` do not apply. Consent does
   * not apply either. Use `auditTrail()` to also keep the records in a destination of their own.
   *
   * ```ts
   * logger.audit({
   *   action: 'invoice.refund',
   *   actor: { type: 'user', id: user.id },
   *   target: { type: 'invoice', id: 'inv_1' },
   *   changes: { before: { status: 'paid' }, after: { status: 'refunded' } },
   * })
   * ```
   */
  audit(event: AuditEvent): void {
    const entry = this.createEntry(LogLevelEnum.INFO, 'audit')
    const audit: AuditRecord = {
      id: createId(),
      at: entry.timestamp.toISOString(),
      ...event,
      outcome: event.outcome ?? 'success',
    }
    this.emitToTransports({ ...entry, context: { ...entry.context, audit } }, true)
  }

  private createEntry(
    level: LogLevelEnum,
    message: string,
    context?: Record<string, unknown>,
    error?: Error,
  ): LogEntry {
    const inherited = { ...this.state.context, ...getContext(), ...this.bindings }
    return {
      level,
      message,
      timestamp: new Date(),
      context:
        context !== undefined || Object.keys(inherited).length > 0
          ? { ...inherited, ...context }
          : undefined,
      error,
    }
  }

  private emitToTransports(entry: LogEntry, isAudit = false): void {
    const { plugins, mask: maskPlugin } = this.state
    let processed = this.runPipeline(entry, plugins, !isAudit)
    if (processed && maskPlugin) processed = this.runPipeline(processed, [maskPlugin])
    if (!processed) return
    const safe = isAudit ? markAudit(processed) : processed

    for (const transport of this.state.transports) {
      guard(`[EmitIoStrategy] transport error in ${transport.name}.log:`, () => {
        if (transport.enabled !== false && safe.level >= transport.minLevel) {
          return transport.log(safe)
        }
      })
    }
  }

  // ============================================================
  // Log Level-based methods  — NOT buffered
  //
  // warn(), error() and fatal() take an Error as `context.err`: it becomes `entry.error`, so every
  // transport reports its stack, and is removed from the context.
  // ============================================================

  debug(message: string, context?: Record<string, unknown>): void {
    this.emitToTransports(this.createEntry(LogLevelEnum.DEBUG, message, context))
  }

  /** Pass an Error as `context.err` to report its stack: `warn('...', { err })`. */
  warn(message: string, context?: Record<string, unknown>): void {
    this.emitWithErr(LogLevelEnum.WARN, message, context)
  }

  /** Pass an Error as `context.err` to report its stack: `fatal('...', { err })`. */
  fatal(message: string, context?: Record<string, unknown>): void {
    this.emitWithErr(LogLevelEnum.FATAL, message, context)
  }

  private emitWithErr(
    level: LogLevelEnum,
    message: string,
    context?: Record<string, unknown>,
  ): void {
    const { context: rest, error } = promoteErr(context)
    this.emitToTransports(this.createEntry(level, message, rest, error))
  }

  // ============================================================
  // Provider execution
  // ============================================================

  private executeOnProviders(
    methodName: string,
    callback: (provider: AnalyticsProvider<TEvent, TUser>) => unknown,
  ): Array<Promise<void> | undefined> {
    return this.state.providers.map((provider) =>
      guard(`[EmitIoStrategy] provider error in ${methodName}:`, () => callback(provider)),
    )
  }

  private executeOnTransports(methodName: 'flush' | 'close'): Array<Promise<void> | undefined> {
    return this.state.transports.map((transport) =>
      guard(`[EmitIoStrategy] transport error in ${transport.name}.${methodName}:`, () =>
        transport[methodName]?.(),
      ),
    )
  }

  /** Reports an invalid analytics call as an error, subject to the errors consent. */
  private reportInvalid(methodName: string, message: string): void {
    if (this.state.consent.errors === false) return
    this.executeOnProviders('error', (p) =>
      p.error?.('EmitIoStrategy', methodName, false, new Error(message)),
    )
  }

  // ============================================================
  // error() — log-level only
  // ============================================================

  /** Pass an Error as `context.err` to report its stack: `error('...', { err })`. */
  error(message: string, context?: Record<string, unknown>): void {
    this.emitWithErr(LogLevelEnum.ERROR, message, context)
  }

  // ============================================================
  // captureError() — analytics error
  // ============================================================

  /**
   * Reports an error to the providers, and logs it as `feature_name`:
   * `captureError('checkout', 'payment_failed', true, err)` writes `checkout_payment_failed`, with
   * `feature` and `critical` in its context.
   */
  captureError(
    feature: string,
    name: string,
    critical: boolean,
    err: Error,
    extra?: Record<string, unknown>,
  ): void {
    // Always emit to transport (structural log) regardless of consent
    const message = toSnakeCase(`${feature}_${name}`)
    this.emitToTransports(
      this.createEntry(LogLevelEnum.ERROR, message, { ...extra, feature, critical }, err),
    )
    // Analytics error gate: only call providers if errors consent is granted
    if (this.state.consent.errors === false) return
    const safe = this.preparePayload(message, this.withContext(extra), err)
    if (!safe) return
    const error = safe.error ?? err
    this.executeOnProviders('captureError', (p) =>
      p.error?.(feature, name, critical, error, safe.payload),
    )
  }

  // ============================================================
  // Analytics methods
  // ============================================================

  /**
   * Initializes the providers once, replays the buffered calls and emits `app_open`. State is
   * shared with children, so calling it on any of them has the same effect.
   */
  init(): void {
    const { state } = this
    if (state.initialized) return
    state.initialized = true
    this.executeOnProviders('init', (p) => p.init?.())

    // Read again for each call: a provider may revoke the consent, which discards the others, or
    // make more calls
    for (let next = state.preInitBuffer?.shift(); next; next = state.preInitBuffer?.shift()) {
      next.run()
    }
    state.preInitBuffer = undefined

    if (state.emitAppOpenOnInit) {
      this.event('app_open' as any)
    }
  }

  event<K extends keyof TEvent & string>(name: K, properties?: TEvent[K]): void {
    // Now, because the call may wait for init()
    const payload = this.withContext(properties)
    this.track(() => {
      const safe = this.preparePayload(String(name), payload)
      if (!safe) return
      this.executeOnProviders('event', (p) => p.event?.(name, safe.payload))
    })
  }

  // ============================================================
  // info() — log-level only
  // ============================================================

  info(message: string, context?: Record<string, unknown>): void {
    this.emitToTransports(this.createEntry(LogLevelEnum.INFO, message, context))
  }

  // ============================================================
  // logFeature() — analytics info
  // ============================================================

  /** Logs the use of a feature as `feature_name`, if the analytics consent allows it. */
  logFeature(
    feature: string,
    name: string,
    properties?: Record<string, any> | string | boolean,
  ): void {
    const message = toSnakeCase(`${feature}_${name}`)
    const entry = this.createEntry(LogLevelEnum.INFO, message, { feature, properties })
    this.track(() => {
      const safe = this.preparePayload(message, properties)
      if (!safe) return
      this.emitToTransports({ ...entry, context: { ...entry.context, properties: safe.payload } })
    })
  }

  logScreen(screenName: string, params?: Record<string, any>): void {
    const payload = this.withContext(params)
    this.track(() => {
      const safe = this.preparePayload(screenName, payload)
      if (!safe) return
      this.executeOnProviders('screen', (p) => p.screen?.(screenName, safe.payload))
    })
  }

  /**
   * Identifies the user on every provider. The traits are explicit identity data, so plugins such
   * as redact() do not see them: pass only what the providers may receive.
   */
  setUser(properties: TUser): void {
    this.track(() => {
      if (!properties?.id) {
        this.reportInvalid('setUser', 'User ID is required')
        return
      }

      this.executeOnProviders('identify', (p) => p.identify?.(properties))
    })
  }

  private async waitForProviders(methodName: 'flush' | 'close'): Promise<void> {
    const calls = this.executeOnProviders(methodName, (p) => p[methodName]?.())
    if (await settlesWithin(Promise.all(calls), PROVIDER_TIMEOUT_MS)) return
    console.error(
      `[EmitIoStrategy] a provider did not finish ${methodName}() in ${PROVIDER_TIMEOUT_MS} ms`,
    )
  }

  /**
   * Flushes providers and transports. Resolves when all have settled, waiting at most 5 seconds for
   * the providers, and never rejects.
   */
  async flush(): Promise<void> {
    await Promise.all([this.waitForProviders('flush'), ...this.executeOnTransports('flush')])
  }

  /** Flushes everything, then closes every provider and transport. Never rejects. */
  async close(): Promise<void> {
    await this.flush()
    await Promise.all([this.waitForProviders('close'), ...this.executeOnTransports('close')])
  }

  /** Forgets the fields of `setContext()`, and the user on every provider. */
  reset(): void {
    this.state.context = {}
    const reset = () => {
      this.executeOnProviders('reset', (p) => p.reset?.())
    }
    reset()
    // Again after a buffered setUser() is replayed, or init() would identify the user once more
    this.buffer(reset, true)
  }

  /** The provider with this name, e.g. to call something only it has. */
  getProvider(name: string): AnalyticsProvider<TEvent, TUser> | undefined {
    return this.state.providers.find((provider) => provider.name === name)
  }
}

export type {
  AuditEvent,
  AuditProblem,
  AuditRecord,
  AuditSeal,
  AuditSubject,
  AuditTrailOptions,
} from './audit.js'
export { auditTrail, getAuditRecord, verifyAuditTrail } from './audit.js'
export type { CircuitBreakerOptions, CircuitState } from './circuit-breaker.js'
export { circuitBreaker } from './circuit-breaker.js'
export type {
  ConsoleProviderOptions,
  ConsoleTransportOptions,
} from './console.js'

// Built-in transports and providers
export {
  ConsoleProvider,
  ConsoleTransport,
} from './console.js'
export { captureContext, getContext, runWithContext } from './context.js'
export type { DevToolsTransportOptions } from './devtools-transport.js'
export { DevToolsTransport } from './devtools-transport.js'
export type { EmitErrorOptions } from './error.js'
export { createError, EmitError } from './error.js'
// Must stay `export *`: see event-registry.ts
export * from './event-registry.js'
export type { HTTPTransportOptions } from './http-transport.js'
export { HTTPTransport } from './http-transport.js'
export { createId } from './id.js'
export type { JSONTransportOptions } from './json-transport.js'
export { JSONTransport } from './json-transport.js'
export { toSnakeCase } from './names.js'
export type {
  MaskOptions,
  NormalizeStackOptions,
  RateLimitOptions,
  RedactOptions,
  SampleOptions,
  StackFrame,
} from './plugins/index.js'
export { mask, normalizeStack, rateLimit, redact, sample } from './plugins/index.js'
export type {
  FetchRequest,
  InstrumentFetchOptions,
  RequestLifecycle,
  ResponseEnd,
  ResponseEndOptions,
  StartRequestOptions,
} from './request.js'
export { instrumentFetch, startRequest, whenResponseEnds, withHeader } from './request.js'
export { safeStringify } from './serialize.js'
// Re-export all public types
export type {
  AnalyticsProvider,
  ConsentState,
  EmitIoStrategyConfig,
  EVENT_TAGS,
  LogEntry,
  LogLevel,
  Plugin,
  RegisteredEvents,
  Transport,
  User,
} from './types.js'
export { LEVEL_LABELS, LogLevel as LogLevelEnum, resolveEnabled } from './types.js'
