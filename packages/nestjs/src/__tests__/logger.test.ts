import { Logger } from '@nestjs/common'
import { LogLevelEnum } from 'emit-io-core'
import { describe, expect, test } from 'vitest'
import { EmitIoLogger } from '../index.js'
import { createLogger } from './helpers.js'

function setup() {
  const { logger, entries } = createLogger()
  return { nestLogger: new EmitIoLogger(logger), entries }
}

const STACK = 'TypeError: boom\n    at run (/app/orders.js:10:5)'

describe('EmitIoLogger', () => {
  test.each([
    ['verbose', LogLevelEnum.DEBUG],
    ['debug', LogLevelEnum.DEBUG],
    ['log', LogLevelEnum.INFO],
    ['warn', LogLevelEnum.WARN],
    ['error', LogLevelEnum.ERROR],
    ['fatal', LogLevelEnum.FATAL],
  ] as const)('%s maps the level and the trailing context', (method, level) => {
    const { nestLogger, entries } = setup()
    nestLogger[method]('message', 'Orders')
    expect(entries).toMatchObject([{ level, message: 'message', context: { logger: 'Orders' } }])
  })

  test('a message alone has no context', () => {
    const { nestLogger, entries } = setup()
    nestLogger.log('message')
    expect(entries[0].context).toBeUndefined()
  })

  test('error(message, stack, context)', () => {
    const { nestLogger, entries } = setup()
    nestLogger.error('failed', STACK, 'Orders')
    expect(entries[0].error).toMatchObject({ message: 'failed', stack: STACK })
    expect(entries[0].context).toEqual({ logger: 'Orders' })
  })

  test('error(message, stack) does not take the stack for a context', () => {
    const { nestLogger, entries } = setup()
    nestLogger.error('failed', STACK)
    expect(entries[0].error?.stack).toBe(STACK)
    expect(entries[0].context).toBeUndefined()
  })

  test('error(message, undefined, context), as Nest calls it without a stack', () => {
    const { nestLogger, entries } = setup()
    nestLogger.error('failed', undefined, 'Orders')
    expect(entries[0].error).toBeUndefined()
    expect(entries[0].context).toEqual({ logger: 'Orders' })
  })

  test('an Error as message or as parameter', () => {
    const { nestLogger, entries } = setup()
    const err = new Error('boom')
    nestLogger.error(err, undefined, 'Orders')
    nestLogger.warn('failed', err, 'Orders')
    expect(entries).toMatchObject([
      { message: 'boom', error: err, context: { logger: 'Orders' } },
      { message: 'failed', error: err, context: { logger: 'Orders' } },
    ])
  })

  test('object messages become context fields', () => {
    const { nestLogger, entries } = setup()
    nestLogger.log({ message: 'paid', orderId: 1 }, 'Orders')
    nestLogger.log({ password: 'secret' }, 'Orders')
    expect(entries).toMatchObject([
      { message: 'paid', context: { orderId: 1, logger: 'Orders' } },
      { message: 'Orders', context: { password: '[REDACTED]', logger: 'Orders' } },
    ])
  })

  test('several parameters are all kept', () => {
    const { nestLogger, entries } = setup()
    nestLogger.log('paid', { orderId: 1 }, 'card', 42, { currency: 'BRL' }, 'Orders')
    expect(entries[0]).toMatchObject({
      message: 'paid',
      context: { orderId: 1, currency: 'BRL', params: ['card', 42], logger: 'Orders' },
    })
  })

  test('receives the calls of the Logger class of Nest', () => {
    const { nestLogger, entries } = setup()
    const err = new Error('boom')
    Logger.overrideLogger(nestLogger)
    try {
      const logger = new Logger('Orders')
      logger.log('paid', { orderId: 1 })
      logger.error('failed')
      logger.error('failed', STACK)
      logger.error(err)
    } finally {
      Logger.overrideLogger(false)
    }
    expect(entries).toMatchObject([
      { message: 'paid', context: { orderId: 1, logger: 'Orders' } },
      { message: 'failed', context: { logger: 'Orders' }, error: undefined },
      { message: 'failed', context: { logger: 'Orders' }, error: { stack: STACK } },
      { message: 'boom', context: { logger: 'Orders' }, error: err },
    ])
  })
})
