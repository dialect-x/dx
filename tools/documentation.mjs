import {codeBlocks, proseLines} from './markdown.mjs'

/** Read the same detached first-line block as std/comment and keep its example coordinates. */
export function moduleHeader(source) {
  if (!source.startsWith('; @module')) return
  const lines = source.split(/\r\n|[\r\n]/)
  if (lines[0] !== '; @module') return
  const leading = []
  let row = 1
  while (lines[row]?.startsWith(';')) leading.push(lines[row++].replace(/^; ?/, ''))
  if (!leading.length || lines[row]) return
  return {row, leading, markdown: leading.join('\n')}
}

// Keep Markdown intact and leave type information in the declaration.
/** Collect leading documentation and same-line tail notes on top-level forms. */
export function declarations(source, signatures = false) {
  const forms = []
  let leading = []
  const counts = []
  let current
  for (const [row, line] of source.split(/\r\n|[\r\n]/).entries()) {
    const comment = /^\s*;(.*)$/.exec(line)
    if (!counts.length && comment) {
      leading.push(comment[1].replace(/^ /, ''))
      continue
    }
    // A quoted delimiter or a comment inside a body cannot end the declaration.
    for (const token of line.matchAll(/"(?:\\.|[^"\\])*"|;.*|[()[\]{}]|[^\s,;()[\]{}"]+/g)) {
      const value = token[0]
      // Keep the outer fields separate so a signature never needs to parse the body.
      if (current?.fields && !value.startsWith(';') && !(counts.length === 1 && value === ')')) {
        if (counts.length === 1) current.fields.push('')
        const index = current.fields.length - 1
        const previous = current.fields[index]
        const space = previous && !'([{'.includes(previous.at(-1)) && !')]}'.includes(value)
        current.fields[index] += (space ? ' ' : '') + value
      }
      if (value.startsWith(';')) break
      if (')]}'.includes(value)) {
        counts.pop()
        if (counts.length || !current) continue
        current.tail = /^\s*;(.*)$/.exec(line.slice(token.index + 1))?.[1].trim() ?? ''
        forms.push(current)
        current = undefined
        continue
      }
      const depth = counts.length
      const index = depth ? counts[depth - 1]++ : 0
      if ('([{'.includes(value)) {
        if (!depth) {
          current = {row, leading, markdown: leading.join('\n').trim(), tail: ''}
          if (signatures) current.fields = []
          leading = []
        }
        counts.push(0)
      } else if (depth === 1 && index === 0) {
        current.head = value
        if (value === 'fn') current.parameters = new Set()
      } else if (depth === 3 && counts[0] === 3 && index === 0 && value !== '_') {
        // Only the first atom of each parameter in (fn NAME [(NAME TYPE ...)] ...) binds a name.
        current.parameters?.add(value)
      }
    }
    leading = []
  }
  return forms
}

/** Check a public declaration's summary and optional documentation tags. */
export function problem({markdown, tail, parameters: declared}) {
  const text = markdown || tail
  if (!text || text.startsWith('@')) return 'expected a documentation summary'
  const parameters = new Set()
  let returns = false
  for (const line of proseLines(text)) {
    if (/^(?:;|Use (?:to|when you want to) )/.test(line)) return 'write a direct summary with a single ;'
    if (/^@returns\b/.test(line)) {
      if (returns || !/^@returns\s+\S/.test(line)) return 'expected one nonempty @returns description'
      returns = true
    }
    if (/^@param\b/.test(line)) {
      const name = /^@param\s+(\S+)\s+\S/.exec(line)?.[1]
      if (!name) return 'expected @param NAME DESCRIPTION'
      if (parameters.has(name)) return 'duplicate @param ' + name
      if (declared && !declared.has(name)) return 'unknown @param ' + name
      parameters.add(name)
    }
  }
}

/** Exposes marked examples in the module scope while retaining source coordinates. */
export function exampleSource(source) {
  if (!source.includes('@example')) return
  let lines
  const header = moduleHeader(source)
  const forms = declarations(source)
  if (header) forms.unshift(header)
  for (const {row, leading} of forms) {
    if (!leading.includes('@example')) continue
    const markdown = leading.join('\n')
    for (const block of codeBlocks(markdown)) {
      if (block.language !== 'dx' || leading[block.line - 2] !== '@example') continue
      lines ??= source.split(/\r\n|[\r\n]/)
      const start = row - leading.length + block.line
      const count = markdown.slice(block.start, block.end).split('\n').length - 1
      for (let i = start; i < start + count; i++) {
        lines[i] = lines[i].replace(';', ' ')
      }
    }
  }
  return lines?.join('\n')
}
