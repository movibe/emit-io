import type { LogLine } from './files.js'

const HIDDEN = '[text]'
const MAX_DEPTH = 4

/** Words made of letters only: `card_declined` has two, `cus_9sX2` has one, `requestId` has two. */
const countWords = (text: string) =>
  text
    .split(/[^A-Za-z0-9]+/)
    .filter((part) => !/\d/.test(part))
    .flatMap((part) => part.match(/[A-Z]?[a-z]+|[A-Z]+/g) ?? []).length

/** An id, a code or a name. A sentence is not one, also when it is written with_other_separators. */
const keep = (text: string, maxWords: number) =>
  /^[\w.:-]{1,40}$/.test(text) && countWords(text) <= maxWords ? text : HIDDEN

const keepName = (text: string) => keep(text, 5)

function keepValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return keep(value, 2)
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return `[${value.length} items]`
  return depth < MAX_DEPTH ? keepFields(value, depth + 1) : HIDDEN
}

const keepFields = (fields: object, depth = 0) =>
  Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [keepName(key), keepValue(value, depth)]),
  )

/**
 * The entry without what somebody outside may have written as a sentence: only names, numbers,
 * short ids and codes are left.
 */
export function withoutText({ level, msg, time, context, error }: LogLine): LogLine {
  const date = new Date(time)
  return {
    level,
    msg: keepName(msg),
    time: Number.isNaN(date.getTime()) ? HIDDEN : date.toISOString(),
    context: context && keepFields(context),
    error: error && { name: keepName(String(error.name)), message: HIDDEN },
  }
}
