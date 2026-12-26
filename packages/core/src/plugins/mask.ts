import { shallowCopy, toSerialized } from '../copy.js'
import { ERROR_DETAILS } from '../error.js'
import type { Plugin } from '../types.js'

export type MaskOptions = {
  /** Mask email addresses, e.g. `a***@***.com` (default true) */
  email?: boolean
  /** More key names whose value is replaced, in any case, e.g. `['cpf', 'birthDate']` */
  keys?: string[]
}

const REDACTED = '[REDACTED]'
const SECRET_NAME =
  'password|passwd|passphrase|secret|token|api[-_]?key|private[-_]?key|access[-_]?key|authorization|cookies?|cvv|cvc'
const SECRET_KEY = new RegExp(`(?:${SECRET_NAME})$`, 'i')

// Every repetition before a required character is bounded, so that no input is slow to scan
const EMAIL = /([\w%+-])[\w.%+-]{0,63}@[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){0,8}(\.[a-z]{2,24})\b/gi
const CARD = /(?<![\w.-])[2-6](?:[ -]?\d){13,15}(?![\w-]|\.\d)/g
/**
 * Only 19 digits, and only the issuers that have such cards: ids of 17 and 18 digits are common, and
 * one in ten passes the checksum.
 */
const LONG_CARD =
  /(?<![\w.-])(?=(?:4|6[ -]?(?:2|5|4[ -]?[4-9]|0[ -]?1[ -]?1)|3[ -]?5))\d(?:[ -]?\d){18}(?![\w-]|\.\d)/g
const SECRETS: Array<[pattern: RegExp, replacement: string]> = [
  [
    /-----BEGIN ([A-Z ]{0,40}PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g,
    `-----BEGIN $1-----${REDACTED}`,
  ],
  [/\beyJ[\w-]{5,}\.eyJ[\w-]+\.[\w-]*/g, 'eyJ***'],
  [/(authorization["']?\s{0,4}[:=]\s{0,4}["']?Bearer +)[\w.~+/=-]{8,}/gi, '$1***'],
  // Elsewhere a token is told from prose by a digit, by more letters in a row than any word has, or
  // by going from lower to upper case three times
  [
    /\b([Bb]earer|BEARER) +(?=[^\s"']{0,200}\d|[A-Za-z]{24}|(?:[\w.~+/=-]{0,20}?[a-z][A-Z]){3})[\w.~+/=-]{8,}/g,
    '$1 ***',
  ],
  [/\b([rs]k_live_|gh[opsur]_|github_pat_|xox[abp]-|xapp-)[\w-]{16,}/g, '$1***'],
  [
    /\b(sk-ant-|sk-proj-|sk-|npm_|AKIA|ASIA|AIza)(?=[\w-]{0,60}\d|[A-Za-z]{24}|[A-Z]{16}\b|(?:[\w-]{0,20}?[a-z][A-Z]){3})[\w-]{16,}/g,
    '$1***',
  ],
  [/(:\/\/[^\s:/?#@]{0,200}):[^\s/?#@]{1,200}@/g, '$1:***@'],
  // In a query string, a form body or a message: `password=hunter2`
  [new RegExp(`\\b([\\w-]{0,40}(?:${SECRET_NAME})=)[^\\s&#"',;]+`, 'gi'), `$1${REDACTED}`],
]
/** What any of the patterns above needs, to skip most strings with one scan */
const SUSPECT =
  /[@=]|eyJ|(?:\d[ -]?){13}\d|:\/\/|bearer |private key|sk-|k_live_|gh[opsur]_|github_pat_|npm_|xox|xapp-|AKIA|ASIA|AIza/i

/** The checksum of card numbers. Order numbers and ids pass it only by chance. */
function passesLuhn(number: string): boolean {
  let sum = 0
  let double = false
  for (let i = number.length - 1; i >= 0; i--) {
    const digit = number.charCodeAt(i) - 48
    if (digit < 0) continue // space or dash
    const value = double ? digit * 2 : digit
    sum += value > 9 ? value - 9 : value
    double = !double
  }
  return sum % 10 === 0
}

const maskCard = (match: string) =>
  passesLuhn(match) ? `****${match.replace(/\D/g, '').slice(-4)}` : match
const maskCards = (text: string) => text.replace(CARD, maskCard).replace(LONG_CARD, maskCard)

/**
 * Replaces credentials, card numbers and email addresses anywhere in an entry: message, context and
 * error, including its stack and `cause`. The emitter runs it by default after the other plugins;
 * see the `mask` option.
 *
 * - The value of a key that ends in `password`, `secret`, `token`, `apiKey`, `authorization`,
 *   `cookie` and similar becomes `[REDACTED]`. Booleans, null and empty strings stay.
 * - In any text: private keys, JWTs, bearer tokens, keys of common providers, passwords in URLs,
 *   `token=...`, card numbers with a valid checksum and email addresses.
 *
 * It is a safety net: it cannot recognize a secret without a known name or format. Caller objects
 * are never mutated, and analytics payloads are not masked, see `redact()`.
 */
export function mask(options: MaskOptions = {}): Plugin {
  const { email = true } = options
  const extraKeys = new Set(options.keys?.map((key) => key.toLowerCase()))
  // The same few keys come in every entry. Limited, because keys may also be ids.
  const knownKeys = new Map<string, boolean>()
  function isSecretKey(key: string): boolean {
    let isSecret = knownKeys.get(key)
    if (isSecret === undefined) {
      isSecret = SECRET_KEY.test(key) || extraKeys.has(key.toLowerCase())
      if (knownKeys.size < 1000) knownKeys.set(key, isSecret)
    }
    return isSecret
  }

  function maskText(text: string): string {
    if (!SUSPECT.test(text)) return text
    let result = text
    for (const [pattern, replacement] of SECRETS) result = result.replace(pattern, replacement)
    result = maskCards(result)
    return email ? result.replace(EMAIL, '$1***@***$2') : result
  }

  /**
   * `seen` has the result for every object of the entry, so that a shared one is masked once. While
   * an object is being masked it is '[Circular]': the copy of a cycle would lead back to the
   * original values.
   */
  function maskField(key: string, value: unknown, seen: Map<object, unknown>): unknown {
    if (!isSecretKey(key)) return maskValue(value, key, seen)
    return value == null || value === '' || typeof value === 'boolean' ? value : REDACTED
  }

  /** Copy-on-write: returns `value` itself when there is nothing to mask in it. */
  function maskValue(value: unknown, key: string, seen: Map<object, unknown>): unknown {
    if (typeof value === 'string') return maskText(value)
    if (typeof value === 'number' || typeof value === 'bigint') {
      if (value < 1e13 || (typeof value === 'number' && !Number.isSafeInteger(value))) return value
      const text = String(value)
      const masked = maskCards(text)
      return masked === text ? value : masked
    }
    if (typeof value !== 'object' || value === null) return value
    if (value instanceof Date || ArrayBuffer.isView(value)) return value
    if (seen.has(value)) return seen.get(value)

    seen.set(value, '[Circular]')
    const json = toSerialized(value, key)
    if (json !== value) {
      const masked = maskValue(json, key, seen)
      // Another key may get another answer
      seen.delete(value)
      return masked
    }
    const masked = value instanceof Error ? maskError(value, seen) : maskObject(value, seen)
    seen.set(value, masked)
    return masked
  }

  function maskObject(value: object, seen: Map<object, unknown>): unknown {
    const mask = Array.isArray(value) ? maskItem : maskField
    let copy: any
    for (const key of Object.keys(value)) {
      const current = (value as Record<string, unknown>)[key]
      const masked = mask(key, current, seen)
      if (masked === current) continue
      copy ??= shallowCopy(value)
      copy[key] = masked
    }
    return copy ?? value
  }

  const maskItem: typeof maskField = (key, value, seen) => maskValue(value, key, seen)

  function maskError(error: Error, seen: Map<object, unknown>): Error {
    let copy: any
    const keys = ['message', 'stack', 'cause', ...ERROR_DETAILS, ...Object.keys(error)]
    for (const key of new Set(keys)) {
      const current = (error as unknown as Record<string, unknown>)[key]
      const masked = maskField(key, current, seen)
      if (masked === current) continue
      copy ??= shallowCopy(error)
      copy[key] = masked
    }
    return copy ?? error
  }

  return (entry) => {
    const seen = new Map<object, unknown>()
    const message = maskText(entry.message)
    const context = maskValue(entry.context, 'context', seen) as typeof entry.context
    const error = entry.error && (maskValue(entry.error, 'error', seen) as Error)
    if (message === entry.message && context === entry.context && error === entry.error) {
      return entry
    }
    return { ...entry, message, context, error }
  }
}
