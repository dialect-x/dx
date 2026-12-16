import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {compilerArgs, sourceDiagnostic} from '../tools/standalone.mjs'

const driver = process.argv[3]
export const selected = driver
// Match the launcher's absolute diagnostic paths even with a relative workdir.
export const root = resolve(process.argv[2], 'source project')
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

export function dx(...args) {
  const result = query(args, 'module')
  return {...result, stdout: result.stdout.toString(), stderr: sourceDiagnostic(result.stderr.toString(), {root})}
}
// The standalone checker reads a file graph under the entry directory.
// Materialize inline sources and temporary overrides there and restore the fixture after each query.
function query(args, kind) {
  const overlay = args[0] === '--module-source' ? args[1] : null
  const input = overlay ? args.slice(3) : args
  const inline = input.length === 1
  const entry = inline ? file('inline.dx', input[0]) : input[1]
  if (!inline) {
    assert.ok(['--file', '--check-file'].includes(input[0]))
    assert.deepEqual(input.slice(2), input.length === 2 ? [] : ['--root', root])
  }
  const path = overlay && join(root, overlay + '.dx')
  const saved = overlay && readFileSync(path)
  try {
    if (overlay) writeFileSync(path, args[2])
    const result = spawnSync('wasmtime', compilerArgs(driver, {root, file: relative(root, entry)}, kind))
    if (result.error) throw result.error
    return result
  } finally {
    if (overlay) writeFileSync(path, saved)
  }
}

export function compileFile(...args) {
  const result = query(args, 'module')
  assert.equal(result.status, 0, result.stderr.toString())
  file('out.wasm', result.stdout)
  return result.stdout
}

export function run(...args) {
  return new WebAssembly.Instance(new WebAssembly.Module(compileFile(...args))).exports.answer()
}
export function rejected(args, expected) {
  const result = query(args, 'check')
  assert.equal(result.status, 1, result.stderr.toString())
  assert.equal(result.stdout.length, 0)
  const path = args[0] === '--module-source' ? args[1] : null
  if (path && expected.startsWith(path + ':')) expected = path + '.dx' + expected.slice(path.length)
  if (expected.startsWith(root + '/')) expected = expected.slice(root.length + 1)
  assert.equal(result.stderr.toString().trimEnd(), expected.replace(/^<input>:/, 'inline.dx:'))
}

export function project() {
  const main = '(import one/math :as a) (import two/math :as b) (fn answer [] i32/T (+ (a/n) (b/n)))'
  const entry = file('main.dx', main)
  file('one/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 20))')
  file('two/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 22))')
  file('common/base.dx', '(import std/order) (fn identity [(n i32/T)] i32/T (order/min n n))')
  file('std/order.dx', 'this would fail if the embedded module were shadowed')
  file('unreachable.dx', '(')
  return {main, entry}
}
