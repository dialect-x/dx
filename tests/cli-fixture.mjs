import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'

const driver = process.argv[3]
// Match the launcher's absolute diagnostic paths even with a relative workdir.
export const root = resolve(process.argv[2], 'source project')
export function file(relative, source) {
  const path = join(root, relative)
  mkdirSync(dirname(path), {recursive: true})
  writeFileSync(path, source)
  return path
}

export const dx = (...args) => spawnSync('moonrun', [driver, '--', ...args], {encoding: 'utf8'})
export function run(...args) {
  const result = dx(...args)
  assert.equal(result.status, 0, result.stderr)
  const wat = file('out.wat', result.stdout)
  const wasm = join(root, 'out.wasm')
  execFileSync('wasm-tools', ['parse', wat, '-o', wasm])
  return new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm))).exports.answer()
}
export function rejected(args, expected) {
  const result = dx(...args)
  assert.notEqual(result.status, 0)
  assert.equal(result.stdout, '')
  assert.ok(result.stderr.includes(expected), result.stderr)
}

export function project() {
  const main = '(import one/math :as a) (import two/math :as b) (fn answer [] i32/T (+ (a/n) (b/n)))'
  const entry = file('src/main.dx', main)
  file('one/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 20))')
  file('two/math.dx', '(import common/base :as c) (fn n [] i32/T (c/identity 22))')
  file('common/base.dx', '(import std/order) (fn identity [(n i32/T)] i32/T (order/min n n))')
  file('std/order.dx', 'this would fail if the embedded module were shadowed')
  file('unreachable.dx', '(')
  return {main, entry}
}
