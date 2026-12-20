import {takeCompiler} from './standalone.mjs'
import {fileURLToPath} from 'node:url'
import {standaloneReader, writePreview} from './reader.mjs'
import {sourceText, replaceFile} from './select.mjs'

try {
  const args = process.argv.slice(2)
  const compiler = takeCompiler(args) ?? fileURLToPath(new URL('../lib/dx.wasm', import.meta.url))
  const write = args[0] === '--write'
  const edits = args[0] === '--edits'
  if (write || edits) args.shift()
  if (args.length !== 1 || args[0].startsWith('--')) throw new Error('Usage: dx fix [--compiler FILE.wasm] ([--edits] (FILE | -) | --write FILE)')
  const path = args[0]
  if (write && path === '-') throw new Error('Cannot write to stdin')
  const source = sourceText(path === '-' ? 0 : path)
  const fixed = standaloneReader(compiler).repair(path === '-' ? '<stdin>' : path, source, edits)
  if (!write) writePreview(fixed)
  else if (fixed !== source) replaceFile(path, source, fixed)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
