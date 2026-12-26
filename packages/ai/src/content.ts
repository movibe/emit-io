type Part = { type?: unknown; text?: unknown; toolName?: unknown; name?: unknown }

function partToText(part: unknown): string {
  if (typeof part === 'string') return part
  const { type, text, toolName, name } = (part ?? {}) as Part
  if (typeof text === 'string') return text
  const label = toolName ?? name
  return `[${type}${typeof label === 'string' ? ` ${label}` : ''}]`
}

function contentToText(content: unknown): string {
  return Array.isArray(content) ? content.map(partToText).join('\n') : partToText(content)
}

/**
 * Readable text of a conversation in the format of the AI SDK, Anthropic or OpenAI. What is not
 * text becomes a marker, such as `[image]` or `[tool-call search]`.
 */
export function conversationToText(system: unknown, messages: unknown): string {
  const blocks = system ? [`system: ${contentToText(system)}`] : []
  if (typeof messages === 'string') blocks.push(`user: ${messages}`)
  else if (Array.isArray(messages)) {
    for (const message of messages) {
      const { role, content } = (message ?? {}) as { role?: unknown; content?: unknown }
      blocks.push(role ? `${role}: ${contentToText(content)}` : partToText(message))
    }
  }
  return blocks.join('\n\n')
}
