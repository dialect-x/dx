import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createCompilerSession} from '../tools/compiler-session.mjs'
import {compileStandalone} from '../tools/standalone.mjs'

export function checkBinaryEmission(compile, commandPath, work, buildCommand) {
  const selected = commandPath || buildCommand
  const compiler = selected ? null : createCompilerSession(path => assert.fail(path))
  function check(source, expected, args = []) {
    const bytes = compile(source)
    if (compiler) {
      const result = compiler.compile_fixture(source, '{}')
      assert.match(result, /^wasm:/)
      assert.deepEqual(bytes, Buffer.from(result.slice(5), 'base64'))
      assert.deepEqual(bytes, compile(source, new Map(), 'wasm-tools'))
    }
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual(Object.keys(api), Object.keys(expected))
    for (const [key, value] of Object.entries(expected)) assert.equal(api[key](...args), value)
    return api
  }
  function build(source) {
    if (buildCommand) return buildCommand(source)
    if (commandPath) {
      const entry = join(mkdtempSync(join(work, 'command-')), 'main.dx')
      writeFileSync(entry, source, {flag: 'wx'})
      return compileStandalone(commandPath, entry, 'build')
    }
    const result = compiler.compile_command_fixture('main.dx', source)
    assert.match(result, /^wasm:/)
    const bytes = Buffer.from(result.slice(5), 'base64')
    const input = compiler.compile_command('main.dx', source)
    assert.deepEqual(bytes, execFileSync('wasm-tools', ['strip', '-d', '^name$', '-'], {input}))
    return bytes
  }
  function command(source, traps = false) {
    const bytes = build(source)
    const module = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.customSections(module, 'name'), [])
    const api = new WebAssembly.Instance(module).exports
    assert.deepEqual(Object.keys(api), ['_start'])
    if (traps) assert.throws(() => api._start(), WebAssembly.RuntimeError)
    else assert.equal(api._start(), undefined)
    return bytes
  }
  const empty = command('(fn main [] unit/T ())')
  assert.deepEqual(command([
    '(fn/private dead [] bool/T true)',
    '(fn/private pure [] i32/T 42)',
    '(fn main [] unit/T (let _ (pure) ()))',
  ].join('\n')), empty)
  // Discarding the callee must preserve evaluation of its arguments.
  command([
    '(fn/private double [(x i32/T)] i32/T (+ x x))',
    '(fn main [] unit/T (let _ (double (i32// 1 0)) ()))',
  ].join('\n'), true)
  command([
    '(fn/private dead [] bool/T true)',
    '(fn/private divide [] i32/T (i32// 1 0))',
    '(fn main [] unit/T (let _ (divide) ()))',
  ].join('\n'), true)
  command([
    '(fn/private dead [] unit/T ())',
    '(fn main [] unit/T (run-it 4))',
    '(fn/private skip [] i32/T 9)',
    '(fn/private run-it [(n i32/T)] unit/T (let/* [(x 5) (y (+ n 1))] (let _ (i32// 1 (- y 5)) ())))',
  ].join('\n'), true)
  command('(fn main [] unit/T (let _ (if true 1 (i32// 1 0)) ()))')
  for (const n of [0, 1]) {
    command([
      '(fn/private maybe [(x i32/T)] unit/T (let _ (if (= x 0) (i32// 1 x) 7) ()))',
      '(fn main [] unit/T (maybe ' + n + '))',
    ].join('\n'), n === 0)
  }
  const steps = Array.from({length: 129}, (_, i) =>
    '(fn/private step' + i + ' [] unit/T ' + (i ? '(step' + (i - 1) + ')' : '(let _ (i32// 1 0) ())') + ')')
  command(['(fn/private removed [] bool/T false)', ...steps, '(fn main [] unit/T (step128))'].join('\n'), true)
  const invalidCommand = '(fn/private dead [] i32/T true) (fn main [] unit/T ())'
  if (selected) assert.throws(() => build(invalidCommand), /function result expects i32\/T, got bool\/T/)
  else assert.throws(() => compiler.compile_command('main.dx', invalidCommand), error => {
    assert.throws(() => compiler.compile_command_fixture('main.dx', invalidCommand), {message: error.message})
    return true
  })
  for (const source of [
    '(fn main [] unit/T (let _ "abc" ()))',
    '(fn main [] unit/T ()) (export "other" main)',
    '(module/name "named") (fn main [] unit/T ())',
  ]) {
    if (selected) new WebAssembly.Instance(new WebAssembly.Module(build(source))).exports._start()
    else assert.equal(compiler.compile_command_fixture('main.dx', source), compiler.compile_command('main.dx', source))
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

  check('(fn nested [(x i32/T) (y i32/T)] i32/T (i32/- (i32/* x 2) (i32/+ y 3)))',
    {nested: -12}, [2147483647, 7])
  check('(fn wrap [(x i32/T)] i32/T (+ x 1))', {wrap: -2147483648}, [2147483647])
  const operators = {
    add: ['+', -14], sub: ['-', -20], mul: ['*', -51],
    div: ['/', -5], divU: ['div-unsigned', 1431655759], rem: ['%', -2], remU: ['rem-unsigned', 2],
    bitAnd: ['&', 3], bitOr: ['|', -17], xor: ['^', -20],
    shl: ['<<', -136], shr: ['>>', -3], shrU: ['>>>', 536870909],
    rotl: ['rotate-left', -129], rotr: ['rotate-right', -3],
  }
  const math = check(Object.entries(operators).map(([name, [op]]) =>
    '(fn ' + name + ' [(x i32/T) (y i32/T)] i32/T (i32/' + op + ' x y))').join('\n'),
    Object.fromEntries(Object.entries(operators).map(([name, [, value]]) => [name, value])), [-17, 3])
  for (const fn of [math.div, math.divU, math.rem, math.remU]) {
    assert.throws(() => fn(1, 0), WebAssembly.RuntimeError)
  }
  assert.throws(() => math.div(-2147483648, -1), WebAssembly.RuntimeError)
  assert.equal(math.rem(-2147483648, -1), 0)

  const depth = 12_000
  check('(fn deep [(x i32/T)] i32/T ' + '(i32/+ '.repeat(depth) + 'x' + ' 1)'.repeat(depth) + ')',
    {deep: depth + 2}, [2])

  // Cross the unsigned LEB128 boundary for both type and parameter indices.
  const args = Array.from({length: 129}, (_, i) => 1000 + i)
  const params = args.map((_, i) => '(p' + i + ' i32/T)')
  const functions = args.map((_, i) =>
    '(fn f' + i + ' [' + params.slice(0, i + 1).join(' ') + '] i32/T p' + i + ')')
  check(functions.join('\n'), Object.fromEntries(args.map((value, i) => ['f' + i, value])), args)

  const label = 'δ'.repeat(75)
  check('(module/exports explicit) (fn x [] i32/T 9) (export "' + label + '" x)', {[label]: 9})
  // The same private target has index 128 in a tail call and an operand.
  // The private helpers form a chain of backward calls.
  const chain = Array.from({length: 126}, (_, i) =>
    '(fn/private step' + i + ' [] i32/T ' + (i ? '(step' + (i - 1) + ')' : '11') + ')')
  check([
    '(fn tail [(x i32/T)] i32/T (difference (step125) (i32/+ x (seed))))',
    '(fn ordinary [(x i32/T)] i32/T (i32/- 50 (difference (seed) x)))',
    ...chain,
    '(fn/private difference [(a i32/T) (b i32/T)] i32/T (i32/- a b))',
    '(fn/private seed [] i32/T 3)',
    '(fn backward [] i32/T (tail 2))',
  ].join('\n'), {tail: 4, ordinary: 51, backward: 6}, [4])

  // Each row gives the expected results for (-1, 1) and (7, 7).
  const comparisons = [
    ['=', 0, 1], ['!=', 1, 0], ['<', 1, 0], ['>', 0, 0], ['<=', 1, 1], ['>=', 0, 1],
    ['i32/less-unsigned', 0, 0], ['i32/greater-unsigned', 1, 0],
    ['i32/less-equal-unsigned', 0, 1], ['i32/greater-equal-unsigned', 1, 1],
  ]
  const compare = check(comparisons.map(([op], i) =>
    '(fn cmp' + i + ' [(x i32/T) (y i32/T)] i32/T (if (' + op + ' x y) 1 0))').join('\n'),
    Object.fromEntries(comparisons.map(([, value], i) => ['cmp' + i, value])), [-1, 1])
  for (const [i, [op, , equal]] of comparisons.entries()) {
    assert.equal(compare['cmp' + i](7, 7), equal, op)
  }

  const branches = check([
    '(fn down [(x i32/T)] i32/T (if (= x 0) 42 (up (- x 1))))',
    '(fn up [(x i32/T)] i32/T (if (> x 0) (down (- x 1)) 43))',
    '(fn/private inc [(x i32/T)] i32/T (+ x 1))',
    '(fn nested [(x i32/T)] i32/T (- 100 (if (> (inc x) 0) (inc 4) (inc 7))))',
    '(fn invert [(x i32/T)] i32/T (if (! (= x 0)) 1 2))',
    '(fn choose [(x i32/T)] i32/T (if (if (= x 0) false true) 9 (i32// 1 0)))',
  ].join('\n'), {down: 42, up: 43, nested: 95, invert: 1, choose: 9}, [100_000])
  assert.equal(branches.down(100_001), 43)
  assert.equal(branches.nested(-1), 92)
  assert.equal(branches.invert(0), 2)
  assert.throws(() => branches.choose(0), WebAssembly.RuntimeError)

  const locals = check([
    '(fn/private inc [(x i32/T)] i32/T (+ x 1))',
    '(fn dependent [(n i32/T)] i32/T (let/* [(x (inc n)) (y (- x 3)) (positive (> y 0))] (if positive (* x y) 0)))',
    '(fn shadow [(n i32/T)] i32/T (let x n (- (let x (+ x 2) (* x x)) x)))',
    '(fn unused [(n i32/T)] i32/T (let unused (i32// 12 n) 7))',
    '(fn discard [(n i32/T)] i32/T (let _ (i32// 12 n) 8))',
    '(fn countdown [(n i32/T)] i32/T (let next (- n 1) (if (= n 0) 1 (countdown next))))',
    '(fn operand [(n i32/T)] i32/T (- 30 (let x (inc n) (inc x))))',
  ].join('\n'), {dependent: 10, shadow: 32, unused: 7, discard: 8, countdown: 1, operand: 24}, [4])
  assert.equal(locals.dependent(1), 0)
  assert.equal(locals.countdown(100_000), 1)
  assert.throws(() => locals.unused(0), WebAssembly.RuntimeError)
  assert.throws(() => locals.discard(0), WebAssembly.RuntimeError)

  // Both the local run length and the final store/load indices require two bytes.
  const bindings = Array.from({length: 129}, (_, i) =>
    '(v' + i + ' (+ ' + (i ? 'v' + (i - 1) : 'n') + ' 1))')
  check('(fn many [(n i32/T)] i32/T (let/* [' + bindings.join(' ') + '] v128))', {many: 131}, [2])

  check('(fn main [] unit/T ())', {main: 0})
  const results = check([
    '(fn integer [(n i32/T)] i32/T (i32// 24 n))',
    '(fn positive [(n i32/T)] bool/T (> n 0))',
    '(fn discard [(n i32/T)] unit/T (let _ (integer n) ()))',
    '(fn again [(n i32/T)] unit/T (discard n))',
    '(fn main [] unit/T (if (positive 1) (again 4) (discard 0)))',
    '(export "alias" discard)',
  ].join('\n'), {integer: 6, positive: 1, discard: 0, again: 0, main: 0, alias: 0}, [4])
  assert.equal(results.positive(-1), 0)
  assert.equal(results.alias, results.discard)
  assert.throws(() => results.again(0), WebAssembly.RuntimeError)

  // The result is the final marker position.
  // At 128 parameters it starts another marker type and shifts the following native and inline indices.
  check([
    '(fn before [' + params.slice(0, 127).join(' ') + '] unit/T ())',
    '(fn after [' + params.slice(0, 128).join(' ') + '] unit/T ())',
    '(fn flag [] bool/T true)',
    '(fn number [] i32/T 7)',
  ].join('\n'), {before: 0, after: 0, flag: 1, number: 7}, args)

  // Each distinct unit signature adds two types, so the last named function type has index 128 even though there are only 65 functions.
  const units = args.slice(0, 65).map((_, i) =>
    '(fn u' + i + ' [' + params.slice(0, i).join(' ') + '] unit/T ())')
  check(units.join('\n'), Object.fromEntries(units.map((_, i) => ['u' + i, 0])), args)

  for (const source of [
    '(fn x [(b bool/T)] unit/T ())',
    '(fn x [(v unit/T)] i32/T 1)',
    '(fn main [] unit/T (let _ "text" ()))',
    '(fn main [] unit/T (if/likely true () ()))',
  ]) {
    if (selected) assert.ok(WebAssembly.validate(compile(source)))
    else assert.equal(compiler.compile_fixture(source, '{}'), compiler.compile(source, '{}'))
  }

  const conditional = '(if/likely true (x) 0)'
  for (const [expr, expected] of [
    ['(let label "abc" 42)', 42], [conditional, 42], ['(i32/- ' + conditional + ' 1)', 41],
    ['(i32/+ 1 (i32/* 2 ' + conditional + '))', 85], ['(id ' + conditional + ')', 42],
  ]) {
    const mixed = '(fn x [] i32/T 42) (fn y [] i32/T ' + expr + ') (fn id [(v i32/T)] i32/T v)'
    const bytes = compile(mixed)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.y(), expected)
    if (compiler) {
      assert.equal(compiler.compile_fixture(mixed, '{}'), compiler.compile(mixed, '{}'))
      assert.deepEqual(bytes, compile(mixed, new Map(), 'wasm-tools'))
    }
  }
  const invalid = '(fn x [] i32/T 42) (fn y [] i32/T true)'
  if (selected) assert.throws(() => compile(invalid), /function result expects i32\/T, got bool\/T/)
  else assert.throws(() => compiler.compile(invalid, '{}'), error => {
    assert.throws(() => compiler.compile_fixture(invalid, '{}'), {message: error.message})
    return true
  })
  const limits = [-2147483648, -8193, -8192, -65, -64, -1, 0, 63, 64, 8191, 8192, 2147483647]
  const entries = Array.from({length: 130}, (_, i) => ['f' + i, limits[i] ?? i])
  check(entries.map(([name, value]) => '(fn ' + name + ' [] i32/T ' + value + ')').join('\n'),
    Object.fromEntries(entries))
}
