import type { LoggerService } from '@nestjs/common'
import { isAlreadyReported } from './captured-errors.js'
import type { AnyEmitter } from './options.js'

type LogCall = { message: string; context?: Record<string, unknown> }

const STACK_FRAME = /\n[ \t]+at .+:\d+:\d+/

function isStack(value: unknown): value is string {
  return typeof value === 'string' && STACK_FRAME.test(value)
}

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Nest calls loggers as (message, ...params, context?), and error() also as
 * (message, stack?, context?). Nothing that was passed is dropped: objects are merged into the
 * entry context, and other values end up in `params`.
 */
function parseCall(input: unknown, optionalParams: unknown[]): LogCall {
  const params = optionalParams.filter((param) => param !== undefined)
  const fields: Record<string, unknown> = {}

  const stackIndex = params.findIndex(isStack)
  const [stack] = stackIndex >= 0 ? params.splice(stackIndex, 1) : []
  const name = typeof params.at(-1) === 'string' ? params.pop() : undefined

  let message: string
  if (input instanceof Error) {
    message = input.message || input.name
    fields.err = input
  } else if (isFields(input)) {
    const { message: text, ...rest } = input
    Object.assign(fields, typeof text === 'string' ? rest : input)
    // Not stringified into the message, where redact() could not reach the values
    message = typeof text === 'string' ? text : String(name ?? 'log')
  } else if (Array.isArray(input)) {
    message = String(name ?? 'log')
    params.unshift(input)
  } else {
    message = String(input)
  }

  const rest: unknown[] = []
  for (const param of params) {
    if (param instanceof Error && !fields.err) fields.err = param
    else if (isFields(param) && !(param instanceof Error)) Object.assign(fields, param)
    else rest.push(param)
  }
  if (rest.length > 0) fields.params = rest
  if (stack && !fields.err) {
    const err = new Error(message)
    err.stack = stack as string
    fields.err = err
  }
  if (name !== undefined) fields.logger = name

  return { message, context: Object.keys(fields).length > 0 ? fields : undefined }
}

/**
 * Sends the logs of Nest and of its `Logger` class through emit-io:
 * `app.useLogger(app.get(EmitIoLogger))`.
 */
export class EmitIoLogger implements LoggerService {
  constructor(private readonly emitter: AnyEmitter) {}

  log(message: unknown, ...optionalParams: unknown[]): void {
    const call = parseCall(message, optionalParams)
    this.emitter.info(call.message, call.context)
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    const call = parseCall(message, optionalParams)
    if (isAlreadyReported(message, call.context?.logger)) return
    this.emitter.error(call.message, call.context)
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    const call = parseCall(message, optionalParams)
    this.emitter.warn(call.message, call.context)
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    const call = parseCall(message, optionalParams)
    this.emitter.debug(call.message, call.context)
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.debug(message, ...optionalParams)
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    const call = parseCall(message, optionalParams)
    this.emitter.fatal(call.message, call.context)
  }
}
