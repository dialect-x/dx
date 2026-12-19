import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {root, dx, selected as compiler} from './cli-fixture.mjs'
import {moduleCompiler} from './fixture.mjs'
import {recoveryFixtures} from './recovery-fixtures.mjs'

mkdirSync(root, {recursive: true})
const compile = moduleCompiler(root, compiler)
const binaryPath = join(root, 'out.wasm')
const {reverse, recoveredModules} = recoveryFixtures(root, compiler, compile)

// Erasing the table element type must not erase the dispatch instruction's type.
{
  const wat = `(module
    (rec (type $box (struct (field (ref $named))))
      (type $named (func (param i32) (result i32))))
    (type $ordinary (func (param i32) (result i32)))
    (func $first (type $named) local.get 0 i32.const 1 i32.add)
    (func $second (type $ordinary) local.get 0 i32.const 2 i32.add)
    (table 2 funcref)
    (elem (i32.const 0) func $first $second)
    (func (export "named") (param i32) (result i32)
      i32.const 40 local.get 0 call_indirect (type $named))
    (func (export "ordinary") (param i32) (result i32)
      i32.const 40 local.get 0 return_call_indirect (type $ordinary)))`
  for (const names of [[], ['named'], ['ordinary']]) {
    for (const mod of recoveredModules(wat, names)) {
      const api = new WebAssembly.Instance(mod).exports
      for (const [slot, name] of ['named', 'ordinary'].entries()) {
        if (names.length && name !== names[0]) continue
        assert.equal(api[name](slot), 41 + slot)
        assert.throws(() => api[name](1 - slot), WebAssembly.RuntimeError)
        assert.throws(() => api[name](2), WebAssembly.RuntimeError)
      }
    }
  }
}

// Identical parameters and results must not collapse open and final roots.
{
  const bytes = compile(`(fn/type Step (FnRef i32/T i32/T) :wasm/open)
    (fn step [(x i32/T)] i32/T :wasm/type Step (+ x 1))
    (fn callback [] Step (ref/func step))
    (fn plain [(x i32/T)] i32/T x)`)
  const printed = execFileSync('wasm-tools', ['print'], {input: bytes, encoding: 'utf8'})
  assert.match(printed, /\(sub \(func \(param i32\) \(result i32\)\)\)/)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const client = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $step (sub (func (param i32) (result i32))))
    (import "dx" "step" (func $step (type $step)))
    (import "dx" "callback" (func $callback (result (ref $step))))
    (import "dx" "plain" (func $plain (param i32) (result i32)))
    (func (export "run") (result i32)
      i32.const 40 call $plain call $step call $callback call_ref $step))`}))
  assert.equal(new WebAssembly.Instance(client, {dx: api}).exports.run(), 42)
  assert.throws(() => new WebAssembly.Instance(client, {dx: {...api, step: api.plain}}), WebAssembly.LinkError)
}

// Import the child as its parent and dispatch through a widened dX reference.
{
  const declarations = `(fn/type Child (FnRef (Nullable any/T) (Nullable eq/T)) :wasm/parent Parent)
    (fn/type Parent (FnRef (Nullable eq/T) (Nullable any/T)) :wasm/open)
    (fn child [(x (Nullable any/T))] (Nullable eq/T) :wasm/type Child (ref/null eq/T))
    (fn up [] Parent (as Parent (ref/func child)))
    (fn call [(x (Nullable eq/T))] (Nullable any/T) (apply (up) x))`
  const bytes = compile(declarations)
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const client = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $parent (sub (func (param eqref) (result anyref))))
    (import "dx" "child" (func $child (type $parent)))
    (import "dx" "up" (func $up (result (ref $parent))))
    (import "dx" "call" (func $call (param eqref) (result anyref)))
    (func (export "run") (result i32)
      i32.const 1 ref.i31 call $child ref.is_null
      i32.const 2 ref.i31 call $up call_ref $parent ref.is_null i32.add
      i32.const 3 ref.i31 call $call ref.is_null i32.add))`}))
  assert.equal(new WebAssembly.Instance(client, {dx: api}).exports.run(), 3)
  const grouped = compile(declarations + ' (wasm/rec [Parent Child])')
  execFileSync('wasm-tools', ['validate'], {input: grouped})
  const printed = execFileSync('wasm-tools', ['print'], {input: grouped, encoding: 'utf8'})
  assert.match(printed, /\(sub final 0 \(func \(param anyref\) \(result eqref\)\)\)/)
  const reversed = dx(declarations + ' (wasm/rec [Child Parent])')
  assert.equal(reversed.status, 1)
  assert.match(reversed.stderr, /parent before its child/)
  const cycle = dx(`(fn/type Root (FnRef i32/T) :wasm/open :wasm/parent Child)
(fn/type Child (FnRef i32/T) :wasm/open :wasm/parent Root)`)
  assert.equal(cycle.status, 1)
  assert.match(cycle.stderr, /:2:54: cycle in WasmGC parents/)
}

// A generator can supply the same anonymous dispatch type on erased and typed tables.
for (const table of ['funcref', '(Nullable (FnRef i32/T i32/T))', '(Nullable Read)']) {
  const bytes = compile(`(fn/type Read (FnRef i32/T i32/T))
    (fn/private read [(n i32/T)] i32/T ${table.includes('Read') ? ':wasm/type Read' : ''} (+ n 1))
    (table slots ${table} 2)
    (elements slots 0 [read])
    (fn run [(i i32/T)] i32/T (table/call slots i [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41))
    (fn wrong [] i32/T (table/call slots 0 [bool/T] i32/T :wasm/type (FnRef bool/T i32/T) true))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.equal(api.run(0), 42)
  assert.throws(() => api.run(1), WebAssembly.RuntimeError)
  assert.throws(() => api.run(2), WebAssembly.RuntimeError)
  assert.throws(() => api.wrong(), WebAssembly.RuntimeError)
}

// Runtime dispatch distinguishes equal-looking records owned by different packages.
{
  const record = '(struct Value [(n i32/T)])'
  const bytes = compile(`(import alpha)
    (import beta)
    (fn/private read [(x alpha/Value)] i32/T (get x n))
    (table slots (Nullable (FnRef alpha/Value i32/T)) 1)
    (elements slots 0 [read])
    (fn same [] i32/T
      (table/call slots 0 [alpha/Value] i32/T :wasm/type (FnRef alpha/Value i32/T) (new alpha/Value 42)))
    (fn different [] i32/T
      (table/call slots 0 [beta/Value] i32/T :wasm/type (FnRef beta/Value i32/T) (new beta/Value 42)))`,
    new Map([['alpha', record], ['beta', record]]))
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.equal(api.same(), 42)
  assert.throws(() => api.different(), WebAssembly.RuntimeError)
}

// A single unit is still an i32, even when a sibling definition drops its unit result.
{
  const bytes = compile(`(fn/type Notify (FnRef []))
    (fn/type Single (FnRef unit/T))
    (wasm/rec [Notify Single])
    (fn notify [] unit/T :wasm/type Notify ())
    (fn single [] unit/T :wasm/type Single ())
    (table slots funcref 2)
    (elements slots 0 [(ref/values notify) single])
    (fn no-result [(i i32/T)] unit/T (table/call slots i [] unit/T :wasm/type Notify))
    (fn one-result [(i i32/T)] unit/T (table/call slots i [] unit/T :wasm/type Single))
    (fn boxed [] unit/T (notify))`)
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.equal(api.notify(), undefined)
  assert.equal(api.single(), 0)
  assert.equal(api.boxed(), 0)
  assert.equal(api['no-result'](0), 0)
  assert.equal(api['one-result'](1), 0)
  assert.throws(() => api['no-result'](1), WebAssembly.RuntimeError)
  assert.throws(() => api['one-result'](0), WebAssembly.RuntimeError)
  const invalid = dx(`(fn/type Single (FnRef unit/T))
    (fn/private single [] unit/T :wasm/type Single ())
    (export/values "single" single)`)
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /use export for a single native result/)
}

{
  const bytes = compile(`(import std/pair)
    (fn/type Split (FnRef i32/T [i32/T i64/T]))
    (struct Box [(split Split)])
    (wasm/rec [Split Box])
    (fn split [(n i32/T)] (pair/T i32/T i64/T) :wasm/type Split
      (pair/make n (i64/from-i32 (+ n 1))))
    (fn read [(n i32/T)] i32/T
      (let/* [
        ([x _] (split n))
        (box (new Box (ref/values split)))
        ([_ y] (apply (get box split) n))]
        (+ x (i64/low-bits y))))`)
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.deepEqual(api.split(20), [20, 21n])
  assert.equal(api.read(20), 41)
}

// Invoke grouped exports both directly and through a record returned by the provider.
for (const multiple of [false, true]) {
  const results = multiple ? '(result i32 i64)' : ''
  const types = `(rec (type $cb (func (param i32) ${results}))
    (type $box (struct (field (ref $cb)))))`
  const wat = `(module ${types}
    (global $count (mut i32) i32.const 0)
    (func $step (export "step") (type $cb)
      global.get $count local.get 0 i32.add global.set $count
      ${multiple ? 'global.get $count i64.const 9007199254740993' : ''})
    (elem declare func $step)
    (func (export "make") (result (ref $box)) ref.func $step struct.new $box)
    (func (export "count") (result i32) global.get $count)
    (func (export "other") (result i32) i32.const 1))`
  const client = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "step" (func $step (type $cb)))
    (import "api" "make" (func $make (result (ref $box))))
    (func (export "direct") ${results} i32.const 17 call $step)
    (func (export "indirect") ${results} i32.const 25 call $make struct.get $box 0 call_ref $cb))`}))
  const consumer = `(module ${types}
    (import "api" "step" (func $step (type $cb)))
    (export "again" (func $step))
    (table 1 (ref $cb) ref.func $step)
    (table $erased 1 funcref)
    (elem (table $erased) (i32.const 0) func $step)
    (func (export "erased") ${results} i32.const 19 i32.const 0 call_indirect $erased (type $cb))
    (func (export "tail") ${results} i32.const 2 i32.const 0 return_call_indirect (type $cb))
    (elem declare func $step)
    (func (export "run") ${results}
      i32.const 21 ref.func $step struct.new $box struct.get $box 0 call_ref $cb))`
  const provider = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: wat}))
  for (const mod of recoveredModules(consumer)) {
    const api = new WebAssembly.Instance(provider).exports
    const {again, run, tail, erased} = new WebAssembly.Instance(mod, {api}).exports
    assert.equal(again, api.step)
    assert.deepEqual(run(), multiple ? [21, 9007199254740993n] : undefined)
    assert.equal(api.count(), 21)
    assert.deepEqual(tail(), multiple ? [23, 9007199254740993n] : undefined)
    assert.equal(api.count(), 23)
    assert.deepEqual(erased(), multiple ? [42, 9007199254740993n] : undefined)
    assert.equal(api.count(), 42)
  }
  for (const names of [[], ['step', 'make', 'count']]) {
    for (const mod of recoveredModules(wat, names)) {
      const api = new WebAssembly.Instance(mod).exports
      const {direct, indirect} = new WebAssembly.Instance(client, {api}).exports
      assert.deepEqual(direct(), multiple ? [17, 9007199254740993n] : undefined)
      assert.equal(api.count(), 17)
      assert.deepEqual(indirect(), multiple ? [42, 9007199254740993n] : undefined)
      assert.equal(api.count(), 42)
    }
  }
}

// The host's grouped callback and ordinary import differ only in their type identity.
{
  const types = `(rec (type $box (struct (field (ref $cb)))) (type $cb (func (result externref))))
    (type $plain (func (result externref)))`
  const provider = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "env" "next" (func $next (param i32) (result externref)))
    (func (export "read") (type $cb) i32.const 1 call $next)
    (func (export "plain") (type $plain) i32.const 2 call $next))`}))
  const wat = `(module ${types}
    (import "lib" "read" (func $read (type $cb)))
    (import "lib" "plain" (func $plain (type $plain)))
    (export "again" (func $read))
    (global (export "saved") (ref $cb) ref.func $read)
    (table (export "slot") 1 (ref $cb) ref.func $read)
    (func (export "dispatch") (result externref) i32.const 0 call_indirect (type $cb))
    (func (export "wrong") (result externref) i32.const 0 call_indirect (type $plain))
    (elem declare func $read)
    (func (export "run") (result externref)
      call $plain drop ref.func $read struct.new $box struct.get $box 0 call_ref $cb))`
  for (const names of [[], ['run'], ['again']]) {
    for (const mod of recoveredModules(wat, names)) {
      const calls = []
      const value = {}
      const lib = new WebAssembly.Instance(provider, {env: {next(i) {
        calls.push(i)
        return i === 1 ? value : null
      }}}).exports
      assert.throws(() => new WebAssembly.Instance(mod, {lib: {...lib, read: lib.plain}}), WebAssembly.LinkError)
      const api = new WebAssembly.Instance(mod, {lib}).exports
      if (names[0] !== 'again') {
        assert.throws(() => new WebAssembly.Instance(mod, {lib: {...lib, plain: lib.read}}), WebAssembly.LinkError)
        assert.equal(api.run(), value)
        assert.deepEqual(calls, [2, 1])
      }
      if (names[0] !== 'run') assert.equal(api.again, lib.read)
      if (!names.length) {
        assert.equal(api.saved.value, lib.read)
        assert.equal(api.slot.get(0), lib.read)
        assert.equal(api.dispatch(), value)
        assert.throws(api.wrong, WebAssembly.RuntimeError)
        assert.deepEqual(calls, [2, 1, 1])
      }
    }
  }
}

// Both callbacks return externref but only one belongs to the record's group.
const record = '(type $node (struct (field (ref $cb))))'
const callback = '(type $cb (func (result externref)))'
for (const [first, second] of [[record, callback], [callback, record]]) {
  const types = `(rec ${first} ${second}) (type $plain (func (result externref)))`
  const opposite = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input:
    `(module (rec ${second} ${first})
      (import "api" "run" (func (param (ref $node)) (result externref))))`}))
  const wat = `(module ${types}
    (func (export "run") (param (ref $node)) (result externref)
      local.get 0 struct.get $node 0 call_ref $cb)
    (func (export "ordinary") (param (ref $plain)) (result externref)
      local.get 0 call_ref $plain)
    (func (export "get") (type $plain) ref.null extern)
    (func $direct (export "direct") (type $cb) ref.null extern)
    (elem declare func $direct)
    (func (export "make") (result (ref $node)) ref.func $direct struct.new $node))`
  const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "direct" (func $direct (type $cb)))
    (import "api" "make" (func $make (result (ref $node))))
    (func (export "read") (result externref) call $make struct.get $node 0 call_ref $cb))`}))
  const selected = {}
  for (const name of ['direct', 'make']) {
    const [, rebuilt] = recoveredModules(wat, [name])
    selected[name] = new WebAssembly.Instance(rebuilt).exports[name]
  }
  assert.equal(new WebAssembly.Instance(consumer, {api: selected}).exports.read(), null)
  for (const names of [[], ['run']]) {
    const client = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
      (import "api" "run" (func $run (param (ref $node)) (result externref)))
      (import "env" "read" (func $read (type $cb)))
      ${names.length ? '' : `(import "api" "ordinary" (func $ordinary (param (ref $plain)) (result externref)))
        (import "api" "get" (func $get (type $plain)))
        (elem declare func $get)
        (func (export "plain") (result externref) ref.func $get call $ordinary)`}
      (elem declare func $read)
      (func (export "go") (result externref) ref.func $read struct.new $node call $run))`}))
    for (const mod of recoveredModules(wat, names)) {
      const api = new WebAssembly.Instance(mod).exports
      assert.throws(() => new WebAssembly.Instance(opposite, {api}), WebAssembly.LinkError)
      const value = {}
      const {go, plain} = new WebAssembly.Instance(client, {api, env: {read: () => value}}).exports
      assert.equal(go(), value)
      if (!names.length) {
        assert.equal(plain(), null)
        assert.equal(new WebAssembly.Instance(consumer, {api}).exports.read(), null)
        assert.throws(() => new WebAssembly.Instance(consumer, {api: {...api, direct: api.get}}), WebAssembly.LinkError)
      }
    }
  }
}

{
  // An explicit group may retain an extra sibling but cannot omit a cycle or reverse a parent link.
  for (const [types, message] of [
    ['(struct A [(c (Nullable C))]) (struct B []) (struct C [(a (Nullable A))])', /entire recursive component/],
    ['(struct A [] :wasm/parent B) (struct B [] :wasm/open)', /parent before its child/],
  ]) {
    const result = dx(`${types} (wasm/rec [A B]) (fn f [(x A)] A x)`)
    assert.equal(result.status, 1)
    assert.match(result.stderr, message)
  }
  // Selecting one export must preserve independent siblings even when no instruction uses them.
  const types = '(rec (type $first (struct (field i32))) (type $second (struct (field i64))))'
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (func (export "make") (result (ref $first)) i32.const 42 struct.new $first)
    (func (export "other") (result (ref $second)) i64.const 17 struct.new $second))`})
  const reader = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "make" (func $make (result (ref $first))))
    (import "api" "other" (func $other (result (ref $second))))
    (func (export "read") (result i32)
      call $make struct.get $first 0 call $other struct.get $second 0 i32.wrap_i64 i32.add))`}))
  const api = {}
  for (const name of ['make', 'other']) {
    writeFileSync(binaryPath, input)
    const result = reverse(name)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(wasm\/rec \[R0000000000 R0000000001\]\)/)
    const rebuilt = compile(result.stdout)
    execFileSync('wasm-tools', ['validate'], {input: rebuilt})
    api[name] = new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports[name]
  }
  assert.equal(new WebAssembly.Instance(reader, {api}).exports.read(), 59)
  // Source order, name length and first use all put B first without the layout declaration.
  const direct = compile(`
    (struct B [(value i64/T)])
    (struct First [(value i32/T)])
    (wasm/rec [First B])
    (fn other [] B (new B (i64/literal "17")))
    (fn make [] First (new First 42))`)
  const exports = new WebAssembly.Instance(new WebAssembly.Module(direct)).exports
  assert.equal(new WebAssembly.Instance(reader, {api: exports}).exports.read(), 59)
}

for (const [base, child] of [['anyref', 'eqref'], ['(mut anyref)', '(mut anyref)']]) {
  const types = `
    (type $base (sub (array ${base})))
    (type $child (sub final $base (array ${child})))`
  const signature = '(param (ref $child)) (result (ref $base))'
  const original = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (func (export "up") ${signature} local.get 0)
    (func (export "allocate") (param i32) (result (ref $child)) local.get 0 array.new_default $child)
    (func (export "empty") (result (ref $child)) array.new_fixed $child 0)
    (func (export "size") (param (ref $base)) (result i32) local.get 0 array.len)
    (func (export "first") (param (ref $child)) (result anyref) local.get 0 i32.const 0 array.get $child)
    ${base.startsWith('(mut') ? `(func (export "update") (param (ref $base))
      local.get 0 i32.const 0 i32.const 42 ref.i31 array.set $base)` : ''})`})
  // Linking checks the exact result type even when the returned object is a child.
  const provider = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "up" (func $up ${signature}))
    (import "api" "allocate" (func $allocate (param i32) (result (ref $child))))
    (func (export "allocatedSize") (result i32) i32.const 5 call $allocate call $up array.len)
    (type $other (array ${child}))
    (func (export "make") (result (ref $child)) i32.const 3 array.new_default $child)
    (func (export "other") (result (ref $other)) i32.const 3 array.new_default $other)
    (func (export "length") (param (ref $child)) (result i32) local.get 0 call $up array.len))`}))
  writeFileSync(binaryPath, original)
  const result = reverse()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.match(/\(array\/type\s/g)?.length, 2)
  assert.match(result.stdout, /:wasm\/open\b/)
  assert.match(result.stdout, /:wasm\/parent\b/)
  for (const bytes of [original, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const {make, other, length, allocatedSize} = new WebAssembly.Instance(provider, {api}).exports
    assert.equal(allocatedSize(), 5)
    assert.equal(length(api.empty()), 0)
    assert.equal(api.first(api.allocate(1)), null)
    assert.throws(() => api.allocate(-1), WebAssembly.RuntimeError)
    const value = make()
    assert.equal(api.up(value), value)
    assert.equal(length(value), 3)
    assert.equal(api.size(value), 3)
    assert.equal(api.first(value), null)
    if (base.startsWith('(mut')) {
      api.update(value)
      assert.equal(api.first(value), 42)
    }
    assert.throws(() => api.up(other()), TypeError)
  }
}
{
  // Trace initializer order using the values stored in the child and the final counter.
  const original = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $base (sub (array i32)))
    (type $child (sub final $base (array i32)))
    (global $count (mut i32) (i32.const 0))
    (func $next (result i32)
      global.get $count i32.const 1 i32.add global.set $count global.get $count)
    (func (export "fixed") (result (ref $child))
      call $next call $next call $next array.new_fixed $child 3)
    (func (export "repeat") (result (ref $child))
      call $next call $next array.new $child)
    (func (export "count") (result i32) global.get $count)
    (func (export "size") (param (ref $base)) (result i32) local.get 0 array.len)
    (func (export "read") (param (ref $child) i32) (result i32)
      local.get 0 local.get 1 array.get $child))`})
  writeFileSync(binaryPath, original)
  const result = reverse()
  assert.equal(result.status, 0, result.stderr)
  for (const bytes of [original, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const values = array => Array.from({length: api.size(array)}, (_, i) => api.read(array, i))
    assert.deepEqual(values(api.fixed()), [1, 2, 3])
    assert.deepEqual(values(api.repeat()), [4, 4, 4, 4, 4])
    assert.equal(api.count(), 5)
  }
}
for (const [slot, kind, segment, offset] of [
  ['i32', 'data', String.raw`(data $seed "x\0d\00\00\00\2a\00\00\00")`, 5],
  ['eqref', 'elem', '(elem $seed i31ref (ref.i31 (i32.const 13)) (ref.i31 (i32.const 42)))', 1],
]) {
  const types = `
    (type $base (sub (array (mut ${slot}))))
    (type $child (sub final $base (array (mut ${slot}))))`
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    ${segment}
    (func (export "make") (param i32) (result (ref $child))
      local.get 0 i32.const 1 array.new_${kind} $child $seed)
    (func (export "reset") (param (ref $base) i32 i32)
      local.get 0 local.get 1 local.get 2 i32.const 1 array.init_${kind} $base $seed)
    (func (export "discard") ${kind}.drop $seed))`})
  const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "make" (func $make (param i32) (result (ref $child))))
    (import "api" "reset" (func $reset (param (ref $base) i32 i32)))
    (func (export "read") (param (ref $base)) (result ${slot})
      local.get 0 i32.const 0 array.get $base))`}))
  writeFileSync(binaryPath, input)
  const result = reverse()
  assert.equal(result.status, 0, result.stderr)
  for (const bytes of [input, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const {read} = new WebAssembly.Instance(consumer, {api}).exports
    const child = api.make(offset)
    assert.equal(read(child), 42)
    assert.throws(() => api.make(offset + 1), WebAssembly.RuntimeError)
    assert.throws(() => api.reset(child, 1, 0), WebAssembly.RuntimeError)
    assert.throws(() => api.reset(child, 0, offset + 1), WebAssembly.RuntimeError)
    assert.equal(read(child), 42)
    api.reset(child, 0, kind === 'data' ? 1 : 0)
    assert.equal(read(child), 13)
    api.discard()
    assert.throws(() => api.make(0), WebAssembly.RuntimeError)
    assert.throws(() => api.reset(child, 0, 0), WebAssembly.RuntimeError)
  }
}
{
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $a (sub (array exnref))) (elem exnref)
    (func (export "run") (result i32) i32.const 0 i32.const 0 array.new_elem $a 0 array.len))`})
  writeFileSync(binaryPath, input)
  const result = reverse('run')
  assert.equal(result.status, 0, result.stderr)
  for (const bytes of [input, compile(result.stdout)]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(), 0)
  }
}
for (const [slot, segment, kind] of [
  ['eqref', '(data "")', 'data'],
  ['i32', '(elem eqref)', 'elem'],
  ['eqref', '(elem anyref)', 'elem'],
]) {
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $a (sub (array ${slot}))) ${segment}
    (func (export "run") (result i32) i32.const 0 i32.const 0 array.new_${kind} $a 0 array.len))`})
  assert.equal(spawnSync('wasm-tools', ['validate'], {input}).status, 1)
  writeFileSync(binaryPath, input)
  const result = reverse('run')
  assert.equal(result.status, 1, result.stdout)
  assert.equal(result.stdout, '')
}
for (const mutable of [true, false]) {
  for (const nullable of [true, false]) {
    const ref = `(ref ${nullable ? 'null ' : ''}$node)`
    const type = `(type $node (sub (array ${mutable ? `(mut ${ref})` : ref})))`
    const input = execFileSync('wasm-tools', ['parse'], {input: `(module ${type}
      (func (export "empty") (result (ref $node)) array.new_fixed $node 0)
      (func (export "wrap") (param (ref $node)) (result (ref $node))
        local.get 0 i32.const 1 array.new $node)
      (func (export "head") (param (ref $node)) (result ${ref})
        local.get 0 i32.const 0 array.get $node)
      ${nullable ? `(func (export "blank") (result (ref $node))
        i32.const 1 array.new_default $node)` : ''}
      ${mutable ? `(func (export "link") (param (ref $node) (ref $node))
        local.get 0 i32.const 0 local.get 1 array.set $node)` : ''})`})
    const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${type}
      (import "api" "head" (func $head (param (ref $node)) (result ${ref})))
      (import "api" "wrap" (func $wrap (param (ref $node)) (result (ref $node))))
      (func (export "roundtrip") (param (ref $node)) (result ${ref})
        local.get 0 call $wrap call $head)
      (func (export "read") (param (ref $node)) (result ${ref})
        local.get 0 i32.const 0 array.get $node))`}))
    writeFileSync(binaryPath, input)
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(array\/type node .* :wasm\/open\)/)
    assert.doesNotMatch(result.stdout, /recursive-array\//)
    const rebuilt = compile(result.stdout)
    execFileSync('wasm-tools', ['validate'], {input: rebuilt})
    const original = new WebAssembly.Instance(new WebAssembly.Module(input)).exports
    for (const api of [original, new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports]) {
      const {roundtrip, read} = new WebAssembly.Instance(consumer, {api}).exports
      const leaf = original.empty()
      assert.equal(roundtrip(leaf), leaf)
      const node = api.wrap(leaf)
      assert.equal(read(node), leaf)
      if (nullable) assert.equal(read(api.blank()), null)
      if (mutable) {
        api.link(node, node)
        assert.equal(read(node), node)
        assert.equal(original.head(node), node)
      }
    }
    if (!nullable) {
      const invalid = execFileSync('wasm-tools', ['parse'], {input: `(module ${type}
        (func (export "bad") (result (ref $node)) i32.const 0 array.new_default $node))`})
      assert.equal(WebAssembly.validate(invalid), false)
      writeFileSync(binaryPath, invalid)
      assert.equal(reverse('bad').status, 1)
    }
  }
}
{
  // The parent's element and the child's parent link form one recursive component.
  const types = `(rec (type $base (sub (array (ref null $child))))
    (type $child (sub final $base (array (ref null $child)))))`
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0))`})
  const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "up" (func $up (param (ref $child)) (result (ref $base))))
    (func (export "size") (result i32)
      i32.const 7 array.new_default $child call $up array.len))`}))
  writeFileSync(binaryPath, input)
  const result = reverse('up')
  assert.equal(result.status, 0, result.stderr)
  for (const bytes of [input, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(consumer, {api}).exports.size(), 7)
  }
}
// Reverse the record and array to catch any sorting that changes the recursion group.
for (const form of ['record-first', 'array-first', 'final-first', 'two-arrays', 'structural-tail']) {
  const node = form === 'final-first' ? '(type $node (array (mut (ref null $link))))'
    : '(type $node (sub (array (mut (ref null $link)))))'
  const record = '(type $link (struct (field (ref $node))))'
  const array = form === 'two-arrays' || form === 'structural-tail'
  const link = form === 'two-arrays' ? '(type $link (sub (array (ref $node))))'
    : form === 'structural-tail' ? '(type $link (array (ref $node)))' : record
  const types = form === 'record-first' ? `(rec ${link} ${node})` : `(rec ${node} ${link})`
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (func (export "make") (result (ref $node)) (local (ref $node))
      i32.const 1 array.new_default $node local.tee 0
      i32.const 0 local.get 0 ${array ? 'array.new_fixed $link 1' : 'struct.new $link'}
      array.set $node local.get 0))`})
  const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "make" (func $make (result (ref $node))))
    (func (export "cycle") (result i32) (local (ref $node))
      call $make local.tee 0 i32.const 0 array.get $node
      ${array ? 'i32.const 0 array.get $link' : 'struct.get $link 0'}
      local.get 0 ref.eq))`}))
  writeFileSync(binaryPath, input)
  const result = reverse('make')
  assert.equal(result.status, 0, form + ' ' + result.stderr)
  if (form === 'final-first') {
    assert.match(result.stdout, /\(array\/type R0000000000 \(array\/T \(Nullable R0000000001\)\)\)/)
  }
  if (form === 'structural-tail') assert.match(result.stdout, /\(type\/alias R0000000001 /)
  for (const bytes of [input, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(consumer, {api}).exports.cycle(), 1, form)
  }
}
for (const bits of [8, 16]) {
  const types = `
    (type $base (sub (array (mut i${bits}))))
    (type $child (sub final $base (array (mut i${bits}))))
    (type $frozen (sub (array i${bits})))`
  const input = execFileSync('wasm-tools', ['parse'], {input: String.raw`(module ${types}
    (data $seed "x\fe\ff\80\ff")
    (func (export "make") (param i32) (result (ref $child))
      local.get 0 i32.const 0 array.new_fixed $child 2)
    (func (export "read") (param (ref $base) i32) (result i32)
      local.get 0 local.get 1 array.get_u $base)
    (func (export "signed") (param (ref $child)) (result i32)
      local.get 0 i32.const 0 array.get_s $child)
    (func (export "write") (param (ref $base) i32)
      local.get 0 i32.const 0 local.get 1 array.set $base)
    (func (export "fill") (param (ref $child) i32)
      local.get 0 i32.const 0 local.get 1 i32.const 2 array.fill $child)
    (func (export "copy") (param (ref $base))
      local.get 0 i32.const 0 i32.const 1 i32.const 2 array.new_data $frozen $seed
      i32.const 0 i32.const 2 array.copy $base $frozen)
    (func (export "reset") (param (ref $child))
      local.get 0 i32.const 0 i32.const 1 i32.const 1 array.init_data $child $seed)
    (func (export "empty") (result i32) i32.const 0 array.new_default $frozen array.len))`})
  const consumer = new WebAssembly.Module(execFileSync('wasm-tools', ['parse'], {input: `(module ${types}
    (import "api" "make" (func $make (param i32) (result (ref $child))))
    (func (export "first") (param i32) (result i32)
      local.get 0 call $make i32.const 0 array.get_u $base))`}))
  writeFileSync(binaryPath, input)
  const result = reverse()
  assert.equal(result.status, 0, result.stderr)
  const modulus = 2 ** bits
  for (const bytes of [input, compile(result.stdout)]) {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const {first} = new WebAssembly.Instance(consumer, {api}).exports
    assert.equal(first(modulus + 7), 7)
    const value = api.make(modulus - 1)
    assert.equal(api.signed(value), -1)
    api.write(value, modulus + modulus / 2)
    assert.equal(api.signed(value), -modulus / 2)
    api.fill(value, -3)
    assert.equal(api.read(value, 1), modulus - 3)
    api.reset(value)
    assert.equal(api.signed(value), -2)
    api.copy(value)
    assert.equal(api.read(value, 1), bits === 8 ? 255 : 0xff80)
    assert.equal(api.empty(), 0)
    assert.throws(() => api.read(value, 2), WebAssembly.RuntimeError)
  }
}
for (const [base, child] of [['i8', 'i16'], ['i16', 'i32'], ['eqref', 'anyref'], ['(mut anyref)', '(mut eqref)'], ['anyref', '(mut anyref)']]) {
  const input = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $base (sub (array ${base})))
    (type $child (sub final $base (array ${child})))
    (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0))`})
  assert.equal(spawnSync('wasm-tools', ['validate'], {input}).status, 1)
  writeFileSync(binaryPath, input)
  const result = reverse('up')
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
}
