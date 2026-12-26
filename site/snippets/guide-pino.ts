// #region show
import {
  EmitIoStrategy,
  LogLevelEnum,
  type Transport,
} from 'emit-io-core'
import pino from 'pino'

const logger = pino({ level: 'debug' })
const levels = [
  'debug',
  'info',
  'warn',
  'error',
  'fatal',
] as const

const pinoTransport: Transport = {
  name: 'pino',
  minLevel: LogLevelEnum.DEBUG,
  log({ level, message, context, error }) {
    logger[levels[level]]({ ...context, err: error }, message)
  },
}

export const emit = new EmitIoStrategy({
  transports: [pinoTransport],
})
// #endregion
