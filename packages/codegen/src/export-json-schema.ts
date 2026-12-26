import { type FieldShape, parseFieldType } from './field-type.js'
import { toFileName, uniqueNames } from './names.js'
import type { ParsedEvent } from './types.js'

type JSONSchemaProperty = Record<string, unknown>

export type JSONSchema = {
  $schema: string
  $id: string
  title: string
  description?: string
  type: 'object'
  properties: Record<string, JSONSchemaProperty>
  required: string[]
  additionalProperties: boolean
}

function shapeToJSONSchema(shape: FieldShape): JSONSchemaProperty {
  switch (shape.kind) {
    case 'enum': {
      const [first] = shape.values
      const numeric = shape.values.every(Number.isInteger) ? 'integer' : 'number'
      return { type: typeof first === 'string' ? 'string' : numeric, enum: shape.values }
    }
    case 'array':
      return shape.items
        ? { type: 'array', items: shapeToJSONSchema(shape.items) }
        : { type: 'array' }
    case 'other':
      return {}
    default:
      return { type: shape.kind }
  }
}

export function eventToJSONSchema(event: ParsedEvent): JSONSchema {
  const properties: Record<string, JSONSchemaProperty> = {}
  const required: string[] = []

  for (const field of event.fields) {
    properties[field.name] = shapeToJSONSchema(parseFieldType(field.type))
    if (field.description !== undefined) {
      properties[field.name].description = field.description
    }
    if (!field.optional) {
      required.push(field.name)
    }
  }

  const schema: JSONSchema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    // $id is a URI reference, where spaces, quotes and '#' are not allowed as is.
    $id: encodeURIComponent(event.name),
    title: event.name,
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }

  if (event.description !== undefined) {
    schema.description = event.description
  }

  return schema
}

export function eventsToJSONSchemaFiles(
  events: ParsedEvent[],
): Array<{ filename: string; content: string }> {
  const fileNames = uniqueNames(
    events.map((e) => e.name),
    toFileName,
  )
  return events.map((e) => ({
    filename: `${fileNames.get(e.name)}.schema.json`,
    content: `${JSON.stringify(eventToJSONSchema(e), null, 2)}\n`,
  }))
}
