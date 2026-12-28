import { EmitIoStrategy, ConsoleTransport, runWithContext, LogLevelEnum } from 'emit-io-core'

// runWithContext uses AsyncLocalStorage to propagate context across await
// boundaries without passing it manually through every function signature.
// Cloudflare Workers need the nodejs_compat flag. In browsers and React Native the
// callback runs, but the context is not added to the logs.
const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG })],
})

async function processRequest(traceId: string, requestId: string) {
  await runWithContext({ traceId, requestId }, async () => {
    emit.info('request_started')    // context: { traceId, requestId }

    await fetchUser('usr-1')          // context flows into nested calls automatically
    await writeAuditLog()

    emit.info('request_complete')   // context: { traceId, requestId }
  })
}

async function fetchUser(id: string) {
  // No manual context passing needed — ALS provides it
  emit.debug('user_requested', { id })
}

async function writeAuditLog() {
  emit.debug('audit_log_written')
}

await processRequest('trace-xyz', 'req-001')
