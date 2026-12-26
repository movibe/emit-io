import { createOnRequestError } from 'emit-io-next'
import { emit } from './lib/logger'

export const onRequestError = createOnRequestError({ logger: emit })
