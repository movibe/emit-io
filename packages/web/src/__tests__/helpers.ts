import type { EmitIoStrategy, LogEntry } from 'emit-io-core'
import { createTestEmitter } from 'emit-io-core/test'

export function setup() {
  const { emit, transport } = createTestEmitter()
  /** The entry of the message, which must have been logged exactly once */
  const entry = (message: string): LogEntry => {
    const found = transport.entries.filter((e) => e.message === message)
    if (found.length !== 1) throw new Error(`${message} was logged ${found.length} times`)
    return found[0] as LogEntry
  }
  const messages = () => transport.entries.map((e) => e.message)
  return { emit, transport, entry, messages }
}

/** Waits, so that other requests run in between, and logs with the logger of the module */
export async function work(emit: EmitIoStrategy, name: string): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 5))
  emit.set({ name })
  emit.info('work', { name })
  return name
}

export function eventStream(chunks: string[], failWith?: Error): Response {
  const body = new ReadableStream({
    pull(controller) {
      const chunk = chunks.shift()
      if (chunk) controller.enqueue(new TextEncoder().encode(`data: ${chunk}\n\n`))
      else if (failWith) controller.error(failWith)
      else controller.close()
    },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
}
