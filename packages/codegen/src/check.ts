import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fieldTypeKey } from './field-type.js'
import { toMethodName, uniqueNames } from './names.js'
import type { ParsedEvent } from './types.js'

export type Snapshot = {
  version: number
  events: Record<
    string,
    {
      properties: Record<string, { type: string }>
      /** Names of the required properties. Absent in snapshots written by older versions. */
      required?: string[]
    }
  >
}

type PropertyRef = { event: string; property: string }

export type DriftResult = {
  removed: string[]
  propsRemoved: PropertyRef[]
  propsTypeChanged: Array<PropertyRef & { from: string; to: string }>
  propsMadeRequired: PropertyRef[]
  propsMadeOptional: PropertyRef[]
  /** Another event took the method name of this one, so existing calls would send that event */
  methodsRenamed: Array<{ event: string; from: string; to: string }>
  added: string[]
  propsAdded: PropertyRef[]
}

export function loadSnapshot(path: string): Snapshot | null {
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf-8'))
}

export function saveSnapshot(path: string, snapshot: Snapshot): void {
  writeFileSync(path, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf-8')
}

export function buildSnapshot(events: ParsedEvent[]): Snapshot {
  const eventsMap: Snapshot['events'] = {}
  for (const ev of events) {
    eventsMap[ev.name] = {
      properties: {},
      required: ev.fields.filter((f) => !f.optional).map((f) => f.name),
    }
    for (const field of ev.fields) {
      eventsMap[ev.name].properties[field.name] = { type: field.type }
    }
  }
  return { version: 1, events: eventsMap }
}

export function diffSnapshots(current: Snapshot, prev: Snapshot): DriftResult {
  const result: DriftResult = {
    removed: [],
    propsRemoved: [],
    propsTypeChanged: [],
    propsMadeRequired: [],
    propsMadeOptional: [],
    methodsRenamed: [],
    added: [],
    propsAdded: [],
  }

  for (const name of Object.keys(current.events)) {
    if (!Object.hasOwn(prev.events, name)) result.added.push(name)
  }

  const methodNames = uniqueNames(Object.keys(current.events), toMethodName)
  for (const [event, from] of uniqueNames(Object.keys(prev.events), toMethodName)) {
    const to = methodNames.get(event)
    if (to !== undefined && to !== from) result.methodsRenamed.push({ event, from, to })
  }

  for (const [event, before] of Object.entries(prev.events)) {
    if (!Object.hasOwn(current.events, event)) {
      result.removed.push(event)
      continue
    }
    const after = current.events[event]

    for (const property of Object.keys(after.properties)) {
      if (!Object.hasOwn(before.properties, property)) result.propsAdded.push({ event, property })
    }

    for (const [property, { type: from }] of Object.entries(before.properties)) {
      if (!Object.hasOwn(after.properties, property)) {
        result.propsRemoved.push({ event, property })
        continue
      }
      const to = after.properties[property].type
      if (fieldTypeKey(from) !== fieldTypeKey(to)) {
        result.propsTypeChanged.push({ event, property, from, to })
      }
      if (before.required && after.required) {
        const wasRequired = before.required.includes(property)
        const isRequired = after.required.includes(property)
        if (!wasRequired && isRequired) result.propsMadeRequired.push({ event, property })
        if (wasRequired && !isRequired) result.propsMadeOptional.push({ event, property })
      }
    }
  }

  return result
}
