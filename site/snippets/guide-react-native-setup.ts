// #region show
import { OpenPanel } from '@openpanel/react-native'
import {
  EmitIoStrategy,
  HTTPTransport,
  LogLevelEnum,
} from 'emit-io-core'
import { OpenPanelProvider } from 'emit-io-destinations'

export const emit = new EmitIoStrategy({
  // Your server keeps the keys of the log tools
  transports: [
    new HTTPTransport({
      url: 'https://api.example.com/logs',
      minLevel: LogLevelEnum.WARN,
    }),
  ],
  providers: [
    new OpenPanelProvider({
      client: new OpenPanel({
        clientId: 'your-client-id',
        // Anyone can read it from the app: write-only
        clientSecret: 'your-client-secret',
      }),
    }),
  ],
})
// #endregion
