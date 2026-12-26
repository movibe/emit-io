import type { LogEntry, LogLevel, Plugin } from '../types.js'

export type SampleOptions = {
  rate: number
  levels?: LogLevel[]
  /**
   * Entries for which it returns true are never dropped, e.g. slow requests:
   * `keep: (entry) => Number(entry.context?.durationMs) > 1000`
   */
  keep?: (entry: LogEntry) => boolean
  random?: () => number
}

export function sample(opts: SampleOptions): Plugin {
  const random = opts.random ?? Math.random
  const levels = opts.levels
  return (entry) => {
    if (levels && !levels.includes(entry.level)) return entry
    if (opts.keep?.(entry)) return entry
    return random() < opts.rate ? entry : null
  }
}
