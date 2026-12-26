import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { parseFieldType, toTsString } from './field-type.js'
import type { ParsedEvent, ParsedField } from './types.js'

const FIELD_RE = /^(\w+)(\?)?$/
const PROPERTY_KEYS = ['type', 'items', 'enum', 'required', 'pii', 'description']
const NESTED_EXAMPLE = '{ type: string, required: true }'

type Mapping = Record<string, unknown>

function isMapping(value: unknown): value is Mapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseSchema(filePath: string): ParsedEvent[] {
  const schema = yaml.load(readFileSync(filePath, 'utf-8'))

  if (!isMapping(schema) || !schema.events) {
    throw new Error(`Invalid schema: expected top-level "events" key`)
  }
  if (!isMapping(schema.events)) {
    throw new Error(`Invalid schema: "events" must map event names to their properties`)
  }

  return Object.entries(schema.events).map(([name, event]) => parseEvent(name, event))
}

function parseFieldName(key: string): { name: string; optional: boolean } {
  const match = key.match(FIELD_RE)
  if (!match) {
    throw new Error(`Invalid field name: "${key}" (use letters, digits and underscores)`)
  }
  return { name: match[1], optional: !!match[2] }
}

function parseDescription(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'object') throw new Error('"description" must be text')
  return String(value).trim()
}

function parseFlag(property: Mapping, key: 'required' | 'pii'): boolean | undefined {
  const value = property[key]
  if (value !== undefined && typeof value !== 'boolean') {
    throw new Error(`"${key}" must be true or false`)
  }
  return value
}

function parseEnumType(values: unknown, type: unknown): string {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('"enum" must be a non-empty list')
  }
  if (values.every((v) => typeof v === 'string') && (type === undefined || type === 'string')) {
    return values.map(toTsString).join(' | ')
  }
  const isNumeric = type === 'integer' ? Number.isInteger : Number.isFinite
  if (values.every(isNumeric) && (type === undefined || type === 'number' || type === 'integer')) {
    return values.join(' | ')
  }
  throw new Error('"enum" values must all be strings, or all numbers, and match "type"')
}

function parsePropertyType(property: Mapping): string {
  const { type, items } = property
  if (items !== undefined && type !== 'array') {
    throw new Error('"items" is only valid with "type: array"')
  }
  if (property.enum !== undefined) return parseEnumType(property.enum, type)

  if (typeof type !== 'string') throw new Error(`missing "type", expected ${NESTED_EXAMPLE}`)
  if (items !== undefined && typeof items !== 'string') {
    throw new Error('"items" must be a type name such as "items: string"')
  }
  const declared = items === undefined ? type : items.includes('|') ? `(${items})[]` : `${items}[]`
  if (parseFieldType(declared).kind === 'other') {
    throw new Error(
      `unsupported type "${items ?? type}" (use string, number, integer, boolean, array or object)`,
    )
  }
  return declared
}

function parseNestedField(key: string, property: unknown): ParsedField {
  if (!isMapping(property)) throw new Error(`expected a mapping such as ${NESTED_EXAMPLE}`)

  const unknownKey = Object.keys(property).find((k) => !PROPERTY_KEYS.includes(k))
  if (unknownKey !== undefined) {
    throw new Error(`unknown key "${unknownKey}" (allowed: ${PROPERTY_KEYS.join(', ')})`)
  }

  const { name, optional } = parseFieldName(key)
  const required = parseFlag(property, 'required')
  if (optional && required) throw new Error('"?" contradicts "required: true"')

  return {
    name,
    type: parsePropertyType(property),
    optional: !required,
    description: parseDescription(property.description),
    pii: parseFlag(property, 'pii'),
  }
}

function parseFlatField(key: string, value: unknown): ParsedField {
  if (isMapping(value)) {
    throw new Error(`put mappings under "properties:", or use the short form "${key}: string"`)
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`expected a type name such as "${key}: string"`)
  }
  const { name, optional } = parseFieldName(key)
  return { name, type: value, optional }
}

/** `description: string` declares a field called description; other text describes the event. */
function isEventDescription(key: string, value: unknown): boolean {
  return (
    key === 'description' && !['string', 'number', 'integer', 'boolean'].includes(value as string)
  )
}

function parseEvent(name: string, event: unknown): ParsedEvent {
  const fail = (message: string): never => {
    throw new Error(`Invalid schema: event '${name}'${message}`)
  }
  const within = <T>(property: string, parse: () => T): T => {
    try {
      return parse()
    } catch (error) {
      return fail(` property '${property}': ${(error as Error).message}`)
    }
  }

  // `app_open:` with nothing below it is an event without properties.
  const body = event ?? {}
  if (!isMapping(body)) return fail(' must be a mapping of properties')

  // A flat field may itself be called "properties", in which case its value is a type name.
  const nested =
    'properties' in body && typeof body.properties !== 'string' ? (body.properties ?? {}) : null

  let description: string | undefined
  const fields: ParsedField[] = []

  for (const [key, value] of Object.entries(body)) {
    if (nested ? key === 'description' : isEventDescription(key, value)) {
      description = within(key, () => parseDescription(value))
    } else if (!nested) {
      fields.push(within(key, () => parseFlatField(key, value)))
    } else if (key !== 'properties') {
      fail(`: unexpected key '${key}' next to "properties", move it under "properties"`)
    }
  }

  if (nested) {
    if (!isMapping(nested)) return fail(': "properties" must be a mapping')
    for (const [key, value] of Object.entries(nested)) {
      fields.push(within(key, () => parseNestedField(key, value)))
    }
  }

  const names = fields.map((f) => f.name)
  const duplicate = names.find((n, i) => names.indexOf(n) !== i)
  if (duplicate !== undefined) fail(` property '${duplicate}' is declared twice`)

  return { name, description, fields }
}
