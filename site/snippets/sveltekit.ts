// #region show
// src/hooks.server.ts
import {
  loggerHandle,
  loggerHandleError,
} from 'emit-io-web/sveltekit'
import { emit } from './setup'

export const handle = loggerHandle({ logger: emit })
export const handleError = loggerHandleError()
// #endregion
