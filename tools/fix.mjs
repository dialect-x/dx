import {takeCompiler} from './standalone.mjs'
import {localCompiler} from './local-compiler.mjs'
import {standaloneReader} from './reader.mjs'
import {repair} from './indent-dx.mjs'
import {createCompilerSession} from './compiler-session.mjs'
import {sourceText, replaceFile} from './select.mjs'

try {
  const args = process.argv.slice(2)
  const compiler = takeCompiler(args) ?? localCompiler()
  const write = args[0] === '--write'
  if (write) args.shift()
  if (args.length !== 1 || args[0].startsWith('--')) throw new Error('Usage: dx fix [--compiler FILE.wasm] [--write] FILE')
  const path = args[0]
  const source = sourceText(path)
  const session = compiler ? standaloneReader(compiler) : createCompilerSession(sourceText)
  let fixed = source
  try {
    session.form_ranges(path, source)
  } catch (error) {
    try {
      fixed = repair(source)
    } catch (failure) {
      throw new Error(path + ':' + failure.message)
    }
    if (fixed === source) throw error
    session.form_ranges(path, fixed)
  }
  if (!write) process.stdout.write(fixed)
  else if (fixed !== source) replaceFile(path, source, fixed)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
