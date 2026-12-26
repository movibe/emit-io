import { runWithContext, startRequest } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { type AIRun, createAI } from '../index.js'

describe('startRun', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const prices = { cheap: { input: 1, output: 2 } }

  test('an unknown price or token count makes the cost unknown, never lower', () => {
    const { emit, transport } = createTestEmitter()
    const runs: AIRun[] = []
    const ai = createAI({ logger: emit, prices, onRun: (run) => runs.push(run) })
    const request = startRequest(emit, { method: 'GET', url: '/' })
    const record = (...calls: Array<{ model: string; usage?: object }>) =>
      request.run(() => {
        const run = ai.startRun({ provider: 'x', model: 'cheap' })
        for (const call of calls) run.call(call)
        run.end()
      })
    const usage = { inputTokens: 1_000_000, outputTokens: 0 }
    record({ model: 'cheap', usage })
    record({ model: 'cheap', usage }, { model: 'not-priced', usage })
    record({ model: 'cheap' })
    record({ model: 'cheap', usage })
    request.complete(200)

    expect(runs.map((run) => run.costUsd)).toEqual([1, undefined, undefined, 1])
    expect(runs[2].usage).toEqual({})
    const context = transport.entries.at(-1)?.context
    expect(context?.['ai.runs']).toBe(4)
    expect(context?.['ai.cost_usd']).toBeUndefined()
  })

  test('is logged once, whatever is called after the end', () => {
    const { emit, transport } = createTestEmitter()
    const run = createAI({ logger: emit }).startRun({ provider: 'x', model: 'm' })
    run.end()
    run.fail(new Error('late'))
    run.abort()
    expect(transport.entries.map((entry) => entry.message)).toEqual(['ai-complete'])
  })

  test('an error in onRun does not reach the AI call', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { emit, transport } = createTestEmitter()
    const ai = createAI({
      logger: emit,
      onRun: () => {
        throw new Error('billing down')
      },
    })
    ai.startRun({ provider: 'x', model: 'm' }).end()
    expect(transport.entries).toHaveLength(1)
    expect(error).toHaveBeenCalledOnce()
  })

  test('captured content goes through the default mask', () => {
    const { emit, transport } = createTestEmitter()
    const ai = createAI({ logger: emit, capture: { input: true } })
    ai.startRun({ provider: 'x', model: 'm', input: 'my card is 4111 1111 1111 1111' }).end()
    expect(transport.entries[0].context?.['ai.input']).toBe('my card is ****1111')
  })
})

describe('the context of a run', () => {
  const run = (emit: ReturnType<typeof createTestEmitter>['emit']) =>
    createAI({ logger: emit }).startRun({ provider: 'x', model: 'm' })
  const start = (emit: ReturnType<typeof createTestEmitter>['emit'], requestId: string) =>
    startRequest(emit, { method: 'GET', url: '/', requestId })

  test('is the one it started in, not the one it ends in', () => {
    const { emit, transport } = createTestEmitter()
    const [a, b] = [start(emit, 'a'), start(emit, 'b')]
    const inA = a.run(() => run(emit))
    const outside = run(emit)
    b.run(() =>
      runWithContext({ onlyInB: true }, () => {
        inA.end()
        outside.end()
      }),
    )
    a.complete(200)
    b.complete(200)
    const [first, second] = transport.entries.filter((e) => e.message === 'ai-complete')
    expect(first.context).toMatchObject({ requestId: 'a' })
    expect(first.context).not.toHaveProperty('onlyInB')
    expect(second.context).not.toHaveProperty('requestId')
    const ends = transport.entries.filter((e) => e.message === 'request-complete')
    expect(ends.map((e) => e.context?.['ai.runs'])).toEqual([1, undefined])
  })
})

test('a rejected onRun is reported', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { emit } = createTestEmitter()
  const failure = new Error('billing down')
  createAI({ logger: emit, onRun: () => Promise.reject(failure) })
    .startRun({ provider: 'x', model: 'm' })
    .end()
  await vi.waitFor(() =>
    expect(error).toHaveBeenCalledWith('[emit-io-ai] could not report a run:', failure),
  )
  error.mockRestore()
})
