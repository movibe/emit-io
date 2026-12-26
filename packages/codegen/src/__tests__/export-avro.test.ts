import { describe, expect, test } from 'vitest'
import { eventsToAvroFiles, eventToAvro } from '../export-avro.js'
import type { ParsedEvent } from '../types.js'

function makeEvent(
  name: string,
  fields: Array<{ name: string; type: string; optional?: boolean; description?: string }>,
  description?: string,
): ParsedEvent {
  return {
    name,
    description,
    fields: fields.map((f) => ({
      name: f.name,
      type: f.type,
      optional: f.optional ?? false,
      description: f.description,
    })),
  }
}

describe('eventToAvro', () => {
  test('record type is "record"', () => {
    const event = makeEvent('user_login', [])
    const avro = eventToAvro(event)
    expect(avro.type).toBe('record')
  })

  test('record name equals event name', () => {
    const event = makeEvent('user_login', [])
    const avro = eventToAvro(event)
    expect(avro.name).toBe('user_login')
  })

  test('required string field maps to direct type "string"', () => {
    const event = makeEvent('user_login', [{ name: 'method', type: 'string', optional: false }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toBe('string')
    expect(avro.fields[0].default).toBeUndefined()
  })

  test('required number field maps to direct type "double"', () => {
    const event = makeEvent('page_view', [{ name: 'duration', type: 'number', optional: false }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toBe('double')
  })

  test('required integer field maps to direct type "long"', () => {
    const event = makeEvent('page_view', [{ name: 'count', type: 'integer', optional: false }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toBe('long')
  })

  test('required boolean field maps to direct type "boolean"', () => {
    const event = makeEvent('user_login', [{ name: 'active', type: 'boolean', optional: false }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toBe('boolean')
  })

  test('required array field maps to {type: "array", items: "string"}', () => {
    const event = makeEvent('user_login', [{ name: 'tags', type: 'array', optional: false }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toEqual({ type: 'array', items: 'string' })
  })

  test('optional field maps to union ["null", T] with default null', () => {
    const event = makeEvent('user_login', [
      { name: 'remember_me', type: 'boolean', optional: true },
    ])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toEqual(['null', 'boolean'])
    expect(avro.fields[0].default).toBeNull()
  })

  test('optional string field maps to ["null", "string"]', () => {
    const event = makeEvent('user_login', [{ name: 'note', type: 'string', optional: true }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toEqual(['null', 'string'])
    expect(avro.fields[0].default).toBeNull()
  })

  test('doc is preserved from event description', () => {
    const event = makeEvent('user_login', [], 'User signed in')
    const avro = eventToAvro(event)
    expect(avro.doc).toBe('User signed in')
  })

  test('doc is omitted when no event description', () => {
    const event = makeEvent('user_login', [])
    const avro = eventToAvro(event)
    expect(avro.doc).toBeUndefined()
  })

  test('field doc is preserved from field description', () => {
    const event = makeEvent('user_login', [
      { name: 'method', type: 'string', optional: false, description: 'Auth method' },
    ])
    const avro = eventToAvro(event)
    expect(avro.fields[0].doc).toBe('Auth method')
  })

  test('field doc is omitted when no field description', () => {
    const event = makeEvent('user_login', [{ name: 'method', type: 'string' }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].doc).toBeUndefined()
  })

  test('fields are ordered as declared', () => {
    const event = makeEvent('user_login', [
      { name: 'method', type: 'string' },
      { name: 'remember_me', type: 'boolean', optional: true },
      { name: 'session_id', type: 'string' },
    ])
    const avro = eventToAvro(event)
    expect(avro.fields.map((f) => f.name)).toEqual(['method', 'remember_me', 'session_id'])
  })

  test('enum union maps to an Avro enum, with null first when optional', () => {
    const type = "'email' | 'sso'"
    const avro = eventToAvro(
      makeEvent('user_login', [
        { name: 'method', type },
        { name: 'fallback', type, optional: true },
      ]),
    )
    const symbols = ['email', 'sso']
    expect(avro.fields[0].type).toEqual({
      type: 'enum',
      name: 'method',
      namespace: 'user_login',
      symbols,
    })
    expect(avro.fields[1].type).toEqual([
      'null',
      { type: 'enum', name: 'fallback', namespace: 'user_login', symbols },
    ])
    expect(avro.fields[1].default).toBeNull()
  })

  test('enum values that are not Avro names stay strings', () => {
    const avro = eventToAvro(makeEvent('a', [{ name: 'plan', type: "'pro-plus' | 'free'" }]))
    expect(avro.fields[0].type).toBe('string')
  })

  test('numeric unions map to long or double', () => {
    const fields = [
      { name: 'size', type: '1 | 2' },
      { name: 'ratio', type: '0.5 | 1' },
    ]
    expect(eventToAvro(makeEvent('a', fields)).fields.map((f) => f.type)).toEqual([
      'long',
      'double',
    ])
  })

  test('typed arrays keep their item type', () => {
    const avro = eventToAvro(makeEvent('a', [{ name: 'counts', type: 'integer[]' }]))
    expect(avro.fields[0].type).toEqual({ type: 'array', items: 'long' })
  })

  test('invalid names are sanitized and the original is kept in doc', () => {
    const avro = eventToAvro(
      makeEvent('add-to-cart', [{ name: '2fa', type: 'boolean' }], 'Item added'),
    )
    expect(avro.name).toBe('add_to_cart')
    expect(avro.doc).toBe('Item added (Original name: add-to-cart)')
    expect(avro.fields[0]).toEqual({ name: '_2fa', type: 'boolean', doc: 'Original name: 2fa' })
  })

  test('unknown type defaults to "string"', () => {
    const event = makeEvent('user_login', [{ name: 'data', type: 'SomeCustomType' }])
    const avro = eventToAvro(event)
    expect(avro.fields[0].type).toBe('string')
  })

  test('event with no fields produces empty fields array', () => {
    const event = makeEvent('app_open', [])
    const avro = eventToAvro(event)
    expect(avro.fields).toHaveLength(0)
  })
})

describe('eventsToAvroFiles', () => {
  test('multiple events produce multiple files', () => {
    const events = [
      makeEvent('user_login', [{ name: 'method', type: 'string' }]),
      makeEvent('page_view', [{ name: 'url', type: 'string' }]),
    ]
    const files = eventsToAvroFiles(events)
    expect(files).toHaveLength(2)
    expect(files[0].filename).toBe('user_login.avsc')
    expect(files[1].filename).toBe('page_view.avsc')
  })

  test('record names stay unique after sanitizing', () => {
    const files = eventsToAvroFiles([makeEvent('page-view', []), makeEvent('page_view', [])])
    expect(files.map((f) => f.filename)).toEqual(['page-view.avsc', 'page_view.avsc'])
    expect(files.map((f) => JSON.parse(f.content).name)).toEqual(['page_view_2', 'page_view'])
  })

  test('filename has .avsc extension', () => {
    const events = [makeEvent('user_login', [])]
    const files = eventsToAvroFiles(events)
    expect(files[0].filename).toBe('user_login.avsc')
  })

  test('content is valid JSON', () => {
    const events = [makeEvent('user_login', [{ name: 'method', type: 'string' }])]
    const files = eventsToAvroFiles(events)
    expect(() => JSON.parse(files[0].content)).not.toThrow()
  })

  test('content ends with newline', () => {
    const events = [makeEvent('user_login', [])]
    const files = eventsToAvroFiles(events)
    expect(files[0].content.endsWith('\n')).toBe(true)
  })

  test('empty events list produces empty files list', () => {
    const files = eventsToAvroFiles([])
    expect(files).toHaveLength(0)
  })
})
