import {coordinate} from './coordinate.mjs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compileStandalone, sourceLayout, takeCompiler} from './standalone.mjs'
import {createCompilerSession, queryPosition} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const [mode, ...args] = process.argv.slice(2)
const usage = `Usage: dx ${mode} [--compiler FILE.wasm [--workspace DIR]] FILE LINE COLUMN`
const definition = mode === 'definition'
if (args[0] === '--compiler' && !args[1]) {
  console.error(usage)
  process.exit(2)
}
const standalone = takeCompiler(args)
const workspace = standalone && args[0] === '--workspace' ? args.splice(0, 2)[1] : null
const [file, line, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  console.log(definition
    ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
    : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
if (workspace === '' || args.length !== 3 || !coordinate(line) || !coordinate(column)) {
  console.error(usage)
  process.exit(2)
}
function query() {
  const entry = resolve(file)
  if (!standalone) return queryPosition(createCompilerSession(readFile), entry, mode, Number(line), Number(column))
  const layout = sourceLayout(entry, workspace)
  const answer = compileStandalone(standalone, entry, mode + '-at', {names: [line, column], layout}).toString().trimEnd()
  if (!definition || !answer) return answer
  const root = answer.startsWith('std/') ? fileURLToPath(new URL('../', import.meta.url)) : layout.root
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
