// #region show
import { createAI } from 'emit-io-ai'
import { emit } from './emit'

const spent = new Map<string, number>()
const incomplete = new Set<string>()

export const ai = createAI({
  logger: emit,
  // US dollars per million tokens, from your provider
  prices: {
    'my-model': { input: 5, output: 25, cacheRead: 0.5 },
  },
  // Also sends each run to PostHog, without the content
  event: 'ai_generation',
  onRun: (run) => {
    const feature = run.name ?? 'other'
    // No cost: a model without a price, or without token counts
    if (run.costUsd === undefined) {
      incomplete.add(feature)
      return
    }
    const total = spent.get(feature) ?? 0
    spent.set(feature, total + run.costUsd)
  },
})
// #endregion
