import type { Plugin } from '../types.js'

export type StackFrame = {
  function?: string
  file?: string
  line?: number
  col?: number
  raw: string
}

export type NormalizeStackOptions = {
  /** Read stack from entry.error.stack (default true) */
  fromError?: boolean
  /** Read stack from entry.context.stack (default true) */
  fromContext?: boolean
  /** Limit number of frames */
  maxFrames?: number
}

export function normalizeStack(opts?: NormalizeStackOptions): Plugin {
  const fromError = opts?.fromError ?? true
  const fromContext = opts?.fromContext ?? true
  const maxFrames = opts?.maxFrames

  return (entry) => {
    const stack =
      (fromError && entry.error?.stack) ||
      (fromContext && typeof entry.context?.stack === 'string' ? entry.context.stack : undefined)
    if (!stack) return entry

    const frames = parseStack(stack)
    const limited = maxFrames ? frames.slice(0, maxFrames) : frames

    return {
      ...entry,
      context: { ...entry.context, stackFrames: limited },
    }
  }
}

const V8_RE = /^\s*at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/
const WEBKIT_RE = /^(.*?)@(.+?):(\d+):(\d+)$/
const NATIVE_RE = /@\[native code\]$/
/** "TypeError: ..." — checked before the frame patterns, which a message could match by accident */
const ERROR_HEADER_RE = /^[\w$.]+: /

function parseLine(raw: string): StackFrame {
  const line = raw.trim()
  const match = V8_RE.exec(line) ?? WEBKIT_RE.exec(line)
  if (!match) return { raw }
  return {
    function: match[1] || undefined,
    file: match[2],
    line: Number(match[3]),
    col: Number(match[4]),
    raw,
  }
}

/** WebKit and Hermes may omit the message line, so the first line can already be a frame. */
function startsWithFrame(firstLine: string): boolean {
  const line = firstLine.trim()
  if (ERROR_HEADER_RE.test(line)) return false
  return parseLine(line).file !== undefined || NATIVE_RE.test(line)
}

function parseStack(stack: string): StackFrame[] {
  const lines = stack.split('\n')
  return (startsWithFrame(lines[0]) ? lines : lines.slice(1))
    .filter((line) => line.trim())
    .map(parseLine)
}
