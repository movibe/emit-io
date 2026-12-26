export type FieldShape =
  | { kind: 'string' | 'number' | 'integer' | 'boolean' | 'object' }
  | { kind: 'enum'; values: string[] | number[] }
  | { kind: 'array'; items?: FieldShape }
  /** Any other TypeScript type expression, passed through to the generated code. */
  | { kind: 'other' }

const STRING_LITERAL = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`
const NUMBER_LITERAL = String.raw`-?\d+(?:\.\d+)?`

const unionOf = (literal: string) =>
  new RegExp(String.raw`^\|?\s*(?:${literal})(?:\s*\|\s*(?:${literal}))*$`)

const STRING_UNION = unionOf(STRING_LITERAL)
const NUMBER_UNION = unionOf(NUMBER_LITERAL)

function parseStringLiteral(literal: string): string {
  const body = literal
    .slice(1, -1)
    .replace(/\\.|"/g, (m) => (m === '"' ? '\\"' : m === "\\'" ? "'" : m))
  return JSON.parse(`"${body}"`)
}

/** Interpret the `type` of a parsed field. Every output format derives from this. */
export function parseFieldType(raw: string): FieldShape {
  const type = raw.trim()

  switch (type) {
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
    case 'object':
    case 'array':
      return { kind: type }
  }

  if (NUMBER_UNION.test(type)) {
    const values = type.match(new RegExp(NUMBER_LITERAL, 'g')) ?? []
    return { kind: 'enum', values: [...new Set(values.map(Number))] }
  }
  if (STRING_UNION.test(type)) {
    const literals = type.match(new RegExp(STRING_LITERAL, 'g')) ?? []
    try {
      return { kind: 'enum', values: [...new Set(literals.map(parseStringLiteral))] }
    } catch {
      return { kind: 'other' }
    }
  }

  const parenthesized = type.match(/^\((.+)\)\[\]$/s) ?? type.match(/^Array<(.+)>$/s)
  // `[]` binds tighter than `|`, so an unparenthesized element type cannot be a union.
  const itemType = parenthesized?.[1] ?? type.match(/^([^|]+)\[\]$/s)?.[1]
  if (itemType !== undefined) {
    const items = parseFieldType(itemType)
    if (items.kind !== 'other') return { kind: 'array', items }
  }

  return { kind: 'other' }
}

export function toTsString(value: string): string {
  return `'${JSON.stringify(value).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`
}

function shapeToTs(shape: FieldShape): string | null {
  switch (shape.kind) {
    case 'integer':
      return 'number'
    case 'object':
      return 'Record<string, unknown>'
    case 'enum':
      return shape.values.map((v) => (typeof v === 'string' ? toTsString(v) : v)).join(' | ')
    case 'array': {
      const items = shape.items ? shapeToTs(shape.items) : 'string'
      return shape.items?.kind === 'enum' ? `(${items})[]` : `${items}[]`
    }
    case 'other':
      return null
    default:
      return shape.kind
  }
}

const INTEGER_KEYWORD = new RegExp(String.raw`${STRING_LITERAL}|\binteger\b(?!\s*\??:)`, 'g')

export function fieldTypeToTs(type: string): string {
  return (
    shapeToTs(parseFieldType(type)) ??
    type.replace(INTEGER_KEYWORD, (m) => (m === 'integer' ? 'number' : m))
  )
}

/** Equal for types that differ only in spelling: quotes, spacing or order of enum values. */
export function fieldTypeKey(type: string): string {
  const shape = parseFieldType(type)
  if (shape.kind === 'other') return type.trim()
  return JSON.stringify(shape, (key, value) => (key === 'values' ? [...value].sort() : value))
}
