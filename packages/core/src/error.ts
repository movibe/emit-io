export type EmitErrorOptions = {
  message: string
  /** Stable identifier to search and alert on, e.g. `'PAYMENT_DECLINED'` */
  code?: string
  /** HTTP status to answer with */
  status?: number
  /** What caused it, in words that whoever reads the log can act on */
  why?: string
  /** What to do about it */
  fix?: string
  /** Documentation or runbook */
  link?: string
  cause?: unknown
}

/** An error that explains itself in the log. Create it with `createError()`. */
export class EmitError extends Error {
  override readonly name = 'EmitError'
  declare readonly code?: string
  declare readonly status?: number
  declare readonly why?: string
  declare readonly fix?: string
  declare readonly link?: string

  constructor({ message, cause, ...details }: EmitErrorOptions) {
    super(message, cause === undefined ? undefined : { cause })
    Object.assign(this, details)
  }
}

/**
 * Creates an error with the cause and the fix next to it, for people and AI agents that read the
 * log. Every transport reports the extra fields.
 *
 * ```ts
 * throw createError({
 *   message: 'Payment failed',
 *   code: 'PAYMENT_DECLINED',
 *   status: 402,
 *   why: 'The issuer declined the card',
 *   fix: 'Ask for another payment method',
 *   cause: err,
 * })
 * ```
 */
export function createError(options: EmitErrorOptions): EmitError {
  return new EmitError(options)
}

export const ERROR_DETAILS = ['code', 'status', 'why', 'fix', 'link'] as const

export type ErrorDetails = Partial<Record<(typeof ERROR_DETAILS)[number], string | number>>

/** The fields of `createError()` present in an error of any class, such as the `code` of Node.js. */
export function getErrorDetails(error: Error): ErrorDetails {
  const details: ErrorDetails = {}
  for (const key of ERROR_DETAILS) {
    const value = (error as unknown as Record<string, unknown>)[key]
    if (typeof value === 'string' || typeof value === 'number') details[key] = value
  }
  return details
}
