import {takeCompiler} from './standalone.mjs'
import {fileURLToPath} from 'node:url'
import {standaloneReader} from './reader.mjs'
import {sourceText, replaceFile} from './select.mjs'

try {
  const args = process.argv.slice(2)
  const compiler = takeCompiler(args) ?? fileURLToPath(new URL('../lib/dx.wasm', import.meta.url))
  if (args.length !== 2 || args[0] !== '--write') throw new Error('Expected --write FILE')
  const path = args[1]
  if (path === '-') throw new Error('Cannot write to stdin')
  const source = sourceText(path)
  const fixed = standaloneReader(compiler).repair(path, source)
  if (fixed !== source) replaceFile(path, source, fixed)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
