import { type FieldShape, parseFieldType } from './field-type.js'
import { toFileName, uniqueNames } from './names.js'
import type { ParsedEvent, ParsedField } from './types.js'

export type AvroEnum = { type: 'enum'; name: string; namespace: string; symbols: string[] }

export type AvroType = string | AvroEnum | { type: 'array'; items: AvroType }

export type AvroField = {
  name: string
  type: AvroType | AvroType[]
  default?: unknown
  doc?: string
}

export type AvroRecord = {
  type: 'record'
  name: string
  doc?: string
  fields: AvroField[]
}

const AVRO_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

function toAvroName(name: string): string {
  const sanitized = name.replace(/[^A-Za-z0-9_]/g, '_')
  return AVRO_NAME.test(sanitized) ? sanitized : `_${sanitized}`
}

function shapeToAvro(shape: FieldShape, recordName: string, fieldName: string): AvroType {
  switch (shape.kind) {
    case 'number':
      return 'double'
    case 'integer':
      return 'long'
    case 'boolean':
      return 'boolean'
    case 'array':
      return {
        type: 'array',
        items: shape.items ? shapeToAvro(shape.items, recordName, fieldName) : 'string',
      }
    case 'enum': {
      const symbols = shape.values.filter((v) => typeof v === 'string')
      if (symbols.length === 0) return shape.values.every(Number.isInteger) ? 'long' : 'double'
      // Renaming a symbol would change the data, so values that are not Avro names stay strings.
      if (!symbols.every((s) => AVRO_NAME.test(s))) return 'string'
      // The namespace keeps enum `login` of event `user` apart from an event called `user_login`.
      return { type: 'enum', name: fieldName, namespace: recordName, symbols }
    }
    default:
      return 'string'
  }
}

function docWithOriginalName(
  original: string,
  avroName: string,
  description: string | undefined,
): string | undefined {
  if (original === avroName) return description
  const note = `Original name: ${original}`
  return description ? `${description} (${note})` : note
}

function fieldToAvro(field: ParsedField, name: string, recordName: string): AvroField {
  const type = shapeToAvro(parseFieldType(field.type), recordName, name)
  const doc = docWithOriginalName(field.name, name, field.description)
  return {
    name,
    type: field.optional ? ['null', type] : type,
    ...(field.optional && { default: null }),
    ...(doc !== undefined && { doc }),
  }
}

function toRecord(event: ParsedEvent, name: string): AvroRecord {
  const fieldNames = uniqueNames(
    event.fields.map((f) => f.name),
    toAvroName,
  )
  const doc = docWithOriginalName(event.name, name, event.description)
  return {
    type: 'record',
    name,
    fields: event.fields.map((f) => fieldToAvro(f, fieldNames.get(f.name) ?? f.name, name)),
    ...(doc !== undefined && { doc }),
  }
}

export function eventToAvro(event: ParsedEvent): AvroRecord {
  return toRecord(event, toAvroName(event.name))
}

export function eventsToAvroFiles(
  events: ParsedEvent[],
): Array<{ filename: string; content: string }> {
  const names = events.map((e) => e.name)
  const recordNames = uniqueNames(names, toAvroName)
  const fileNames = uniqueNames(names, toFileName)
  return events.map((e) => ({
    filename: `${fileNames.get(e.name)}.avsc`,
    content: `${JSON.stringify(toRecord(e, recordNames.get(e.name) ?? e.name), null, 2)}\n`,
  }))
}
