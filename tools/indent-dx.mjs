// Normalize indentation, sequential bindings and the order of declaration modifiers.
import {standaloneReader} from './reader.mjs'
import {takeCompiler} from './standalone.mjs'
import {catalogReader} from './documentation.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
let check, session, documentation
const changes = new Map()
const ignored = new Set(['_build', 'node_modules'])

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
  documentation ??= catalogReader(session.compiler)
  for (const {language, start, end} of documentation.codeBlocks(source)) {
    if (language !== 'dx' && language !== 'lisp') continue
    out += source.slice(from, start) + session.format('', source.slice(start, end), false)
    from = end
  }
  return out + source.slice(from)
}

function formatSource(path, label, markdown) {
  const source = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(readFileSync(path))
  const formatted = markdown ? formatMarkdown(source) : session.format(label, source)
  if (path === 0 && !check) {
    process.stdout.write(formatted)
    return
  }
  if (formatted === source) return
  if (check) {
    console.error(label)
    process.exitCode = 1
  } else {
    changes.set(path, formatted)
  }
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    const compiler = takeCompiler(args) ?? join(root, 'lib/dx.wasm')
    check = args[0] === '--check'
    if (check) args.shift()
    if (args.some(path => !path || path.startsWith('--') || (path === '-' && args.length !== 1))) {
      console.error('Usage: indent-dx.mjs [--compiler FILE.wasm] [--check] [FILE... | -]')
      process.exitCode = 2
    } else {
      session = standaloneReader(compiler)
      if (!args.length) visit(root)
      else if (args[0] === '-') formatFile(0, '<stdin>')
      else for (const path of args) formatFile(path, path, /\.md$/i.test(path))
      // Read and format every input before writing the first change.
      if (!process.exitCode) {
        for (const [path, formatted] of changes) writeFileSync(path, formatted)
      }
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
