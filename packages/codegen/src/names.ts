/**
 * Convert each name, adding a numeric suffix where two names convert to the same result.
 *
 * Names that need the least conversion are assigned first, so adding `page-view` to a schema
 * never renames what was already generated for `page_view`.
 */
export function uniqueNames(
  names: string[],
  convert: (name: string) => string,
): Map<string, string> {
  const rank = (name: string) => (convert(name) === name ? 0 : /^\w+$/.test(name) ? 1 : 2)
  const result = new Map<string, string>()
  const used = new Set<string>()
  for (const name of [...names].sort((a, b) => rank(a) - rank(b))) {
    const base = convert(name)
    let candidate = base
    for (let n = 2; used.has(candidate); n++) candidate = `${base}_${n}`
    used.add(candidate)
    result.set(name, candidate)
  }
  return result
}

export function toMethodName(name: string): string {
  const camel = name
    .replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
    .replace(/[^\p{ID_Continue}$]+(.)?/gu, (_, c?: string) => c?.toUpperCase() ?? '')
  if (camel === '') return 'event'
  return /^[\p{ID_Start}$_]/u.test(camel) ? camel : `_${camel}`
}

export function toFileName(name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we strip
  return name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
}
