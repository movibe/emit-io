import { EmitIoStrategy, type LogEntry, LogLevelEnum, type Transport } from 'emit-io-core'
import { vi } from 'vitest'

export function createLogger() {
  const entries: LogEntry[] = []
  const transport = {
    name: 'memory',
    minLevel: LogLevelEnum.DEBUG,
    log: (entry) => void entries.push(entry),
    close: vi.fn<() => void>(),
  } satisfies Transport
  const provider = {
    name: 'provider',
    enabled: true,
    init: vi.fn<() => void>(),
    error: vi.fn<(...args: any[]) => void>(),
  }
  const logger = new EmitIoStrategy({
    emitAppOpenOnInit: false,
    transports: [transport],
    providers: [provider],
  })
  return { logger, entries, transport, provider }
}
