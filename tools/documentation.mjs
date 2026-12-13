// Keep Markdown intact and leave type information in the declaration.
/** Collect leading documentation and same-line tail notes on top-level forms. */
export function declarations(source) {
  const forms = []
  let leading = []
  let depth = 0
  let current
  for (const [row, line] of source.split(/\r?\n/).entries()) {
    const comment = /^\s*;(.*)$/.exec(line)
    if (!depth && comment) {
      leading.push(comment[1].replace(/^ /, ''))
      continue
    }
    // A quoted delimiter or a comment inside a body cannot end the declaration.
    for (const token of line.matchAll(/"(?:\\.|[^"\\])*"|;.*|[()]/g)) {
      if (token[0] === '(') {
        depth++
        if (depth !== 1) continue
        const head = /^\(\s*([^\s()]+)/.exec(line.slice(token.index))?.[1]
        current = {row, head, markdown: leading.join('\n').trim(), tail: ''}
        leading = []
      } else if (token[0] === ')') {
        depth--
        if (depth !== 0) continue
        current.tail = /^\s*;(.*)$/.exec(line.slice(token.index + 1))?.[1].trim() ?? ''
        forms.push(current)
      }
    }
    leading = []
  }
  return forms
}

/** Check a public declaration's summary and optional documentation tags. */
export function problem({markdown, tail}) {
  const text = markdown || tail
  if (!text || text.startsWith('@')) return 'expected a documentation summary'
  let fenced = false
  let returns = false
  for (const line of text.split('\n')) {
    if (/^```/.test(line)) fenced = !fenced
    if (fenced) continue
    if (/^(?:;|Use (?:to|when you want to) )/.test(line)) return 'write a direct summary with a single ;'
    if (/^@returns\b/.test(line)) {
      if (returns || !/^@returns\s+\S/.test(line)) return 'expected one nonempty @returns description'
      returns = true
    }
    if (/^@param\b/.test(line) && !/^@param\s+\S+\s+\S/.test(line)) return 'expected @param NAME DESCRIPTION'
  }
}
