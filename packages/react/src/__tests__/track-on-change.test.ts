import { describe, expect, test } from 'vitest'
import { sameContent } from '../track-on-change.js'

class Money {
  constructor(public amount: number) {}
}

class Hidden {
  #value: number
  constructor(value: number) {
    this.#value = value
  }
  get value() {
    return this.#value
  }
}

describe('sameContent', () => {
  const cyclic = (value: number) => {
    const node: Record<string, unknown> = { value }
    node.self = node
    return node
  }

  test.each<[string, () => unknown]>([
    ['undefined', () => undefined],
    ['NaN', () => Number.NaN],
    ['bigint', () => ({ id: 10n })],
    ['nested literals', () => ({ a: [1, { b: 'x' }], c: null })],
    ['empty literals', () => ({ a: [], b: {} })],
    ['functions', () => ({ onClick: () => {} })],
    ['cyclic objects', () => cyclic(1)],
    ['dates', () => ({ at: new Date(5) })],
    ['maps and sets', () => ({ m: new Map([['a', { b: 1 }]]), s: new Set([1, 2]) })],
    ['errors', () => new Error('boom')],
    ['urls', () => new URL('https://a.test/x')],
    ['class instances', () => new Money(5)],
  ])('%s with the same content match', (_name, make) => {
    expect(sameContent(make(), make())).toBe(true)
  })

  test.each<[string, unknown, unknown]>([
    ['values', { a: 1 }, { a: 2 }],
    ['types', { a: 1 }, { a: '1' }],
    ['keys', { a: undefined }, { b: undefined }],
    ['extra keys', { a: 1 }, { a: 1, b: 2 }],
    ['array and object', [], {}],
    ['null and object', null, {}],
    ['cyclic objects', cyclic(1), cyclic(2)],
    ['dates', new Date(5), new Date(6)],
    ['maps', new Map([['a', 1]]), new Map([['a', 2]])],
    ['errors', new Error('a'), new Error('b')],
    ['urls', new URL('https://a.test/x'), new URL('https://a.test/y')],
    ['private state', new Hidden(1), new Hidden(2)],
  ])('different %s do not match', (_name, a, b) => {
    expect(sameContent(a, b)).toBe(false)
  })

  test('a value that throws when read counts as different', () => {
    const make = () => ({
      get broken(): never {
        throw new Error('no')
      },
    })
    expect(sameContent(make(), make())).toBe(false)
  })
})
