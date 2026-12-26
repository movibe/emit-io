// #region show
import Anthropic from '@anthropic-ai/sdk'
import { createAI } from 'emit-io-ai'
import { emit } from './setup'

const ai = createAI({
  logger: emit,
  prices: {
    'my-model': { input: 5, output: 25, cacheRead: 0.5 },
  },
})

export const anthropic = new Anthropic({ fetch: ai.fetch })
// #endregion
