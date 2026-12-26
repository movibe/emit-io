import { bindRequest, getBoundRequest, getContext } from './context.js'
import { guard, settlesWithin } from './guard.js'
import { mask } from './plugins/mask.js'
import type {
  AnalyticsProvider,
  BeginCheckoutEvent,
  ConsentState,
  EmitIoStrategyConfig,
  LOG_TAGS,
  LogEntry,
  LoggerStrategyConstructor,
  LoggerStrategyType,
  NETWORK_ANALYTICS_TAGS,
  Plugin,
  PurchaseLogEvent,
  RegisteredEvents,
  Transport,
  User,
} from './types.js'
import { LogLevel as LogLevelEnum } from './types.js'

/** How long flush() and close() wait for a provider that does not finish its own flush */
const PROVIDER_FLUSH_TIMEOUT_MS = 5000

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
type SharedState<TProvider, TLegacy> = {
  readonly providers: TProvider[]
  readonly legacyStrategies: TLegacy[]
  readonly legacyStrategyMap: Map<string, TLegacy>
  readonly transports: Transport[]
  readonly plugins: Plugin[]
  /** Runs after the plugins, so that it also sees what they add */
  mask?: Plugin
  consent: ConsentState
  initialized: boolean
  emitAppOpenOnInit: boolean
  /** Analytics calls waiting for init(); undefined when not buffering */
  preInitBuffer?: Array<() => void>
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
  TLogTags extends string = LOG_TAGS,
  TNetworkTags extends string = NETWORK_ANALYTICS_TAGS,
  TUser extends { id: string } = User,
  TBeginCheckout extends { currency?: string; value?: number } = BeginCheckoutEvent,
  TPurchase extends { type: string } = PurchaseLogEvent,
  TEvent extends Record<string, any> = RegisteredEvents,
> {
  private state: SharedState<
    AnalyticsProvider<TEvent, TUser>,
    LoggerStrategyType<TLogTags, TNetworkTags, TUser, TBeginCheckout, TPurchase, TEvent>
  > = {
    providers: [],
    legacyStrategies: [],
    legacyStrategyMap: new Map(),
    transports: [],
    plugins: [],
    mask: mask(),
    consent: { analytics: true, errors: true },
    initialized: false,
    emitAppOpenOnInit: true,
    preInitBufferSize: 100,
  }
  private bindings: Record<string, unknown> = {}

  /** Read at runtime by emit-io-react */
  private get providers(): AnalyticsProvider<TEvent, TUser>[] {
    return this.state.providers
  }

  constructor(
    config?:
      | EmitIoStrategyConfig<TEvent, TUser>
      | LoggerStrategyConstructor<
          TLogTags,
          TNetworkTags,
          TUser,
          TBeginCheckout,
          TPurchase,
          TEvent
        >[],
  )
  constructor(
    config?:
      | EmitIoStrategyConfig<TEvent, TUser>
      | LoggerStrategyConstructor<
          TLogTags,
          TNetworkTags,
          TUser,
          TBeginCheckout,
          TPurchase,
          TEvent
        >[],
  ) {
    const { state } = this

    if (!config) return

    if (Array.isArray(config)) {
      console.warn(
        '[EmitIoStrategy] LoggerStrategyConstructor array is deprecated; pass EmitIoStrategyConfig with AnalyticsProvider instances. It will be removed in a future major version.',
      )
      for (const injector of config) {
        if (injector.enabled) {
          state.legacyStrategies.push(injector.class)
          const id = injector.class.getId?.()
          if (id) {
            state.legacyStrategyMap.set(id, injector.class)
          }
        }
      }
    } else {
      if (config.providers) {
        state.providers.push(...config.providers.filter((p) => p.enabled))
      }
      if (config.transports) {
        state.transports.push(...config.transports)
      }
      if (config.plugins) {
        state.plugins.push(...config.plugins)
      }
      if (config.mask !== undefined) {
        state.mask = config.mask ? mask(config.mask === true ? {} : config.mask) : undefined
      }
      if (config.emitAppOpenOnInit !== undefined) {
        state.emitAppOpenOnInit = config.emitAppOpenOnInit
      }
      if (config.preInitBuffer) {
        state.preInitBufferSize = config.preInitBuffer.size ?? 100
        state.preInitBuffer = []
      }
      if (config.consent) {
        state.consent = mergeConsent(state.consent, config.consent)
      }
    }
  }

  /**
   * Updates consent for this emitter, its parent and all children. Keys that are missing, undefined
   * or null keep their current value.
   */
  setConsent(state: Partial<ConsentState>): void {
    this.state.consent = mergeConsent(this.state.consent, state)
  }

  getConsent(): ConsentState {
    return { ...this.state.consent }
  }

  /**
   * Runs an analytics call if consent allows it, or buffers it until init(). Replaying goes through
   * here again, so consent revoked in the meantime discards the buffered call.
   */
  private track(fn: () => void): void {
    if (this.state.consent.analytics === false) return
    if (this.state.preInitBuffer) this.buffer(fn)
    else fn()
  }

  private buffer(fn: () => void): void {
    const { preInitBuffer, preInitBufferSize } = this.state
    if (!preInitBuffer) return
    if (preInitBuffer.length >= preInitBufferSize) preInitBuffer.shift()
    preInitBuffer.push(fn)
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

  private runPipeline(entry: LogEntry, plugins: Plugin[]): LogEntry | null {
    let current: LogEntry | null = entry
    try {
      for (const plugin of plugins) {
        current = plugin(current)
        if (!current) return null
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
  child(
    bindings: Record<string, unknown>,
  ): EmitIoStrategy<TLogTags, TNetworkTags, TUser, TBeginCheckout, TPurchase, TEvent> {
    const c = new EmitIoStrategy<TLogTags, TNetworkTags, TUser, TBeginCheckout, TPurchase, TEvent>()
    c.state = this.state
    c.bindings = { ...this.bindings, ...bindings }
    bindRequest(c, getBoundRequest(this))
    return c
  }

  /**
   * Adds fields to the entry that ends the current request (`request-complete`, `request-failed` or
   * `request-aborted`), so that one entry tells the whole story. Plain objects are merged, anything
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

  private createEntry(
    level: LogLevelEnum,
    message: string,
    context?: Record<string, unknown>,
    error?: Error,
  ): LogEntry {
    const alsCtx = getContext()
    const hasAlsCtx = alsCtx !== undefined && Object.keys(alsCtx).length > 0
    const hasBindings = Object.keys(this.bindings).length > 0
    return {
      level,
      message,
      timestamp: new Date(),
      context:
        hasAlsCtx || hasBindings || context !== undefined
          ? { ...alsCtx, ...this.bindings, ...context }
          : undefined,
      error,
    }
  }

  private emitToTransports(entry: LogEntry): void {
    const { plugins, mask: maskPlugin } = this.state
    let processed = this.runPipeline(entry, plugins)
    if (processed && maskPlugin) processed = this.runPipeline(processed, [maskPlugin])
    if (!processed) return
    const safe = processed

    for (const transport of this.state.transports) {
      guard(`[EmitIoStrategy] transport error in ${transport.name}.log:`, () => {
        if (transport.enabled !== false && safe.level >= transport.minLevel) {
          return transport.log(safe)
        }
      })
    }
  }

  // ============================================================
  // Log Level-based methods (v2 API) — NOT buffered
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

  private executeOnLegacy(
    methodName: string,
    callback: (
      strategy: LoggerStrategyType<
        TLogTags,
        TNetworkTags,
        TUser,
        TBeginCheckout,
        TPurchase,
        TEvent
      >,
    ) => unknown,
  ): Array<Promise<void> | undefined> {
    return this.state.legacyStrategies.map((strategy) =>
      guard(`[EmitIoStrategy] legacy error in ${methodName}:`, () => callback(strategy)),
    )
  }

  private executeOnAll(
    methodName: string,
    legacyFn: (
      s: LoggerStrategyType<TLogTags, TNetworkTags, TUser, TBeginCheckout, TPurchase, TEvent>,
    ) => unknown,
    providerFn: (p: AnalyticsProvider<TEvent, TUser>) => unknown,
  ): Array<Promise<void> | undefined> {
    return [
      ...this.executeOnLegacy(methodName, legacyFn),
      ...this.executeOnProviders(methodName, providerFn),
    ]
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
    this.executeOnAll(
      'error',
      (s) => s.error?.('EmitIoStrategy', methodName, false, new Error(message)),
      (p) => p.error?.('EmitIoStrategy', methodName, false, new Error(message)),
    )
  }

  // ============================================================
  // error() — log-level only (v3 API)
  // ============================================================

  /** Pass an Error as `context.err` to report its stack: `error('...', { err })`. */
  error(message: string, context?: Record<string, unknown>): void {
    this.emitWithErr(LogLevelEnum.ERROR, message, context)
  }

  // ============================================================
  // captureError() — analytics error (v3 API, replaces error overload)
  // ============================================================

  captureError(
    feature: string,
    name: string,
    critical: boolean,
    err: Error,
    extra?: Record<string, unknown>,
  ): void {
    // Always emit to transport (structural log) regardless of consent
    const message = `[${feature}] ${name}`
    this.emitToTransports(
      this.createEntry(LogLevelEnum.ERROR, message, { ...extra, critical }, err),
    )
    // Analytics error gate: only call providers if errors consent is granted
    if (this.state.consent.errors === false) return
    const safe = this.preparePayload(message, extra, err)
    if (!safe) return
    const error = safe.error ?? err
    this.executeOnAll(
      'captureError',
      (s) => s.error?.(feature, name, critical, error, safe.payload),
      (p) => p.error?.(feature, name, critical, error, safe.payload),
    )
  }

  // ============================================================
  // Legacy analytics methods (backward compatible)
  // ============================================================

  /**
   * Initializes the providers once, replays the buffered calls and emits `app-open`. State is
   * shared with children, so calling it on any of them has the same effect.
   */
  init(): void {
    const { state } = this
    if (state.initialized) return
    state.initialized = true
    const buffered = state.preInitBuffer ?? []
    state.preInitBuffer = undefined

    this.executeOnAll(
      'init',
      (s) => s.init?.(),
      (p) => p.init?.(),
    )

    for (const fn of buffered) this.track(fn)

    if (state.emitAppOpenOnInit) {
      this.event('app-open' as any)
    }
  }

  log(name: TLogTags, properties?: Record<string, any>): void {
    const entry = this.createEntry(LogLevelEnum.INFO, String(name), properties)
    this.track(() => {
      const safe = this.preparePayload(String(name), properties)
      if (safe) this.executeOnLegacy('log', (s) => s.log?.(name, safe.payload))
      this.emitToTransports(entry)
    })
  }

  event<K extends keyof TEvent>(name: K, properties?: TEvent[K]): void {
    this.track(() => {
      const safe = this.preparePayload(String(name), properties)
      if (!safe) return
      this.executeOnAll(
        'event',
        (s) => s.event?.(name, safe.payload),
        (p) => p.event?.(name, safe.payload),
      )
    })
  }

  network(name: TNetworkTags, properties?: Record<string, any>): void {
    this.track(() => {
      const safe = this.preparePayload(String(name), properties)
      if (safe) this.executeOnLegacy('network', (s) => s.network?.(name, safe.payload))
    })
  }

  // ============================================================
  // info() — log-level only (v3 API)
  // ============================================================

  info(message: string, context?: Record<string, unknown>): void {
    this.emitToTransports(this.createEntry(LogLevelEnum.INFO, message, context))
  }

  // ============================================================
  // logFeature() — analytics info (v3 API, replaces info overload)
  // ============================================================

  logFeature(
    feature: string,
    name: string,
    properties?: Record<string, any> | string | boolean,
  ): void {
    const message = `[${feature}] ${name}`
    const entry = this.createEntry(LogLevelEnum.INFO, message, { properties })
    this.track(() => {
      const safe = this.preparePayload(message, properties)
      if (!safe) return
      this.executeOnLegacy('info', (s) => s.info?.(feature, name, safe.payload))
      this.emitToTransports({ ...entry, context: { ...entry.context, properties: safe.payload } })
    })
  }

  logScreen(screenName: string, params?: Record<string, any>): void {
    this.track(() => {
      const safe = this.preparePayload(screenName, params)
      if (!safe) return
      this.executeOnAll(
        'screen',
        (s) => s.logScreen?.(screenName, safe.payload),
        (p) => p.screen?.(screenName, safe.payload),
      )
    })
  }

  setUserId(userId: string): void {
    this.track(() => {
      this.executeOnLegacy('setUserId', (s) => s.setUserId?.(userId))
    })
  }

  /** The value is identity data: plugins such as redact() do not see it. */
  setUserProperty(name: string, value: Record<string, any>): void {
    this.track(() => {
      this.executeOnLegacy('setUserProperty', (s) => s.setUserProperty?.(name, value))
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

      this.executeOnAll(
        'identify',
        (s) => s.setUser?.(properties),
        (p) => p.identify?.(properties),
      )
    })
  }

  /** The properties are identity data: plugins such as redact() do not see them. */
  setUserProperties(properties: Record<string, any>): void {
    this.track(() => {
      if (!properties || Object.keys(properties).length === 0) {
        return
      }

      this.executeOnLegacy('setUserProperties', (s) => s.setUserProperties?.(properties))
    })
  }

  logBeginCheckout(checkoutId: string, params: TBeginCheckout): void {
    this.track(() => {
      if (!checkoutId) {
        this.reportInvalid('logBeginCheckout', 'Checkout ID is required')
        return
      }

      const safe = this.preparePayload('logBeginCheckout', params)
      if (!safe) return
      this.executeOnLegacy('logBeginCheckout', (s) =>
        s.logBeginCheckout?.(checkoutId, safe.payload),
      )
    })
  }

  logPaymentSuccess(checkoutId: string, params: TPurchase): void {
    this.track(() => {
      if (!checkoutId || !params?.type) {
        this.reportInvalid('logPaymentSuccess', 'Checkout ID and payment type are required')
        return
      }

      const safe = this.preparePayload('logPaymentSuccess', params)
      if (!safe) return
      this.executeOnLegacy('logPaymentSuccess', (s) =>
        s.logPaymentSuccess?.(checkoutId, safe.payload),
      )
    })
  }

  private async flushProviders(): Promise<void> {
    const flushes = this.executeOnAll(
      'flush',
      (s) => s.flush?.(),
      (p) => p.flush?.(),
    )
    if (await settlesWithin(Promise.all(flushes), PROVIDER_FLUSH_TIMEOUT_MS)) return
    console.error(
      `[EmitIoStrategy] a provider did not finish flush() in ${PROVIDER_FLUSH_TIMEOUT_MS} ms`,
    )
  }

  /**
   * Flushes providers and transports. Resolves when all have settled, waiting at most 5 seconds for
   * the providers, and never rejects.
   */
  async flush(): Promise<void> {
    await Promise.all([this.flushProviders(), ...this.executeOnTransports('flush')])
  }

  /** Flushes everything, then closes every transport. Never rejects. */
  async close(): Promise<void> {
    await this.flush()
    await Promise.all(this.executeOnTransports('close'))
  }

  /** Forgets the user on every provider. */
  reset(): void {
    const reset = () => {
      this.executeOnAll(
        'reset',
        (s) => s.reset?.(),
        (p) => p.reset?.(),
      )
    }
    reset()
    // Again after a buffered setUser() is replayed, or init() would identify the user once more
    this.buffer(reset)
  }

  getStrategy(
    id: string,
  ):
    | AnalyticsProvider<TEvent, TUser>
    | LoggerStrategyType<TLogTags, TNetworkTags, TUser, TBeginCheckout, TPurchase, TEvent>
    | undefined {
    const fromProviders = this.providers.find((p) => p.name === id)
    if (fromProviders) return fromProviders
    return this.state.legacyStrategyMap.get(id)
  }

  hasStrategy(id: string): boolean {
    return this.providers.some((p) => p.name === id) || this.state.legacyStrategyMap.has(id)
  }
}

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
export { getContext, runWithContext } from './context.js'
export type { DevToolsTransportOptions } from './devtools-transport.js'
export { DevToolsTransport } from './devtools-transport.js'
export type { EmitErrorOptions } from './error.js'
export { createError, EmitError } from './error.js'
// Must stay `export *`: see event-registry.ts
export * from './event-registry.js'
export type { HTTPTransportOptions } from './http-transport.js'
export { HTTPTransport } from './http-transport.js'
export type { JSONTransportOptions } from './json-transport.js'
export { JSONTransport } from './json-transport.js'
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
  StartRequestOptions,
} from './request.js'
export { instrumentFetch, startRequest, whenResponseEnds } from './request.js'
// Re-export all public types
export type {
  AnalyticsProvider,
  BeginCheckoutEvent,
  CheckoutData,
  ConsentState,
  EmitIoStrategyConfig,
  EVENT_TAGS,
  Item,
  LOG_TAGS,
  LogEntry,
  LoggerStrategyConstructor,
  LoggerStrategyType,
  LogItem,
  LogLevel,
  NETWORK_ANALYTICS_TAGS,
  PaymentData,
  Plugin,
  PurchaseLogEvent,
  RegisteredEvents,
  Transport,
  User,
} from './types.js'
export { LEVEL_LABELS, LogLevel as LogLevelEnum, resolveEnabled } from './types.js'
/** @deprecated Use EmitIoStrategyConfig instead */
export type { EmitIoStrategyConfig as LoggerConfig }
/** @deprecated Use EmitIoStrategy instead */
export { EmitIoStrategy as LoggerStrategy }
