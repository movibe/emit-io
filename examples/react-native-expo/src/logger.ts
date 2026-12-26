import { OpenPanel } from '@openpanel/react-native'
import { ConsoleProvider, ConsoleTransport, EmitIoStrategy, LogLevelEnum } from 'emit-io-core'
import { OpenPanelProvider } from 'emit-io-destinations'

const clientId = process.env.EXPO_PUBLIC_OPENPANEL_CLIENT_ID

export const emit = new EmitIoStrategy({
  transports: [new ConsoleTransport({ minLevel: LogLevelEnum.DEBUG })],
  providers: [
    new ConsoleProvider(),
    ...(clientId
      ? [
          new OpenPanelProvider({
            client: new OpenPanel({
              clientId,
              clientSecret: process.env.EXPO_PUBLIC_OPENPANEL_CLIENT_SECRET,
              apiUrl: process.env.EXPO_PUBLIC_OPENPANEL_API_URL,
            }),
          }),
        ]
      : []),
  ],
})
