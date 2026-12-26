// #region show
import winston from 'winston'

export const logger = winston.createLogger({
  format: winston.format.json(),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
    }),
  ],
})

logger.info('server started', { port: 3000 })
// #endregion
