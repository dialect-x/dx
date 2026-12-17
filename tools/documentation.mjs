import {existsSync, readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {toolModule} from './standalone.mjs'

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

/** Lists the dX documentation entry points shared by the checkout and the bundle. */
export const catalogExports = ['catalog', 'code-blocks', 'example-source', 'length', 'copy-text']

/** Opens the bundled reader or builds the checkout reader when a compiler is available. */
export function catalogReader(compiler) {
  const path = new URL('../lib/catalog.wasm', import.meta.url)
  const module = existsSync(path) ? new WebAssembly.Module(readFileSync(path))
    : compiler && toolModule(compiler, fileURLToPath(new URL('../pkg/catalog.dx', import.meta.url)), catalogExports)
  if (!module) return
  const api = new WebAssembly.Instance(module).exports
  function reserve(units) {
    const bytes = units * 2
    const extra = bytes - api.memory.buffer.byteLength
    if (extra > 0) api.memory.grow(Math.ceil(extra / 65536))
    return Buffer.from(api.memory.buffer, 0, bytes)
  }
  function read(source, operation) {
    reserve(source.length).write(source, 'utf16le')
    const result = operation(source.length)
    const buffer = reserve(api.length(result))
    api['copy-text'](result)
    return buffer.toString('utf16le')
  }
  return {
    catalog: source => JSON.parse(read(source, api.catalog)),
    codeBlocks: source => JSON.parse(read(source, api['code-blocks'])),
    exampleSource: source => read(source, api['example-source']) || undefined,
  }
}
