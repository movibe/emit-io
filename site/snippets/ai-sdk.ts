import { emit } from './setup'

declare const model: Parameters<
  typeof generateText
>[0]['model']
declare const prompt: string

// #region show
import { generateText, registerTelemetry } from 'ai'
import { createAI } from 'emit-io-ai'

const ai = createAI({
  logger: emit,
  prices: {
    'my-model': { input: 5, output: 25, cacheRead: 0.5 },
  },
})
registerTelemetry(ai.telemetry)

await generateText({
  model,
  prompt,
  telemetry: { functionId: 'support-chat' },
})
// #endregion
