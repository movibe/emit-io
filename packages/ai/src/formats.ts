import type { AIUsage } from './usage.js'

/** What is read from an answer, whole or one stream event at a time. */
export type Answer = {
  id?: string
  model?: string
  finishReason?: string
  /** The choices of a chat stream that have a finish reason */
  finishedChoices?: Set<number>
  usage?: AIUsage
  tools: string[]
  text: string
  /** The error that a stream reported after it had started */
  error?: string
}

export type Format = {
  operation: string
  /** Reads a complete JSON answer */
  read(body: any, answer: Answer): void
  /** Reads one event of a stream. Returns true when it carries output. */
  readEvent(event: any, answer: Answer): boolean
}

const known = (value: unknown): number | undefined =>
  typeof value === 'number' ? value : undefined

// ---- Anthropic Messages ----

/** `input_tokens` of Anthropic leaves out what was read from and written to the cache. */
function readAnthropicUsage(usage: any, answer: Answer): void {
  if (!usage) return
  const { usage: previous = {} } = answer
  const previousUncached =
    previous.inputTokens === undefined
      ? undefined
      : previous.inputTokens - (previous.cacheReadTokens ?? 0) - (previous.cacheWriteTokens ?? 0)
  // Stream events carry cumulative counts and leave out the ones that do not apply
  const uncached = known(usage.input_tokens) ?? previousUncached
  const cacheReadTokens = known(usage.cache_read_input_tokens) ?? previous.cacheReadTokens
  const cacheWriteTokens = known(usage.cache_creation_input_tokens) ?? previous.cacheWriteTokens
  answer.usage = {
    inputTokens:
      uncached === undefined
        ? undefined
        : uncached + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0),
    outputTokens: known(usage.output_tokens) ?? previous.outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens:
      known(usage.output_tokens_details?.thinking_tokens) ?? previous.reasoningTokens,
  }
}

function readAnthropicBlock(block: any, answer: Answer): void {
  if (block?.type === 'text') answer.text += block.text ?? ''
  else if (typeof block?.type === 'string' && block.type.endsWith('tool_use')) {
    answer.tools.push(String(block.name))
  }
}

const anthropicMessages: Format = {
  operation: 'chat',
  read(body, answer) {
    answer.id = body.id
    answer.model = body.model
    answer.finishReason = body.stop_reason ?? undefined
    for (const block of body.content ?? []) readAnthropicBlock(block, answer)
    readAnthropicUsage(body.usage, answer)
  },
  readEvent(event, answer) {
    switch (event.type) {
      case 'message_start':
        anthropicMessages.read(event.message, answer)
        return false
      case 'content_block_start':
        readAnthropicBlock(event.content_block, answer)
        return event.content_block?.type !== 'text' && event.content_block?.type !== 'thinking'
      case 'content_block_delta':
        answer.text += event.delta?.type === 'text_delta' ? event.delta.text : ''
        return event.delta?.type !== 'signature_delta'
      case 'message_delta':
        answer.finishReason = event.delta?.stop_reason ?? answer.finishReason
        readAnthropicUsage(event.usage, answer)
        return false
      case 'error':
        answer.error = event.error?.message ?? 'stream error'
        return false
      default:
        return false
    }
  },
}

// ---- OpenAI ----

function readOpenAIUsage(usage: any, answer: Answer): void {
  if (!usage) return
  // The Responses API says input and output, Chat Completions and Embeddings prompt and completion
  const input = usage.input_tokens_details ?? usage.prompt_tokens_details
  const output = usage.output_tokens_details ?? usage.completion_tokens_details
  answer.usage = {
    inputTokens: known(usage.input_tokens ?? usage.prompt_tokens),
    outputTokens: known(usage.output_tokens ?? usage.completion_tokens),
    cacheReadTokens: known(input?.cached_tokens),
    cacheWriteTokens: known(input?.cache_write_tokens),
    reasoningTokens: known(output?.reasoning_tokens),
  }
}

const openAIResponses: Format = {
  operation: 'chat',
  read(body, answer) {
    answer.id = body.id
    answer.model = body.model
    answer.finishReason = body.incomplete_details?.reason ?? body.status
    answer.text = ''
    for (const item of body.output ?? []) {
      if (item.type === 'message') {
        for (const part of item.content ?? []) answer.text += part.text ?? ''
      } else if (typeof item.type === 'string' && item.type.endsWith('_call')) {
        answer.tools.push(item.name ?? item.type.replace(/_call$/, ''))
      }
    }
    readOpenAIUsage(body.usage, answer)
    if (body.status === 'failed') answer.error = body.error?.message ?? 'response failed'
  },
  readEvent(event, answer) {
    if (/^response\.(completed|incomplete|failed)$/.test(event.type)) {
      openAIResponses.read(event.response, answer)
    } else if (event.type === 'error') {
      answer.error = event.message ?? event.error?.message ?? 'stream error'
    }
    return typeof event.type === 'string' && event.type.endsWith('.delta')
  },
}

const openAIChat: Format = {
  operation: 'chat',
  read(body, answer) {
    answer.id = body.id
    answer.model = body.model
    for (const { finish_reason: reason, message } of body.choices ?? []) {
      answer.finishReason ??= reason ?? undefined
      answer.text += message?.content ?? ''
      for (const call of message?.tool_calls ?? []) {
        answer.tools.push(call.function?.name ?? call.custom?.name ?? call.type)
      }
    }
    readOpenAIUsage(body.usage, answer)
  },
  readEvent(event, answer) {
    if (event.error) answer.error = event.error.message ?? 'stream error'
    answer.id ??= event.id
    answer.model ??= event.model
    // In a chunk of its own, and only with `stream_options: { include_usage: true }`
    readOpenAIUsage(event.usage, answer)
    let hasOutput = false
    for (const { index = 0, delta, finish_reason: reason } of event.choices ?? []) {
      if (reason) {
        answer.finishReason ??= reason
        answer.finishedChoices ??= new Set()
        answer.finishedChoices.add(index)
      }
      answer.text += delta?.content ?? ''
      for (const call of delta?.tool_calls ?? []) {
        // Only the first chunk of a call has its name
        const name = call.function?.name ?? call.custom?.name
        if (name) answer.tools.push(name)
      }
      hasOutput ||= Boolean(delta?.content || delta?.refusal || delta?.tool_calls?.length)
    }
    return hasOutput
  },
}

const openAIEmbeddings: Format = {
  operation: 'embeddings',
  read(body, answer) {
    answer.model = body.model
    readOpenAIUsage(body.usage, answer)
  },
  readEvent: () => false,
}

const FORMATS: Array<[path: RegExp, format: Format]> = [
  [/\/messages$/, anthropicMessages],
  [/\/responses$/, openAIResponses],
  [/\/chat\/completions$/, openAIChat],
  [/\/embeddings$/, openAIEmbeddings],
]

/** Undefined for the requests that do not call a model, such as counting tokens. */
export function getFormat(path: string): Format | undefined {
  return FORMATS.find(([pattern]) => pattern.test(path))?.[1]
}
