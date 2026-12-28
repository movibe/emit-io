// #region show
import {
  EmitIoStrategy,
  JSONTransport,
  LogLevelEnum,
} from 'emit-io-core'
import { FileTransport } from 'emit-io-destinations/file'

export const emit = new EmitIoStrategy({
  transports: [
    new JSONTransport(),
    new FileTransport({
      dir: 'logs/errors',
      maxFiles: 14,
      minLevel: LogLevelEnum.ERROR,
    }),
  ],
})

emit.info('server_started', { port: 3000 })
// #endregion
