import {coordinate} from './coordinate.mjs'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compileStandalone, takeCompiler} from './standalone.mjs'
import {createCompilerSession, queryPosition} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const [mode, ...args] = process.argv.slice(2)
const usage = `Usage: dx ${mode} [--compiler FILE.wasm] FILE LINE COLUMN`
const definition = mode === 'definition'
if (args[0] === '--compiler' && !args[1]) {
  console.error(usage)
  process.exit(2)
}
const standalone = takeCompiler(args)
const [file, line, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  console.log(definition
    ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
    : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
if (args.length !== 3 || !coordinate(line) || !coordinate(column)) {
  console.error(usage)
  process.exit(2)
}
function query() {
  const entry = resolve(file)
  if (!standalone) return queryPosition(createCompilerSession(readFile), entry, mode, Number(line), Number(column))
  const answer = compileStandalone(standalone, entry, mode + '-at', {names: [line, column]}).toString().trimEnd()
  if (!definition || !answer) return answer
  const root = answer.startsWith('std/') ? fileURLToPath(new URL('../', import.meta.url)) : dirname(entry)
  return resolve(root, answer)
}

try {
  const result = query()
  if (result) console.log(result)
  else {
    console.error(`${file}:${line}:${column}: no ${mode} at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
