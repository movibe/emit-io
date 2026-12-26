// #region show
// instrumentation.ts
import { createOnRequestError } from 'emit-io-next'
import { emit } from './lib/emit'

export const onRequestError = createOnRequestError({
  logger: emit,
})
// #endregion
