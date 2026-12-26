import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { parseSchema } from '../parser.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'codegen-parser-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function parse(yaml: string) {
  const path = join(dir, 'schema.yaml')
  writeFileSync(path, yaml)
  return parseSchema(path)
}

describe('flat form', () => {
  test('parses required and optional fields', () => {
    const [event] = parse(`
events:
  purchase:
    description: User pays
    total: number
    currency?: string`)
    expect(event).toEqual({
      name: 'purchase',
      description: 'User pays',
      fields: [
        { name: 'total', type: 'number', optional: false },
        { name: 'currency', type: 'string', optional: true },
      ],
    })
  })

  test('fields may be called properties and description', () => {
    const [event] = parse(`
events:
  edited:
    description: string
    properties: string
    type: number`)
    expect(event.description).toBeUndefined()
    expect(event.fields.map((f) => [f.name, f.type])).toEqual([
      ['description', 'string'],
      ['properties', 'string'],
      ['type', 'number'],
    ])
  })

  test('events may be called properties and description, or have no body', () => {
    const events = parse(`
events:
  properties: { id: string }
  description: { id: string }
  app_open:`)
    expect(events.map((e) => [e.name, e.fields.length])).toEqual([
      ['properties', 1],
      ['description', 1],
      ['app_open', 0],
    ])
  })
})

describe('nested form', () => {
  test('properties are optional unless required: true', () => {
    const [event] = parse(`
events:
  purchase:
    description: User pays
    properties:
      orderId: { type: string, required: true, description: Order }
      currency: { type: string, pii: false }
      email: { type: string, required: false, pii: true }`)
    expect(event.description).toBe('User pays')
    expect(event.fields).toEqual([
      { name: 'orderId', type: 'string', optional: false, description: 'Order' },
      { name: 'currency', type: 'string', optional: true, pii: false },
      { name: 'email', type: 'string', optional: true, pii: true },
    ])
  })

  test('enum and items become union and array types', () => {
    const [event] = parse(`
events:
  a:
    properties:
      method: { type: string, enum: [email, "it's"] }
      size: { enum: [1, 2] }
      tags: { type: array, items: string }
      bare: { type: array }
      roles: { type: array, items: "'x' | 'y'" }
      description: { type: string }`)
    expect(event.fields.map((f) => f.type)).toEqual([
      "'email' | 'it\\'s'",
      '1 | 2',
      'string[]',
      'array',
      "('x' | 'y')[]",
      'string',
    ])
  })
})

describe('rejected shapes', () => {
  const nested = (property: string) => `events: { buy: { properties: { total: ${property} } } }`

  test.each([
    ['string shorthand', nested('string'), /'buy' property 'total': expected a mapping/],
    ['missing type', nested('{ required: true }'), /property 'total': missing "type"/],
    ['unknown type', nested('{ type: strng }'), /unsupported type "strng"/],
    ['unknown key', nested('{ type: string, requird: true }'), /unknown key "requird"/],
    ['non-boolean required', nested('{ type: string, required: "yes" }'), /"required" must be/],
    ['non-boolean pii', nested('{ type: string, pii: "no" }'), /"pii" must be/],
    ['empty enum', nested('{ type: string, enum: [] }'), /non-empty list/],
    ['enum of another type', nested('{ type: integer, enum: [1.5] }'), /match "type"/],
    ['items without array', nested('{ type: string, items: string }'), /only valid with/],
    ['non-text items', nested('{ type: array, items: { type: string } }'), /"items" must be/],
    [
      'mapping without properties',
      'events: { buy: { total: { type: number } } }',
      /under "properties:"/,
    ],
    ['flat field without type', 'events: { buy: { total: } }', /expected a type name/],
    ['flat list', 'events: { buy: { total: [number] } }', /expected a type name/],
    ['key next to properties', 'events: { buy: { owner: me, properties: {} } }', /'owner' next to/],
    ['properties list', 'events: { buy: { properties: [a] } }', /"properties" must be a mapping/],
    ['event as text', 'events: { buy: string }', /event 'buy' must be a mapping/],
    ['events list', 'events: [buy]', /"events" must map/],
    ['no events', 'other: 1', /expected top-level "events" key/],
    ['field name', 'events: { buy: { "a-b": string } }', /Invalid field name: "a-b"/],
    ['duplicate field', 'events: { buy: { a: string, "a?": string } }', /'a' is declared twice/],
  ])('%s', (_, yaml, message) => {
    expect(() => parse(yaml)).toThrow(message)
  })
})
