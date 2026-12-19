import {dirname} from 'node:path'
import {localCompiler} from './local-compiler.mjs'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {compilerArgs, sourceDiagnostic, standard, takeCompiler, withSourceLayout} from './standalone.mjs'

const [status, mode, ...args] = process.argv.slice(2)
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
const [file, value] = args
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
function invalid() {
  console.error(sexp ? sexpUsage : combined ? combinedUsage : usage)
  process.exitCode = 2
}

if (workspace === '' || !file ||
    (mode === 'type' && ['--with-definition', '--sexp'].includes(value))) {
  invalid()
  process.exit()
}

const names = args.slice(1)
if (combined) names.unshift('--with-definition')
if (sexp) names.unshift('--sexp')
names.unshift(withBindings ? 'calls-with-bindings' : mode)

function query(layout) {
  const parameters = ['--', layout.root, dirname(standard), layout.stdin ? '<stdin>' : file, ...names]
  const result = status === '0'
    ? spawnSync('wasmtime', compilerArgs(standalone, layout, 'inspect', parameters),
      {stdio: [layout.stdin ? 'inherit' : 'ignore', 'inherit', 'pipe'], maxBuffer: 256 * 1024 * 1024})
    : {status: Number(status), stderr: readFileSync(0)}
  if (result.error) throw result.error
  if (result.status === 0) return
  const message = result.stderr.toString().trimEnd()
  // Return through withSourceLayout so the empty stdin directory is removed.
  if (result.status === 2 && !message) return invalid()
  const diagnostic = result.status === 3 ? message : sourceDiagnostic(message, layout)
  // Wasmtime can reject a preopen before the compiler starts.
  if (diagnostic.startsWith('Error: ')) throw new Error(diagnostic)
  console.error(diagnostic || 'Standalone compiler exited with ' + (result.signal ?? result.status))
  process.exitCode = 1
}

try {
  standalone ??= localCompiler()
  withSourceLayout(file, workspace, query)
} catch (error) {
  // Usage errors take precedence over a missing or inaccessible workspace.
  if (standalone && status === '0' &&
      spawnSync('wasmtime', compilerArgs(standalone, null, 'inspect', names), {stdio: 'ignore'}).status === 2) invalid()
  else {
    console.error(error.message)
    process.exitCode = 1
  }
}
