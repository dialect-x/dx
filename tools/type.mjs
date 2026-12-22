import {dirname, resolve} from 'node:path'
import {localCompiler} from './local-compiler.mjs'
import {spawnSync} from 'node:child_process'
import {compilerArgs, sourceDiagnostic, standard, withSourceLayout} from './standalone.mjs'

// The launcher has already located the source and preserved every inspection argument.
const [form, compiler, workspace, file, ...names] = process.argv.slice(2)
let standalone = compiler ? resolve(compiler) : null

function invalid() {
  console.error('Usage: ' + form)
  process.exitCode = 2
}

function query(layout) {
  const parameters = ['--', layout.root, dirname(standard), layout.stdin ? '<stdin>' : file, ...names]
  const result = spawnSync('wasmtime', compilerArgs(standalone, layout, 'inspect', parameters),
    {stdio: [layout.stdin ? 'inherit' : 'ignore', 'inherit', 'pipe'], maxBuffer: 256 * 1024 * 1024})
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
  if (standalone &&
      spawnSync('wasmtime', compilerArgs(standalone, null, 'inspect', names), {stdio: 'ignore'}).status === 2) invalid()
  else {
    console.error(error.message)
    process.exitCode = 1
  }
}
