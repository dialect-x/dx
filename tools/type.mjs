import {localCompiler} from './local-compiler.mjs'
import {coordinate} from './coordinate.mjs'
import {compileStandalone, definitionMatches, definitionPath, sourceDiagnostic, takeCompiler, withSourceLayout} from './standalone.mjs'

const [mode, ...args] = process.argv.slice(2)
const snapshot = mode === 'bindings' || mode === 'calls'
const effects = mode === 'effects'
const rename = mode === 'rename'
const references = mode === 'references' || rename
const syntax = snapshot ? '' : effects ? '{NAME [NAME ...] | --select QUERY}' : references ? '{LINE COLUMN | --offset N | --select QUERY}'
  : '{LINE COLUMN | --offset N | --offsets N ... | --select QUERY}'
const prefix = `Usage: dx ${mode} [--compiler FILE.wasm [--workspace DIR]]`
const usage = `${prefix} ${mode === 'calls' ? '[--bindings] ' : ''}(FILE | -) ${syntax}${rename ? ' NAME' : ''}`.trimEnd()
const combinedUsage = prefix + ' --with-definition (FILE | -) {--offsets N ... | --select QUERY}'
const sexpUsage = prefix + ' --sexp [--with-definition] (FILE | -) --select QUERY'
const definition = mode === 'definition'
if (args[0] === '--compiler' && !args[1]) {
  console.error(usage)
  process.exit(2)
}
let standalone = takeCompiler(args)
const workspace = args[0] === '--workspace' ? args.splice(0, 2)[1] : null
const withBindings = mode === 'calls' && args[0] === '--bindings'
if (withBindings) args.shift()
let combined = false
let sexp = false
while (mode === 'type' && ['--sexp', '--with-definition'].includes(args[0])) {
  const structured = args.shift() === '--sexp'
  if (structured ? sexp : combined) {
    console.error(sexpUsage)
    process.exit(2)
  }
  if (structured) sexp = true
  else combined = true
}
const [file, value, column] = args
if (args.length === 1 && ['-h', '--help'].includes(file)) {
  console.log(usage)
  if (mode === 'type') {
    console.log(combinedUsage)
    console.log(sexpUsage)
    console.log('Use --sexp with --select to query written names, spans, types and function results.')
  }
  console.log('Use - to read dX from stdin. Use --workspace DIR for local imports.')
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
  if (mode === 'type') console.log('Use --with-definition before the source with --offsets or --select to get both fields in one pass.')
  if (!effects) console.log('Use --offset N for a zero-based UTF-16 offset from dx select --json.')
  if (!effects) console.log('Use --offsets N ... for a JSON array of answers in request order with null for misses.')
  if (effects) console.log('Use --select QUERY to report matching top-level function declarations in source order.')
  else console.log('Use --select QUERY to resolve atom matches with their UTF-16 spans in a single snapshot.')
  console.log(effects
    ? 'Report host imports, callback dependencies and unresolved calls.\nPass several names for a single (reports ...) tree in request order.'
    : definition
      ? 'Print the source path, line and column of a binding, function, field, enum case, type, trait or trait member referenced at a one-based position.'
      : 'Print a local, function, record field or enum constructor type at a one-based line and column.')
  process.exit(0)
}
const offset = value === '--offset' && !effects
const batch = value === '--offsets' && !effects
const select = value === '--select'
function validRequest() {
  if (sexp && !select) return false
  if (combined && !batch && !select) return false
  if (snapshot) return args.length === 1
  if (effects) return select ? args.length === 3 && Boolean(column) : args.length >= 2 && args.slice(1).every(Boolean)
  if (batch) return !references && args.length >= 3 && args.slice(2).every(n => coordinate(n, 0))
  if (rename ? args.length !== 4 || !args[3] : args.length !== 3) return false
  if (select) return Boolean(column)
  return offset ? coordinate(column, 0) : coordinate(value) && coordinate(column)
}
if (workspace === '' || !file || !validRequest()) {
  console.error(sexp ? sexpUsage : combined ? combinedUsage : usage)
  process.exit(2)
}
// Keep names and resolved paths quoted while leaving compiler types open to selectors.
function typeForms(rows, layout) {
  return rows.map(({name, start, end, type, result, definition}) => {
    const output = result ? ' :result ' + result : ''
    const location = combined ? ' :definition ' + (definition ? JSON.stringify(definitionPath(definition, layout)) : '()') : ''
    return `(type ${JSON.stringify(name)} (span ${start} ${end}) :type ${type ?? '()'}${output}${location})`
  }).join('\n')
}

function query(layout) {
  try {
    if (snapshot) return compileStandalone(standalone, file, withBindings ? 'calls-with-bindings' : mode, {layout}).toString().trimEnd()
    if (effects) return compileStandalone(standalone, file, mode, {names: ['--', ...args.slice(1)], layout}).toString().trimEnd()
    const names = rename || offset || batch || select ? ['--', ...args.slice(1)] : [value, column]
    if (sexp) names.splice(1, 0, combined ? '--type-facts-with-definition' : '--type-facts')
    else if (combined) names.splice(1, 0, '--with-definition')
    const answer = compileStandalone(standalone, file, references ? mode : mode + '-at', {names, layout}).toString().trimEnd()
    if (sexp) return typeForms(JSON.parse(answer), layout)
    if (rename) return JSON.parse(answer)
    if (references || combined) return JSON.stringify(definitionMatches(JSON.parse(answer), layout))
    if (!definition || !answer) return answer
    if (select) return JSON.stringify(definitionMatches(JSON.parse(answer), layout))
    if (batch) return JSON.stringify(JSON.parse(answer).map(path => path && definitionPath(path, layout)))
    return definitionPath(answer, layout)
  } catch (error) {
    throw new Error(sourceDiagnostic(error.message, layout))
  }
}

try {
  standalone ??= localCompiler()
  const result = withSourceLayout(file, workspace, query)
  if (rename || (sexp && !result)) process.stdout.write(result)
  else if (result) console.log(result)
  else {
    const label = file === '-' ? '<stdin>' : file
    const location = offset ? `${label} at UTF-16 offset ${column}` : `${label}:${value}:${column}`
    console.error(effects ? `No effect report for ${value}` : `${location}: no ${mode} at this position`)
    process.exitCode = 1
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
