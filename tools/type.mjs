import {coordinate} from './coordinate.mjs'
import {resolve} from 'node:path'
import {referenceCompiler, compileStandalone, definitionMatches, definitionPath, sourceDiagnostic, sourceLayout, takeCompiler} from './standalone.mjs'
import {readFile} from './check-source.mjs'

const [mode, ...args] = process.argv.slice(2)
const snapshot = mode === 'bindings' || mode === 'calls'
const effects = mode === 'effects'
const rename = mode === 'rename'
const references = mode === 'references' || rename
const syntax = snapshot ? '' : effects ? 'NAME' : references ? '{LINE COLUMN | --offset N | --select QUERY}'
  : '{LINE COLUMN | --offset N | --offsets N ... | --select QUERY}'
const usage = `Usage: dx ${mode} [--compiler FILE.wasm [--workspace DIR]] ${mode === 'calls' ? '[--bindings] ' : ''}FILE ${syntax}${rename ? ' NAME' : ''}`.trimEnd()
const definition = mode === 'definition'
if (args[0] === '--compiler' && !args[1]) {
  console.error(usage)
  process.exit(2)
}
const standalone = takeCompiler(args)
const workspace = standalone && args[0] === '--workspace' ? args.splice(0, 2)[1] : null
const withBindings = mode === 'calls' && args[0] === '--bindings'
if (withBindings) args.shift()
const [file, value, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  if (snapshot) {
    if (mode === 'calls') console.log('Use --bindings to include local bindings and reads from the same check.')
    const facts = mode === 'calls' ? 'calls, targets and argument slots' : 'local bindings and reads'
    console.log(`Print checked ${facts} as a versioned S-expression with UTF-16 spans.`)
    process.exit(0)
  }
  if (references) {
    if (rename) console.log('Preview a local rename on stdout without modifying the file.')
    else console.log('Find same-spelling symbols in this file that resolve to the selected definition.')
    console.log('Use a one-based line and column, a UTF-16 offset or a selector matching exactly one symbol.')
    process.exit(0)
  }
  if (!effects) console.log('Use --offset N for a zero-based UTF-16 offset from dx select --json.')
  if (!effects) console.log('Use --offsets N ... for a JSON array of answers in request order with null for misses.')
  if (!effects) console.log('Use --select QUERY to resolve atom matches with their UTF-16 spans in a single snapshot.')
  console.log(effects
    ? 'Report host imports, callback dependencies and unresolved calls for a function as an S-expression.'
    : definition
      ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
      : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
const offset = value === '--offset' && !effects
const batch = value === '--offsets' && !effects
const select = value === '--select' && !effects
function validRequest() {
  if (snapshot) return args.length === 1
  if (effects) return args.length === 2 && value
  if (batch) return !references && args.length >= 3 && args.slice(2).every(n => coordinate(n, 0))
  if (rename ? args.length !== 4 || !args[3] : args.length !== 3) return false
  if (select) return Boolean(column)
  return offset ? coordinate(column, 0) : coordinate(value) && coordinate(column)
}
if (workspace === '' || !file || !validRequest()) {
  console.error(usage)
  process.exit(2)
}
function query() {
  const entry = resolve(file)
  if ((snapshot || effects || references) && !standalone) throw new Error('dx ' + mode + ' requires the self-hosted compiler.')
  if ((offset || batch || select) && !standalone) throw new Error(value + ' requires the self-hosted compiler.')
  if (!standalone) {
    const {queryPosition, createCompilerSession} = referenceCompiler()
    return queryPosition(createCompilerSession(readFile), entry, mode, Number(value), Number(column))
  }
  const layout = sourceLayout(entry, workspace)
  try {
    if (snapshot) return compileStandalone(standalone, entry, withBindings ? 'calls-with-bindings' : mode, {layout}).toString().trimEnd()
    if (effects) return compileStandalone(standalone, entry, mode, {names: ['--', value], layout}).toString().trimEnd()
    const names = rename || offset || batch || select ? ['--', ...args.slice(1)] : [value, column]
    const answer = compileStandalone(standalone, entry, references ? mode : mode + '-at', {names, layout}).toString().trimEnd()
    if (rename) return JSON.parse(answer)
    if (references) return JSON.stringify(definitionMatches(JSON.parse(answer), layout))
    if (!definition || !answer) return answer
    if (select) return JSON.stringify(definitionMatches(JSON.parse(answer), layout))
    if (batch) return JSON.stringify(JSON.parse(answer).map(path => path && definitionPath(path, layout)))
    return definitionPath(answer, layout)
  } catch (error) {
    throw new Error(sourceDiagnostic(error.message, layout))
  }
}

try {
  const result = query()
  if (rename) process.stdout.write(result)
  else if (result) console.log(result)
  else {
    const location = offset ? `${file} at UTF-16 offset ${column}` : `${file}:${value}:${column}`
    console.error(effects ? `No effect report for ${value}` : `${location}: no ${mode} at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
