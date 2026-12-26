const capturedErrors = new Set<Error>()

/**
 * Lets EmitIoLogger skip the entry of Nest's default exception filter, which runs before the next
 * macrotask. The mark expires then: the same Error instance may be thrown again where the
 * interceptor does not see it, such as in a guard.
 */
export function markCaptured(err: Error): void {
  capturedErrors.add(err)
  setImmediate(() => capturedErrors.delete(err))
}

/** Default filters log as 'ExceptionsHandler', 'RpcExceptionsHandler' or 'WsExceptionsHandler' */
export function isAlreadyReported(message: unknown, loggerName: unknown): boolean {
  return (
    message instanceof Error &&
    capturedErrors.has(message) &&
    typeof loggerName === 'string' &&
    loggerName.endsWith('ExceptionsHandler')
  )
}
