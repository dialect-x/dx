import {coordinate} from './coordinate.mjs'
import {resolve} from 'node:path'
import {compileStandalone, definitionPath, sourceDiagnostic, sourceLayout, takeCompiler} from './standalone.mjs'
import {createCompilerSession, queryPosition} from './compiler-session.mjs'
import {readFile} from './check-source.mjs'

const [mode, ...args] = process.argv.slice(2)
const effects = mode === 'effects'
const usage = `Usage: dx ${mode} [--compiler FILE.wasm [--workspace DIR]] FILE ${effects ? 'NAME' : '{LINE COLUMN | --offset N | --offsets N ...}'}`
const definition = mode === 'definition'
if (args[0] === '--compiler' && !args[1]) {
  console.error(usage)
  process.exit(2)
}
const standalone = takeCompiler(args)
const workspace = standalone && args[0] === '--workspace' ? args.splice(0, 2)[1] : null
const [file, value, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  if (!effects) console.log('Use --offset N for a zero-based UTF-16 offset from dx select --json.')
  if (!effects) console.log('Use --offsets N ... for a JSON array of answers in request order with null for misses.')
  console.log(effects
    ? 'Report host imports, callback dependencies and unresolved calls for a function as an S-expression.'
    : definition
      ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
      : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
const offset = value === '--offset' && !effects
const batch = value === '--offsets' && !effects
const valid = effects ? args.length === 2 && value
  : batch ? args.length >= 3 && args.slice(2).every(n => coordinate(n, 0))
    : args.length === 3 && (offset ? coordinate(column, 0) : coordinate(value) && coordinate(column))
if (workspace === '' || !file || !valid) {
  console.error(usage)
  process.exit(2)
}
function query() {
  const entry = resolve(file)
  if (effects && !standalone) throw new Error('dx effects requires the self-hosted compiler.')
  if ((offset || batch) && !standalone) throw new Error(value + ' requires the self-hosted compiler.')
  if (!standalone) return queryPosition(createCompilerSession(readFile), entry, mode, Number(value), Number(column))
  const layout = sourceLayout(entry, workspace)
  try {
    if (effects) return compileStandalone(standalone, entry, mode, {names: ['--', value], layout}).toString().trimEnd()
    const names = offset || batch ? ['--', ...args.slice(1)] : [value, column]
    const answer = compileStandalone(standalone, entry, mode + '-at', {names, layout}).toString().trimEnd()
    if (!definition || !answer) return answer
    if (batch) return JSON.stringify(JSON.parse(answer).map(path => path && definitionPath(path, layout)))
    return definitionPath(answer, layout)
  } catch (error) {
    throw new Error(sourceDiagnostic(error.message, layout))
  }
}

try {
  const result = query()
  if (result) console.log(result)
  else {
    const location = offset ? `${file} at UTF-16 offset ${column}` : `${file}:${value}:${column}`
    console.error(effects ? `No effect report for ${value}` : `${location}: no ${mode} at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
