export type AIUsage = {
  /** Every input token, including the ones read from and written to the cache */
  inputTokens?: number
  /** Every output token, including reasoning */
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

/** US dollars per million tokens */
export type ModelPrice = {
  input: number
  output: number
  /** Default: the input price */
  cacheRead?: number
  /** Default: the input price */
  cacheWrite?: number
}

const USAGE_KEYS = [
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'reasoningTokens',
] as const

/** Adds up what is known. A count that nobody reported stays undefined, which is not zero. */
export function addUsage(a: AIUsage, b: AIUsage): AIUsage {
  const sum: AIUsage = {}
  for (const key of USAGE_KEYS) {
    if (a[key] !== undefined || b[key] !== undefined) sum[key] = (a[key] ?? 0) + (b[key] ?? 0)
  }
  return sum
}

/** Drops the noise of adding fractions of a cent. */
export const roundCost = (usd: number): number => Number(usd.toFixed(10))

/** Undefined when the price or the token counts are unknown. */
export function getCost(usage: AIUsage, price: ModelPrice | undefined): number | undefined {
  const { inputTokens, outputTokens, cacheReadTokens = 0, cacheWriteTokens = 0 } = usage
  if (!price || (inputTokens === undefined && outputTokens === undefined)) return undefined
  const uncached = Math.max(0, (inputTokens ?? 0) - cacheReadTokens - cacheWriteTokens)
  const total =
    uncached * price.input +
    cacheReadTokens * (price.cacheRead ?? price.input) +
    cacheWriteTokens * (price.cacheWrite ?? price.input) +
    (outputTokens ?? 0) * price.output
  return roundCost(total / 1_000_000)
}
