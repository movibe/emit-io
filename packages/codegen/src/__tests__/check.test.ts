import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { Snapshot } from '../check.js'
import { buildSnapshot, diffSnapshots, loadSnapshot, saveSnapshot } from '../check.js'
import type { ParsedEvent } from '../types.js'

function makeEvent(name: string, fields: Array<{ name: string; type: string }>): ParsedEvent {
  return {
    name,
    fields: fields.map((f) => ({ name: f.name, type: f.type, optional: false })),
  }
}

describe('buildSnapshot', () => {
  test('builds correct structure for events with fields', () => {
    const events = [makeEvent('user-login', [{ name: 'method', type: 'string' }])]
    const snapshot = buildSnapshot(events)
    expect(snapshot.version).toBe(1)
    expect(snapshot.events['user-login']).toBeDefined()
    expect(snapshot.events['user-login'].properties.method).toEqual({ type: 'string' })
  })

  test('builds snapshot for event with no fields', () => {
    const events = [makeEvent('app-open', [])]
    const snapshot = buildSnapshot(events)
    expect(snapshot.events['app-open']).toBeDefined()
    expect(snapshot.events['app-open'].properties).toEqual({})
  })

  test('builds snapshot for multiple events', () => {
    const events = [
      makeEvent('page-view', [{ name: 'page', type: 'string' }]),
      makeEvent('click', [
        { name: 'target', type: 'string' },
        { name: 'x', type: 'number' },
      ]),
    ]
    const snapshot = buildSnapshot(events)
    expect(Object.keys(snapshot.events)).toHaveLength(2)
    expect(snapshot.events['page-view'].properties.page).toEqual({ type: 'string' })
    expect(snapshot.events.click.properties.x).toEqual({ type: 'number' })
  })

  test('returns empty events map for empty input', () => {
    const snapshot = buildSnapshot([])
    expect(snapshot.version).toBe(1)
    expect(snapshot.events).toEqual({})
  })
})

describe('diffSnapshots', () => {
  test('detects removed event', () => {
    const prev: Snapshot = {
      version: 1,
      events: { 'user-login': { properties: { method: { type: 'string' } } } },
    }
    const current: Snapshot = {
      version: 1,
      events: {},
    }
    const diff = diffSnapshots(current, prev)
    expect(diff.removed).toContain('user-login')
    expect(diff.added).toHaveLength(0)
    expect(diff.propsRemoved).toHaveLength(0)
  })

  test('detects removed property from an event', () => {
    const prev: Snapshot = {
      version: 1,
      events: {
        'user-login': {
          properties: { method: { type: 'string' }, platform: { type: 'string' } },
        },
      },
    }
    const current: Snapshot = {
      version: 1,
      events: {
        'user-login': {
          properties: { method: { type: 'string' } },
        },
      },
    }
    const diff = diffSnapshots(current, prev)
    expect(diff.propsRemoved).toContainEqual({ event: 'user-login', property: 'platform' })
    expect(diff.removed).toHaveLength(0)
    expect(diff.propsAdded).toHaveLength(0)
  })

  test('detects added event', () => {
    const prev: Snapshot = {
      version: 1,
      events: {},
    }
    const current: Snapshot = {
      version: 1,
      events: { 'new-event': { properties: {} } },
    }
    const diff = diffSnapshots(current, prev)
    expect(diff.added).toContain('new-event')
    expect(diff.removed).toHaveLength(0)
  })

  test('detects added property to an event', () => {
    const prev: Snapshot = {
      version: 1,
      events: { 'user-login': { properties: { method: { type: 'string' } } } },
    }
    const current: Snapshot = {
      version: 1,
      events: {
        'user-login': {
          properties: { method: { type: 'string' }, newProp: { type: 'boolean' } },
        },
      },
    }
    const diff = diffSnapshots(current, prev)
    expect(diff.propsAdded).toContainEqual({ event: 'user-login', property: 'newProp' })
    expect(diff.propsRemoved).toHaveLength(0)
  })

  test('no drift for identical snapshots', () => {
    const snap: Snapshot = {
      version: 1,
      events: { 'page-view': { properties: { page: { type: 'string' } } } },
    }
    const diff = diffSnapshots(snap, snap)
    expect(diff.removed).toHaveLength(0)
    expect(diff.added).toHaveLength(0)
    expect(diff.propsRemoved).toHaveLength(0)
    expect(diff.propsAdded).toHaveLength(0)
  })

  test('detects multiple removals and additions simultaneously', () => {
    const prev: Snapshot = {
      version: 1,
      events: {
        'event-a': { properties: { x: { type: 'string' } } },
        'event-b': { properties: { y: { type: 'number' } } },
      },
    }
    const current: Snapshot = {
      version: 1,
      events: {
        'event-b': { properties: {} }, // y removed
        'event-c': { properties: {} }, // new event
      },
    }
    const diff = diffSnapshots(current, prev)
    expect(diff.removed).toContain('event-a')
    expect(diff.propsRemoved).toContainEqual({ event: 'event-b', property: 'y' })
    expect(diff.added).toContain('event-c')
  })
})

describe('diffSnapshots property changes', () => {
  const event = (type: string, optional: boolean): ParsedEvent => ({
    name: 'purchase',
    fields: [{ name: 'total', type, optional }],
  })
  const diff = (current: ParsedEvent, prev: ParsedEvent) =>
    diffSnapshots(buildSnapshot([current]), buildSnapshot([prev]))
  const total = { event: 'purchase', property: 'total' }

  test('detects a type change', () => {
    const result = diff(event('string', false), event('number', false))
    expect(result.propsTypeChanged).toEqual([{ ...total, from: 'number', to: 'string' }])
  })

  test('a different spelling of the same type is not a change', () => {
    const result = diff(event(`"b" | 'a'`, false), event(`'a'|'b'`, false))
    expect(result.propsTypeChanged).toEqual([])
  })

  test('detects optional -> required and required -> optional', () => {
    const toRequired = diff(event('number', false), event('number', true))
    expect(toRequired.propsMadeRequired).toEqual([total])
    expect(toRequired.propsMadeOptional).toEqual([])
    const toOptional = diff(event('number', true), event('number', false))
    expect(toOptional.propsMadeRequired).toEqual([])
    expect(toOptional.propsMadeOptional).toEqual([total])
  })

  test('snapshots without optionality report no optionality change', () => {
    const legacy: Snapshot = {
      version: 1,
      events: { purchase: { properties: { total: { type: 'number' } } } },
    }
    for (const optional of [true, false]) {
      const result = diffSnapshots(buildSnapshot([event('number', optional)]), legacy)
      expect(result.propsMadeRequired).toEqual([])
      expect(result.propsMadeOptional).toEqual([])
    }
  })

  test('names shared with Object.prototype are compared like any other', () => {
    const prev = buildSnapshot([makeEvent('constructor', [{ name: 'toString', type: 'string' }])])
    const current = buildSnapshot([makeEvent('constructor', [])])
    expect(diffSnapshots(current, prev).propsRemoved).toEqual([
      { event: 'constructor', property: 'toString' },
    ])
    expect(diffSnapshots(buildSnapshot([]), prev).removed).toEqual(['constructor'])
  })
})

describe('snapshot save/load round-trip', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'codegen-check-'))
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  test('loadSnapshot returns null when file does not exist', () => {
    const result = loadSnapshot(join(tmpDir, 'missing.json'))
    expect(result).toBeNull()
  })

  test('save and load round-trip preserves snapshot', () => {
    const snapshot: Snapshot = {
      version: 1,
      events: {
        'user-login': { properties: { method: { type: 'string' } } },
        'page-view': { properties: { page: { type: 'string' }, count: { type: 'number' } } },
      },
    }
    const filePath = join(tmpDir, '.analytics-schema.snapshot.json')
    saveSnapshot(filePath, snapshot)
    const loaded = loadSnapshot(filePath)
    expect(loaded).not.toBeNull()
    expect(loaded?.version).toBe(1)
    expect(loaded?.events['user-login'].properties.method).toEqual({ type: 'string' })
    expect(loaded?.events['page-view'].properties.count).toEqual({ type: 'number' })
  })

  test('saved file ends with newline', () => {
    const snapshot: Snapshot = { version: 1, events: {} }
    const filePath = join(tmpDir, 'snap.json')
    saveSnapshot(filePath, snapshot)
    const contents = readFileSync(filePath, 'utf-8')
    expect(contents.endsWith('\n')).toBe(true)
  })

  test('buildSnapshot + save + load + diff shows no drift', () => {
    const events = [makeEvent('user-login', [{ name: 'method', type: 'string' }])]
    const snapshot = buildSnapshot(events)
    const filePath = join(tmpDir, '.analytics-schema.snapshot.json')
    saveSnapshot(filePath, snapshot)
    const loaded = loadSnapshot(filePath)!
    const diff = diffSnapshots(snapshot, loaded)
    expect(diff.removed).toHaveLength(0)
    expect(diff.added).toHaveLength(0)
    expect(diff.propsRemoved).toHaveLength(0)
    expect(diff.propsAdded).toHaveLength(0)
  })
})

describe('method names of the tracker', () => {
  const methodsRenamed = (before: string[], after: string[]) => {
    const snapshot = (names: string[]) => buildSnapshot(names.map((name) => makeEvent(name, [])))
    return diffSnapshots(snapshot(after), snapshot(before)).methodsRenamed
  }

  test('an event that takes the name of another is a breaking change', () => {
    expect(methodsRenamed(['page-view'], ['page-view', 'page_view'])).toEqual([
      { event: 'page-view', from: 'pageView', to: 'pageView_2' },
    ])
    expect(methodsRenamed(['page_view'], ['page_view', 'page-view'])).toEqual([])
    expect(methodsRenamed(['a'], ['a', 'b'])).toEqual([])
  })
})
