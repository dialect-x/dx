// Normalize indentation, sequential bindings and the order of declaration modifiers.
import {standaloneReader, writePreview} from './reader.mjs'
import {takeCompiler} from './standalone.mjs'
import {catalogReader} from './documentation.mjs'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const bundled = existsSync(join(root, 'lib/catalog.wasm'))
let check, compiler, format
const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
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
      formatFile(path, relative(root, path))
    }
  }
}

function formatFile(path, label) {
  try {
    const source = decoder.decode(readFileSync(path))
    // A checkout with an older catalog can still use its source reader.
    if (!format && (bundled || /\.md$/i.test(label))) format = catalogReader(compiler).format
    format ??= standaloneReader(compiler).format
    const formatted = format(label, source)
    if (path === 0 && !check) return writePreview(formatted)
    if (formatted === source) return
    if (!check) return changes.set(path, formatted)
    console.error(label)
  } catch (error) {
    console.error(error.message.startsWith(label + ':') ? error.message : label + ': ' + error.message)
  }
  process.exitCode = 1
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    // Retry a failed in-place write through the original descriptor, even after an unlink.
    if (process.platform === 'linux' && args[0] === '--retry-write' && args.length === 3) {
      const bytes = readFileSync(0)
      if (String(bytes.length) !== args[2]) throw new Error('Incomplete formatter output')
      try {
        writeFileSync('/proc/self/fd/3', bytes)
      } catch (error) {
        throw new Error(error.message.replace('/proc/self/fd/3', () => args[1]))
      }
      process.exit(0)
    }
    const selected = takeCompiler(args)
    compiler = selected ?? join(root, 'lib/dx.wasm')
    check = args[0] === '--check'
    if (check) args.shift()
    if (args.some(path => !path || path.startsWith('--') || (path === '-' && args.length !== 1))) {
      console.error('Usage: indent-dx.mjs [--compiler FILE.wasm] [--check] [FILE... | -]')
      process.exitCode = 2
    } else {
      // Validate a selected compiler before an installed command reads any input.
      if (selected && bundled) format = standaloneReader(selected).format
      if (!args.length) visit(root)
      else if (args[0] === '-') formatFile(0, '<stdin>')
      else for (const path of args) formatFile(path, path)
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
