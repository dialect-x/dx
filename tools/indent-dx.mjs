// Normalize indentation, sequential bindings and the order of declaration modifiers.
import {standaloneReader} from './reader.mjs'
import {takeCompiler} from './standalone.mjs'
import {codeBlocks} from './markdown.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
let check, session
const ignored = new Set(['_build', 'node_modules'])

/** Infers missing closing delimiters from indentation and preserves whitespace and comments. */
export function repair(source) {
  const repairs = []
  function fail(offset, message) {
    const lines = source.slice(0, offset).split(/\r\n|\r|\n/)
    const column = [...lines.at(-1)].length + 1
    throw new SyntaxError(`${lines.length}:${column}: ${message}`)
  }
  const pairs = {'(': ')', '[': ']', '{': '}'}
  const openers = []
  let lastCode = 0
  function closePending() {
    const text = openers.reverse().map(item => pairs[item.char]).join('')
    repairs.push({at: lastCode, text})
    openers.length = 0
  }
  for (const match of source.matchAll(/[^\r\n]+/g)) {
    const line = match[0], start = match.index
    if (start === 0 && line.startsWith('#!')) continue
    const content = line.replace(/^[ \t]+/, '')
    if (!content) continue
    const offset = start + line.length - content.length
    const code = !content.startsWith(';')
    if (code && start === offset && openers.length) {
      if (!/^\((?:fn|struct|enum|impl|trait|type|namespace|import|export|memory)(?:[/-][^\s()]*)?\s/.test(content)) {
        fail(offset, 'unclear declaration boundary')
      }
      closePending()
    }
    let depth = openers.length
    for (const closer of content) {
      if (!')]}'.includes(closer)) break
      depth--
    }
    const spaces = depth < openers.length
      ? openers[Math.max(0, depth)]?.spaces ?? 0
      : (openers.at(-1)?.spaces ?? -2) + 2
    if (code && line.slice(0, offset - start) !== ' '.repeat(spaces)) {
      fail(offset, 'ambiguous indentation')
    }
    let quote = -1
    for (let i = 0; i < content.length; i++) {
      const c = content[i]
      // Count direct children only when a repair may need to distinguish a complete binding pair from a partial expression.
      if (code && quote < 0 && openers.length && !/[\s,;)\]}]/u.test(c) &&
          ('([{"'.includes(c) || !i || /[\s,()[\]{}"]/u.test(content[i - 1]))) {
        openers.at(-1).children++
      }
      if (code && (quote >= 0 || !/[\s,;]/u.test(c))) lastCode = offset + i + 1
      if (quote >= 0 && c === '\\') i++
      else if (c === '"') quote = quote < 0 ? i : -1
      else if (quote < 0 && c === ';') break
      else if (quote < 0 && '([{'.includes(c)) {
        openers.push({spaces, char: c, offset: offset + i, children: 0})
      } else if (quote < 0 && ')]}'.includes(c)) {
        const opener = openers.pop()
        if (!opener) fail(offset + i, `unexpected '${c}'`)
        if (pairs[opener.char] !== c) {
          const bindings = openers.at(-1)
          const parent = openers.at(-2)
          if (c === ']' && opener.char === '(' && opener.children === 2 &&
              bindings?.char === '[' && parent?.char === '(' &&
              /^\(\s*let\/\*\s*$/u.test(source.slice(parent.offset, bindings.offset))) {
            repairs.push({at: offset + i, text: ')'})
            openers.pop()
            continue
          }
          fail(offset + i, `expected '${pairs[opener.char]}', found '${c}'`)
        }
      }
    }
    if (quote >= 0) fail(offset + quote, 'unterminated string')
  }
  if (openers.length) closePending()
  let out = '', from = 0
  for (const {at, text} of repairs) {
    out += source.slice(from, at) + text
    from = at
  }
  return out + source.slice(from)
}

function visit(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory() && (!entry.name.startsWith('.') || entry.name === '.claude') && !ignored.has(entry.name)) {
      visit(path)
    } else if (entry.isFile() && /\.(dx|md)$/.test(entry.name)) {
      if (check && /[A-Z_].*\.dx$/.test(entry.name)) {
        console.error(relative(root, path) + ' must use lowercase words separated by hyphens')
        process.exitCode = 1
      }
      formatFile(path, relative(root, path), entry.name.endsWith('.md'))
    }
  }
}

function formatFile(path, label, markdown = false) {
  try {
    formatSource(path, label, markdown)
  } catch (error) {
    console.error(error.message.startsWith(label + ':') ? error.message : label + ': ' + error.message)
    process.exitCode = 1
  }
}

function formatMarkdown(source) {
  let out = '', from = 0
  for (const {language, start, end} of codeBlocks(source)) {
    if (language !== 'dx' && language !== 'lisp') continue
    out += source.slice(from, start) + session.format('', source.slice(start, end), false)
    from = end
  }
  return out + source.slice(from)
}

function formatSource(path, label, markdown) {
  const source = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(readFileSync(path))
  const formatted = markdown ? formatMarkdown(source) : session.format(label, source)
  if (formatted === source) return
  if (check) {
    console.error(label)
    process.exitCode = 1
  } else {
    writeFileSync(path, formatted)
  }
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    const compiler = takeCompiler(args) ?? join(root, 'lib/dx.wasm')
    check = args[0] === '--check'
    if (check) args.shift()
    if (args.length > 1) {
      console.error('Usage: indent-dx.mjs [--compiler FILE.wasm] [--check] [FILE]')
      process.exitCode = 2
    } else {
      session = standaloneReader(compiler)
      if (!args.length) visit(root)
      else formatFile(args[0], args[0], /\.md$/i.test(args[0]))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
