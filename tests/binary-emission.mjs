import assert from 'node:assert/strict'
import {createCompilerSession} from '../tools/compiler-session.mjs'

export function checkBinaryEmission(compile) {
  const compiler = createCompilerSession(path => assert.fail(path))
  function check(source, expected, args = []) {
    const result = compiler.compile_fixture(source, '{}')
    assert.match(result, /^wasm:/)
    const bytes = Buffer.from(result.slice(5), 'base64')
    assert.deepEqual(bytes, compile(source, new Map(), 'wasm-tools'))
    assert.deepEqual(bytes, compile(source))
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual(Object.keys(api), Object.keys(expected))
    for (const [key, value] of Object.entries(expected)) assert.equal(api[key](...args), value)
    return api
  }
  check('42', {main: 42})
  check('(fn/private hidden [] i32/T 1)', {})
  const api = check('(fn/private hidden [] i32/T 1) (fn visible [] i32/T 2) (export "alias" visible) (export "other" hidden)',
    {visible: 2, alias: 2, other: 1})
  assert.equal(api.visible, api.alias)
  const constant = '(fn constant [] i32/T -1)'
  const identity = '(fn id [(a i32/T)] i32/T a)'
  const second = '(fn/private pick [(a i32/T) (b i32/T)] i32/T b)'
  const ignored = '(fn ignored [(a i32/T)] i32/T 7)'
  const alias = '(export "second" pick)'
  check([constant, identity, second, ignored, alias].join(' '),
    {constant: -1, id: -41, ignored: 7, second: 99}, [-41, 99])
  check([identity, second, constant, ignored, alias].join(' '),
    {id: -41, constant: -1, ignored: 7, second: 99}, [-41, 99])

  // Cross the unsigned LEB128 boundary for both type and parameter indices.
  const args = Array.from({length: 129}, (_, i) => 1000 + i)
  const params = args.map((_, i) => '(p' + i + ' i32/T)')
  const functions = args.map((_, i) =>
    '(fn f' + i + ' [' + params.slice(0, i + 1).join(' ') + '] i32/T p' + i + ')')
  check(functions.join('\n'), Object.fromEntries(args.map((value, i) => ['f' + i, value])), args)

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
