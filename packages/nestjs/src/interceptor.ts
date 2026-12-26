import { randomUUID } from 'node:crypto'
import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  IntrinsicException,
  type NestInterceptor,
} from '@nestjs/common'
import { getContext, LogLevelEnum, mask, runWithContext } from 'emit-io-core'
import { Observable, tap } from 'rxjs'
import { markCaptured } from './captured-errors.js'
import { type AnyEmitter, EMIT_IO, EMIT_IO_OPTIONS, type EmitIoModuleOptions } from './options.js'

/** False for errors that are a normal answer to the client; Nest does not log those either. */
function isUnexpected(err: unknown): boolean {
  if (err instanceof HttpException) return err.getStatus() >= 500
  // getError() identifies RpcException and WsException, whose packages may not be installed
  const isTransportException = typeof (err as { getError?: unknown })?.getError === 'function'
  return !isTransportException && !(err instanceof IntrinsicException)
}

const maskSecrets = mask()

/**
 * A copy without secrets of a thrown value that is not an Error. Analytics payloads are not masked,
 * because the app chooses what is in them, but it did not choose this.
 */
function maskThrown(err: unknown): unknown {
  try {
    const entry = { level: LogLevelEnum.ERROR, message: '', timestamp: new Date() }
    return maskSecrets({ ...entry, context: { err } })?.context?.err
  } catch {
    // A throwing getter or toJSON must not replace the error of the app
    return '[Unserializable]'
  }
}

/**
 * Reports unexpected errors and gives message handlers a request context. EmitIoModule registers
 * it globally; apply it by hand only where Nest does not run global interceptors.
 */
@Injectable()
export class EmitIoInterceptor implements NestInterceptor {
  // Explicit tokens: esbuild does not emit the type metadata Nest would need otherwise
  @Inject(EMIT_IO) private readonly logger!: AnyEmitter
  @Inject(EMIT_IO_OPTIONS) private readonly options!: EmitIoModuleOptions

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const feature = context.getClass().name
    const name = context.getHandler().name
    const handle = () =>
      next.handle().pipe(tap({ error: (err) => this.capture(feature, name, err) }))

    const type = context.getType<string>()
    const isMessage = type === 'rpc' || type === 'ws'
    // A message is a request of its own, even on a connection that was opened during another one
    if (!isMessage && getContext()?.requestId !== undefined) return handle()

    const requestContext = { requestId: randomUUID(), type, handler: `${feature}.${name}` }
    // Handlers start on subscription, so that is what has to happen inside the context
    return new Observable((subscriber) =>
      runWithContext(requestContext, () => handle().subscribe(subscriber)),
    )
  }

  private capture(feature: string, name: string, err: unknown): void {
    if (this.options.captureErrors === false || !isUnexpected(err)) return
    // Providers do not see the async context, so the id is passed along
    const extra: Record<string, unknown> = { requestId: getContext()?.requestId }
    const isError = err instanceof Error
    if (!isError) extra.err = maskThrown(err)
    const error = isError ? err : new Error('Non-Error thrown')
    this.logger.captureError(feature, name, false, error, extra)
    markCaptured(error)
  }
}
