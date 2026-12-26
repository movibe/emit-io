import type { Plugin } from '../types.js'
import { shallowCopy } from './redact.js'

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
  // Elsewhere a digit, or more letters in a row than any word has, tells a token from prose
  [/\b(Bearer) +(?=[^\s"']{0,200}\d|[a-z]{24})[\w.~+/=-]{8,}/gi, '$1 ***'],
  [/\b([rs]k_live_|gh[opsur]_|github_pat_|xox[abp]-|xapp-)[\w-]{16,}/g, '$1***'],
  [
    /\b(sk-ant-|sk-proj-|sk-|npm_|AKIA|ASIA|AIza)(?=[\w-]{0,60}\d|[A-Za-z]{24}|[A-Z]{16}\b)[\w-]{16,}/g,
    '$1***',
  ],
  [/(:\/\/[^\s:/?#@]{0,200}):[^\s/?#@]{1,200}@/g, '$1:***@'],
  // In a query string, a form body or a message: `password=hunter2`
  [new RegExp(`\\b([\\w-]{0,40}(?:${SECRET_NAME})=)[^\\s&#"',;]+`, 'gi'), `$1${REDACTED}`],
]
/** What any of the patterns above needs, to skip most strings with one scan */
const SUSPECT =
  /[@=]|eyJ|\d{4}|:\/\/|bearer |private key|sk-|k_live_|gh[opsur]_|github_pat_|npm_|xox|xapp-|AKIA|ASIA|AIza/i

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
    result = result.replace(CARD, maskCard).replace(LONG_CARD, maskCard)
    return email ? result.replace(EMAIL, '$1***@***$2') : result
  }

  function maskField(key: string, value: unknown, ancestors: object[]): unknown {
    if (!isSecretKey(key)) return maskValue(value, ancestors)
    return value == null || value === '' || typeof value === 'boolean' ? value : REDACTED
  }

  /** Copy-on-write: returns `value` itself when there is nothing to mask in it. */
  function maskValue(value: unknown, ancestors: object[]): unknown {
    if (typeof value === 'string') return maskText(value)
    if (typeof value === 'number') {
      if (value < 1e13 || !Number.isSafeInteger(value)) return value
      const text = String(value)
      const masked = text.replace(CARD, maskCard)
      return masked === text ? value : masked
    }
    if (typeof value !== 'object' || value === null) return value
    if (value instanceof Date || ArrayBuffer.isView(value)) return value
    // The copy of a cycle would lead back to the original values
    if (ancestors.includes(value)) return '[Circular]'

    ancestors.push(value)
    const masked = maskObject(value, ancestors)
    ancestors.pop()
    return masked
  }

  function maskObject(value: object, ancestors: object[]): unknown {
    if (value instanceof Error) return maskError(value, ancestors)
    if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
      // What will be serialized, which may hide fields on purpose
      const json = (value as { toJSON(): unknown }).toJSON()
      if (json !== value) return maskValue(json, ancestors)
    }

    let copy: any
    for (const key of Object.keys(value)) {
      const current = (value as Record<string, unknown>)[key]
      const masked = Array.isArray(value)
        ? maskValue(current, ancestors)
        : maskField(key, current, ancestors)
      if (masked === current) continue
      copy ??= shallowCopy(value)
      copy[key] = masked
    }
    return copy ?? value
  }

  function maskError(error: Error, ancestors: object[]): Error {
    let copy: any
    for (const key of new Set(['message', 'stack', 'cause', ...Object.keys(error)])) {
      const current = (error as unknown as Record<string, unknown>)[key]
      const masked = maskField(key, current, ancestors)
      if (masked === current) continue
      copy ??= shallowCopy(error)
      copy[key] = masked
    }
    return copy ?? error
  }

  return (entry) => {
    const message = maskText(entry.message)
    const context = maskValue(entry.context, []) as typeof entry.context
    const error = entry.error && maskError(entry.error, [entry.error])
    if (message === entry.message && context === entry.context && error === entry.error) {
      return entry
    }
    return { ...entry, message, context, error }
  }
}
