import type { LogLine } from './files.js'

const HIDDEN = '[text]'
const MAX_DEPTH = 4
// msg and the keys of the context come from the code of the app, values often do not
const NAME_WORDS = 4
const VALUE_WORDS = 2

/**
 * `card_declined` and `requestId` have two words. Next to digits only runs of five letters count:
 * random ids such as `cus_NffrFeUfNV2Hib` have shorter ones, `ignore1previous2` does not.
 */
const getWords = (text: string) =>
  text.split(/[^A-Za-z0-9]+/).flatMap((part) => {
    const words = part.match(/[A-Z]?[a-z]+|[A-Z]+/g) ?? []
    return /\d/.test(part) ? words.filter((word) => word.length >= 5) : words
  })

/** An id, a code or a name. A sentence is not one, also when it is written with_other_separators. */
function keep(text: string, maxWords: number): string {
  if (!/^[\w.:-]{1,40}$/.test(text)) return HIDDEN
  const words = getWords(text)
  // A longer word is several ones without a separator
  return words.length <= maxWords && words.every((word) => word.length <= 16) ? text : HIDDEN
}

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function keepValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return keep(value, VALUE_WORDS)
  if (Array.isArray(value)) return `[${value.length} items]`
  if (!isObject(value)) return value
  return depth < MAX_DEPTH ? keepFields(value, depth + 1) : HIDDEN
}

function keepFields(fields: object, depth = 0): Record<string, unknown> {
  let hidden = 0
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => {
      const name = keep(key, depth === 0 ? NAME_WORDS : VALUE_WORDS)
      // Two hidden keys would be the same one
      const isRepeated = name === HIDDEN && ++hidden > 1
      return [isRepeated ? `[text ${hidden}]` : name, keepValue(value, depth)]
    }),
  )
}

/**
 * The entry without what somebody outside may have written as a sentence: only names, numbers,
 * short ids and codes are left.
 */
export function withoutText({ level, msg, time, context, error, ...rest }: LogLine): LogLine {
  const date = new Date(time)
  const { stack: _stack, ...details } = isObject(error) ? error : {}
  return {
    ...keepFields(rest),
    level,
    msg: keep(msg, NAME_WORDS),
    time: Number.isNaN(date.getTime()) ? HIDDEN : date.toISOString(),
    context: isObject(context) ? keepFields(context) : undefined,
    error: error && {
      ...keepFields(details),
      name: keep(String(details.name), NAME_WORDS),
      message: HIDDEN,
    },
  }
}
