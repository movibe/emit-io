import { type FactoryProvider, Inject, type ModuleMetadata } from '@nestjs/common'
import type { EmitIoStrategy } from 'emit-io-core'

export type AnyEmitter = EmitIoStrategy<any, any, any, any, any, any>

export type EmitIoModuleOptions = {
  logger: AnyEmitter
  /** Header name for request id (default 'x-request-id') */
  requestIdHeader?: string
  /** Auto log HTTP request start/end (default true) */
  autoLog?: boolean
  /** Report unexpected errors of handlers with `logger.captureError()` (default true) */
  captureErrors?: boolean
}

export type EmitIoModuleRootOptions = EmitIoModuleOptions & {
  /** Make the providers available without importing the module elsewhere (default true) */
  isGlobal?: boolean
}

export type EmitIoModuleAsyncOptions = Pick<ModuleMetadata, 'imports'> & {
  inject?: FactoryProvider['inject']
  useFactory: (...args: any[]) => EmitIoModuleOptions | Promise<EmitIoModuleOptions>
  /** Make the providers available without importing the module elsewhere (default true) */
  isGlobal?: boolean
}

// Symbol.for: the ESM and the CJS build may both be loaded by one application

/** Injection token of the EmitIoStrategy instance */
export const EMIT_IO = Symbol.for('emit-io-nestjs:emitter')

export const EMIT_IO_OPTIONS = Symbol.for('emit-io-nestjs:options')

/** Injects the EmitIoStrategy instance given to EmitIoModule */
export const InjectEmitIo = (): PropertyDecorator & ParameterDecorator => Inject(EMIT_IO)
