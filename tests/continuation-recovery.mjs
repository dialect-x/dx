import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'

export const boundContinuationWat = `(module
    (type $unbound (func (param i32) (result i32)))
    (type $bound (func (result i32)))
    (type $source (cont $unbound)) (type $target (cont $bound))
    (func $identity (type $unbound) local.get 0)
    (elem declare func $identity)
    (func (export "run") (type $bound)
      i32.const 42 ref.func $identity cont.new $source cont.bind $source $target resume $target))`

// Use Wasmtime for stack switching. The Node engine hosting the reader
// need not implement the instructions in the input or recovered module.
export function checkContinuations(path, reverse, compile) {
  const assemble = input => execFileSync('wasm-tools', ['parse', '-', '-o', path], {input})
  const validate = () => execFileSync('wasm-tools', ['validate', '--features', 'stack-switching', path])
  const run = name => execFileSync('wasmtime', ['run', '-W', 'stack-switching=y', '--invoke', name, path],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim()
  // Exercise the same binary used for instruction and type-index decoding.
  assemble(boundContinuationWat)
  validate()
  assert.equal(run('run'), '42')
  const bound = reverse('run')
  assert.equal(bound.status, 0, bound.stderr)
  assemble(compile(bound.stdout))
  validate()
  assert.equal(run('run'), '42')

  const types = `
    (type $binary (func (param i32 i32) (result i32)))
    (type $unary (func (param i32) (result i32)))
    (type $empty (func (result i32)))
    (type $two (cont $binary)) (type $one (cont $unary)) (type $zero (cont $empty))
    (func $digits (type $binary) local.get 0 i32.const 10 i32.mul local.get 1 i32.add)
    (elem declare func $digits)`
  const wat = `(module ${types}
    (type $mixed (func (param i64 i32) (result i32)))
    (type $mix (cont $mixed))
    (func $add (type $mixed) local.get 0 i32.wrap_i64 local.get 1 i32.add)
    (elem declare func $add)
    (func (export "mixed") (type $empty)
      i32.const 2 i64.const 40 ref.func $add cont.new $mix cont.bind $mix $one resume $one)
    (global $counter (mut i32) (i32.const 0))
    (func $next (type $empty)
      global.get $counter i32.const 1 i32.add global.set $counter global.get $counter)
    (func (export "direct") (type $empty)
      call $next call $next ref.func $digits cont.new $two resume $two)
    (func (export "partial") (type $empty)
      i32.const 2 i32.const 4 ref.func $digits cont.new $two
      cont.bind $two $one resume $one)
    (func (export "all") (type $empty)
      i32.const 4 i32.const 2 ref.func $digits cont.new $two
      cont.bind $two $two cont.bind $two $zero resume $zero))`
  const cases = {direct: '12', partial: '42', all: '42', mixed: '42'}
  assemble(wat)
  validate()
  for (const [name, value] of Object.entries(cases)) assert.equal(run(name), value)
  for (const names of [['direct'], []]) {
    assemble(wat)
    const result = reverse(...names)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(cont\/new /)
    assert.match(result.stdout, /\(cont\/resume /)
    assert.equal(result.stdout.includes('(cont/bind '), names.length === 0)
    assemble(compile(result.stdout))
    validate()
    for (const name of names.length ? names : Object.keys(cases)) assert.equal(run(name), cases[name])
  }
  // A typed null is a valid input to cont.new and traps when executed.
  assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
    (func (export "null") (result i32) ref.null $fn cont.new $k drop i32.const 0))`)
  function checkNullTrap() {
    validate()
    const result = spawnSync('wasmtime', ['run', '-W', 'stack-switching=y', '--invoke', 'null', path], {encoding: 'utf8'})
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /wasm trap: null reference/)
  }
  checkNullTrap()
  const nullable = reverse('null')
  assert.equal(nullable.status, 0, nullable.stderr)
  assemble(compile(nullable.stdout))
  checkNullTrap()

  // A valid switch handler cannot be dropped when recovering a resume.
  assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
    (tag $t (result i32))
    (func $s (type $fn) i32.const 42) (elem declare func $s)
    (func (export "run") (result i32) ref.func $s cont.new $k resume $k (on $t switch)))`)
  validate()
  assert.deepEqual(reverse('run'), {status: 1, stdout: '', stderr: 'unsupported control flow at instruction 2\n'})

  for (const [body, error] of [
    ['ref.func $digits cont.new 99', 'unsupported control flow at instruction 1'],
    ['ref.func $digits cont.new $one', 'unsupported operand type at instruction 1'],
    ['ref.func $digits cont.new $two resume $one', 'unsupported operand type at instruction 2'],
    ['ref.func $digits cont.new $two resume $two', 'missing operand at instruction 2'],
    ['ref.func $digits cont.new $two cont.bind $two $bad', 'unsupported operand type at instruction 2'],
    ['i64.const 1 i32.const 2 ref.func $digits cont.new $two resume $two', 'unsupported operand type at instruction 4'],
  ]) {
    assemble(`(module ${types}
      (type $mismatch (func (param i64) (result i32))) (type $bad (cont $mismatch))
      (func (export "bad") (type $empty) ${body}))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'}, body)
  }
}
