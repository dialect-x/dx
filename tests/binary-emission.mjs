import assert from 'node:assert/strict'
import {createCompilerSession} from '../tools/compiler-session.mjs'

export function checkBinaryEmission(compile) {
  const compiler = createCompilerSession(path => assert.fail(path))
  function check(source, expected) {
    const result = compiler.compile_fixture(source, '{}')
    assert.match(result, /^wasm:/)
    const bytes = Buffer.from(result.slice(5), 'base64')
    assert.deepEqual(bytes, compile(source, new Map(), 'wasm-tools'))
    assert.deepEqual(bytes, compile(source))
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual(Object.keys(api), Object.keys(expected))
    for (const [key, value] of Object.entries(expected)) assert.equal(api[key](), value)
    return api
  }
  check('42', {main: 42})
  check('(fn/private hidden [] i32/T 1)', {})
  const api = check('(fn/private hidden [] i32/T 1) (fn visible [] i32/T 2) (export "alias" visible) (export "other" hidden)',
    {visible: 2, alias: 2, other: 1})
  assert.equal(api.visible, api.alias)
  const label = 'δ'.repeat(75)
  check('(module/exports explicit) (fn x [] i32/T 9) (export "' + label + '" x)', {[label]: 9})
  const mixed = '(fn x [] i32/T 42) (fn y [] i32/T (x))'
  assert.equal(compiler.compile_fixture(mixed, '{}'), compiler.compile(mixed, '{}'))
  assert.deepEqual(compile(mixed), compile(mixed, new Map(), 'wasm-tools'))
  const invalid = '(fn x [] i32/T 42) (fn y [] i32/T true)'
  assert.throws(() => compiler.compile(invalid, '{}'), error => {
    assert.throws(() => compiler.compile_fixture(invalid, '{}'), {message: error.message})
    return true
  })
  const limits = [-2147483648, -8193, -8192, -65, -64, -1, 0, 63, 64, 8191, 8192, 2147483647]
  const entries = Array.from({length: 130}, (_, i) => ['f' + i, limits[i] ?? i])
  check(entries.map(([name, value]) => '(fn ' + name + ' [] i32/T ' + value + ')').join('\n'),
    Object.fromEntries(entries))
}
