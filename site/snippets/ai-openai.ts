// #region show
import { createAI } from 'emit-io-ai'
import OpenAI from 'openai'
import { emit } from './setup'

const ai = createAI({
  logger: emit,
  prices: {
    'my-model': { input: 5, output: 25, cacheRead: 0.5 },
  },
})

export const openai = new OpenAI({ fetch: ai.fetch })
// #endregion
