import {codeBlocks} from './markdown.mjs'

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
  let row = -1
  for (const match of source.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    row++
    const line = match[1]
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
      // A generic declaration places its name inside the second field.
      if (current?.fields && ((depth === 1 && index === 1) ||
          (depth === 2 && counts[0] === 2 && index === 0))) {
        current.nameOffset = match.index + token.index
      }
      if ('([{'.includes(value)) {
        if (!depth) {
          current = {row, leading, markdown: leading.join('\n').trim(), tail: ''}
          if (signatures) {
            current.fields = []
            current.offset = match.index + token.index
          }
          leading = []
        }
        counts.push(0)
      } else if (depth === 1 && index === 0) {
        current.head = value
      }
    }
    leading = []
  }
  return forms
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
