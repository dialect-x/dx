import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, writeFileSync} from 'node:fs'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compilerArgs, sourceDiagnostic} from '../tools/standalone.mjs'

const driver = process.argv[3]
/** Names the private compiler copy shared by recovery checks. */
export const selected = driver
/** Resolves the project root for absolute diagnostics. */
export const root = resolve(process.argv[2], 'source project')
/** Saves a source revision and returns its absolute path. */
export function file(relative, source) {
  const path = join(root, relative)
  mkdirSync(dirname(path), {recursive: true})
  writeFileSync(path, source)
  return path
}

const wrapper = fileURLToPath(new URL('../dx', import.meta.url))

/** Runs the launcher in the fixture project. */
export function launch(command, ...args) {
  const flags = ['--compiler', selected]
  const result = spawnSync(wrapper, [command, ...flags, ...args], {cwd: root, encoding: 'utf8'})
  if (result.error) throw result.error
  return result
}

/** Compiles a module and resolves diagnostic paths. */
export function dx(...args) {
  const result = query(args)
  return {...result, stdout: result.stdout.toString(), stderr: sourceDiagnostic(result.stderr.toString(), {root})}
}
function query(args) {
  if (args.length !== 1) {
    assert.equal(args.length, 2)
    assert.equal(args[0], '--file')
  }
  const entry = args.length === 1 ? file('inline.dx', args[0]) : args[1]
  const result = spawnSync('wasmtime', compilerArgs(driver, {root, file: relative(root, entry)}, 'module'))
  if (result.error) throw result.error
  return result
}

/** Saves a successfully compiled module for recovery. */
export function compileFile(...args) {
  const result = query(args)
  assert.equal(result.status, 0, result.stderr.toString())
  file('out.wasm', result.stdout)
  return result.stdout
}

/** Calls the compiled answer function. */
export function run(...args) {
  return new WebAssembly.Instance(new WebAssembly.Module(compileFile(...args))).exports.answer()
}
