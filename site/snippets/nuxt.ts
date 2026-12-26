import { emit } from './setup'

declare function defineNitroPlugin<T>(plugin: T): T

// #region show
// server/plugins/emit-io.ts
import { loggerPlugin } from 'emit-io-web/nitro'

export default defineNitroPlugin(
  loggerPlugin({ logger: emit }),
)
// #endregion
