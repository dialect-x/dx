import {copyFileSync, writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'

// V8 executes the remaining fixtures that combine GC storage with stack switching.
export function checkContinuations(path, reverse, compile) {
  const assemble = input => typeof input !== 'string' ? writeFileSync(path, input) : execFileSync('wasm-tools', ['parse', '-', '-o', path], {input})
  const validate = () => execFileSync('wasm-tools', ['validate', '--features', 'stack-switching', path])
  const wasmfx = execFileSync(process.execPath, ['--v8-options'], {encoding: 'utf8'})
    .includes('--experimental-wasm-wasmfx')
  function checkWithGC(name, expected) {
    validate()
    if (!wasmfx) {
      console.warn(`Validated ${name} without execution (V8 lacks WasmFX)`)
      return
    }
    const invoke = `
      const bytes = require('node:fs').readFileSync(process.argv[1])
      const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes))
      process.stdout.write(String(instance.exports[process.argv[2]]()))
    `
    assert.equal(execFileSync(process.execPath,
      ['--experimental-wasm-wasmfx', '-e', invoke, path, name], {encoding: 'utf8'}), expected)
  }
  {
    // Store through a parent and consume through the child or its parent view.
    const modules = []
    function save(name) {
      validate()
      const file = path + '.' + name + '.wasm'
      copyFileSync(path, file)
      modules.push(file)
    }
    assemble(`(module
      (type $step (func (param i32) (result i32)))
      (type $k (cont $step))
      (type $root (sub (struct (field (mut (ref null $k))) (field contref) (field (ref null $k)))))
      (type $leaf (sub final $root (struct (field (mut (ref null $k))) (field (ref $k)) (field nullcontref))))
      (func $inc (type $step) local.get 0 i32.const 1 i32.add)
      (elem declare func $inc)
      (func (export "make") (result (ref $leaf))
        ref.null $k ref.func $inc cont.new $k ref.null nocont struct.new $leaf)
      (func (export "store") (param (ref $root))
        local.get 0 ref.func $inc cont.new $k struct.set $root 0)
      (func (export "parent") (param (ref $root)) (result i32)
        i32.const 20 local.get 0 struct.get $root 0 resume $k)
      (func (export "child") (param (ref $leaf)) (result i32)
        i32.const 41 local.get 0 struct.get $leaf 0 resume $k)
      (func (export "first") (param (ref $leaf)) (result i32)
        i32.const 6 local.get 0 struct.get $leaf 1 resume $k)
      (func (export "empty") (param (ref $root)) (result i32)
        local.get 0 struct.get $root 2 ref.is_null))`)
    save('original')
    for (const name of ['rebuilt', 'repeated']) {
      const result = reverse()
      assert.equal(result.status, 0, result.stderr)
      assemble(compile(result.stdout))
      save(name)
    }
    assemble(compile(`
      (type/alias Job (cont/T i32/T i32/T))
      (struct Root [(mut job (Nullable Job)) (first (Nullable contref/T)) (empty (Nullable Job))] :wasm/open)
      (struct Leaf [(mut job (Nullable Job)) (first Job) (empty (Nullable nocont/T))] :wasm/parent Root)
      (fn/private inc [(n i32/T)] i32/T (+ n 1))
      (fn make [] Leaf (new Leaf (ref/null Job) (cont/new (ref/func inc)) (ref/null nocont/T)))
      (fn store [(r Root)] unit/T (set r job (cont/new (ref/func inc))))
      (fn parent [(r Root)] i32/T (cont/resume (get r job) 20))
      (fn child [(l Leaf)] i32/T (cont/resume (get l job) 41))
      (fn first [(l Leaf)] i32/T (cont/resume (get l first) 6))
      (fn empty [(r Root)] bool/T (ref/is-null (get r empty)))`))
    save('direct')
    if (wasmfx) {
      const exchange = `
        const assert = require('node:assert/strict')
        const modules = process.argv.slice(1).map(file =>
          new WebAssembly.Instance(new WebAssembly.Module(require('node:fs').readFileSync(file))).exports)
        for (const writer of modules) {
          for (const reader of modules) {
            const leaf = reader.make()
            assert.equal(writer.empty(leaf), 1)
            assert.equal(writer.first(leaf), 7)
            assert.throws(() => reader.child(leaf), WebAssembly.RuntimeError)
            writer.store(leaf)
            assert.equal(reader.child(leaf), 42)
            assert.throws(() => writer.parent(leaf), WebAssembly.RuntimeError)
            reader.store(leaf)
            assert.equal(writer.parent(leaf), 21)
            assert.throws(() => reader.child(leaf), WebAssembly.RuntimeError)
          }
        }`
      execFileSync(process.execPath, ['--experimental-wasm-wasmfx', '-e', exchange, ...modules])
    } else console.warn('Validated inherited continuations without execution (V8 lacks WasmFX)')
  }
  for (const [parent, child] of [
    ['(mut contref)', '(mut (ref null $k))'],
    ['(mut (ref null $k))', '(mut (ref $k))'],
    ['(ref $k)', '(ref null $k)'],
    ['(ref $k)', '(ref $other)'],
    ['(ref null $k)', 'funcref'],
    ['contref', 'anyref'],
  ]) {
    assemble(`(module
      (type $step (func (param i32) (result i32)))
      (type $wide (func (param i64) (result i32)))
      (type $k (cont $step))
      (type $other (cont $wide))
      (type $root (sub (struct (field ${parent}))))
      (type $leaf (sub final $root (struct (field ${child}))))
      (func (export "run") (param (ref $leaf))))`)
    const invalid = spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path], {encoding: 'utf8'})
    assert.equal(invalid.status, 1, invalid.stderr)
    const result = reverse('run')
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /unsupported function signature/)
  }
  // The continuation is outside the recursion group and has a distinct argument width.
  for (const nullable of [false, true]) {
    const slot = nullable ? '(ref null $k)' : '(ref $k)'
    const type = nullable ? '(Nullable (cont/T i64/T i32/T))' : '(cont/T i64/T i32/T)'
    assemble(`(module
      (type $step (func (param i64) (result i32)))
      (type $k (cont $step))
      (rec (type $node (struct (field (ref $visit))))
           (type $visit (func (param (ref $node) ${slot}) (result ${slot}))))
      (func $keep (export "keep") (type $visit) local.get 1)
      (func $inc (type $step) local.get 0 i32.wrap_i64 i32.const 1 i32.add)
      (elem declare func $keep $inc)
      (func (export "run") (result i32)
        i64.const 41
        ref.func $keep struct.new $node
        ref.func $inc cont.new $k
        ref.func $keep struct.new $node struct.get $node 0
        call_ref $visit resume $k)
      ${nullable ? `(func (export "absent") (result i32)
        ref.func $keep struct.new $node ref.null $k call $keep ref.is_null)` : ''})`)
    for (let round = 0; round <= 2; round++) {
      checkWithGC('run', '42')
      if (nullable) checkWithGC('absent', '1')
      if (round === 2) break
      const result = reverse()
      assert.equal(result.status, 0, result.stderr)
      assert.ok(result.stdout.includes(` ${type} ${type})`), result.stdout)
      assemble(compile(result.stdout))
    }
  }
  // Selecting id reaches point only through the callback's continuation parameter.
  assemble(`(module
      (type $point (struct (field i32)))
      (type $step (func (param (ref $point)) (result i32)))
      (type $k (cont $step))
      (rec (type $node (struct (field (ref $visit))))
           (type $visit (func (param (ref $node) (ref $k)) (result (ref $k)))))
      (func $keep (export "keep") (type $visit) local.get 1)
      (func (export "id") (param (ref $node)) (result (ref $node)) local.get 0)
      (func $read (type $step) local.get 0 struct.get $point 0)
      (elem declare func $keep $read)
      (func (export "run") (result i32)
        i32.const 42 struct.new $point
        ref.func $keep struct.new $node
        ref.func $read cont.new $k
        ref.func $keep struct.new $node struct.get $node 0
        call_ref $visit resume $k))`)
  checkWithGC('run', '42')
  const selectedNode = reverse('id')
  assert.equal(selectedNode.status, 0, selectedNode.stderr)
  assert.match(selectedNode.stdout, /\(struct point /)
  assert.match(selectedNode.stdout, /\(cont\/T point i32\/T\)/)
  const withPoint = reverse()
  assert.equal(withPoint.status, 0, withPoint.stderr)
  assemble(compile(selectedNode.stdout))
  validate()
  assemble(compile(withPoint.stdout))
  checkWithGC('run', '42')
  {
    // Erasing a continuation keeps the value alive and leaves the typed alias usable.
    assemble(compile(`(import std/contref :as erased)
    (type/alias Slot (Nullable erased/T))
    (global (mut stored) Slot (ref/null erased/T))
    (table slots Slot 2)
    (fn/private work [] i32/T 42)
    (fn/private pass [(k (cont/T i32/T))] erased/T k)
    (fn run [] i32/T
      (let/* [
        (typed (cont/new (ref/func work)))
        ((handle erased/T) typed)
        (source (array/literal (cont/T i32/T) typed))
        (target (array/new-default Slot 1))
        (_ (array/copy target 0 source 0 1))
        (_ (table/set slots 0 (array/get target 0)))
        (_ (global/set stored (ref/nullable handle)))
        (_ (table/set slots 1 (ref/nullable (pass typed))))]
        (if (or (ref/is-null (global/get stored)) (ref/is-null (table/get slots 0))
          (ref/is-null (table/get slots 1))) 0 (cont/resume typed))))`))
    checkWithGC('run', '42')
  }
  {
    // Array storage uses the same signature resolver as table entries.
    assemble(`(module
      (type $f (func (param i32) (result i32)))
      (type $k (cont $f))
      (type $a (array (mut (ref null $k))))
      (func $work (type $f) local.get 0 i32.const 1 i32.add)
      (elem declare func $work)
      (func (export "run") (result i32)
        i32.const 41
        ref.func $work cont.new $k array.new_fixed $a 1
        i32.const 0 array.get $a resume $k))`)
    checkWithGC('run', '42')
    const array = reverse()
    assert.equal(array.status, 0, array.stderr)
    assemble(compile(array.stdout))
    checkWithGC('run', '42')

  }

  const tasks = `(global (mut total) i32/T 0)
    (fn/private record [(n i32/T)] unit/T
      (global/set total (+ (global/get total) n)))
    (fn/private parts [(n i32/T)] (pair/T i32/T i64/T)
      (pair/make n (i64/from-i32 (+ n (global/get total)))))`
  // Project the result through a continuation alias.
  // The two implementations consume the same input but resume with different result counts.
  assemble(compile(`(import std/pair)
    (trait Resume (type Input) (type Output) (run [Self Input] Output))
    (type/alias (Job A B) (cont/T A [A B]))
    (fn/private (last A B) [(jobs (array/T (Job A B))) (n A)] B
      (let [_ b] (cont/resume (array/get jobs 0) n) b))
    (impl Resume (array/T (Job A B)) :params [A B]
      (type Input A) (type Output B) (run last))
    (fn/private (notify A) [(jobs (array/T (cont/T A []))) (n A)] unit/T
      (cont/resume (array/get jobs 0) n))
    (impl Resume (array/T (cont/T A [])) :params [A]
      (type Input A) (type Output unit/T) (run notify))
    ${tasks}
    (fn run [] i64/T
      (let/* [(events (array/literal (cont/T i32/T []) (cont/new (ref/values record))))
        (jobs (array/literal (Job i32/T i64/T) (cont/new (ref/values parts))))]
        (do
          (method Resume run events 2)
          (method Resume run jobs 40))))`))
  checkWithGC('run', '42')

  for (const table of [false, true]) {
    const load = table ? 'i32.const 0 global.get $slot table.set $pending i32.const 0 table.get $pending' : 'global.get $slot'
    assemble(`(module
      (type $rows (array (mut i32)))
      (type $step (func (result (ref $rows))))
      (type $k (cont $step))
      (global $slot (export "slot") (mut (ref null $k)) (ref.null $k))
      ${table ? '(table $pending 1 (ref null $k) (ref.null $k))' : ''}
      (func $make (type $step) i32.const 42 array.new_fixed $rows 1)
      (elem declare func $make)
      (func (export "run") (result i32)
        ref.func $make cont.new $k global.set $slot
        ${load} resume $k i32.const 0 array.get $rows))`)
    checkWithGC('run', '42')
    const arrayResult = reverse()
    assert.equal(arrayResult.status, 0, arrayResult.stderr)
    assemble(compile(arrayResult.stdout))
    checkWithGC('run', '42')
  }

  // The active segment widens twice, first from its immutable global and then into the table.
  // Resume two independent continuations copied into the parent table and array.
  assemble(`(module
    (type $step (func (result i32)))
    (type $base (sub (cont $step)))
    (type $mid (sub $base (cont $step)))
    (type $leaf (sub final $mid (cont $step)))
    (type $parents (array (mut (ref null $base))))
    (type $children (array (ref null $leaf)))
    (global $seed (ref null $leaf) ref.null $leaf)
    (global $slot (mut (ref null $base)) global.get $seed)
    (table $to 1 (ref null $base))
    (table $from 1 (ref null $leaf))
    (elem (i32.const 0) (ref null $mid) (global.get $seed))
    (elem $items (ref null $leaf) (global.get $seed))
    (func $work (type $step) i32.const 21) (elem declare func $work)
    (func (export "run") (result i32) (local $dst (ref $parents))
      i32.const 0 i32.const 1 array.new_elem $parents $items local.set $dst
      local.get $dst i32.const 0 i32.const 0 i32.const 1 array.init_elem $parents $items
      i32.const 0 i32.const 0 i32.const 1 table.init $to $items
      i32.const 0 ref.func $work cont.new $leaf table.set $from
      i32.const 0 i32.const 0 i32.const 1 table.copy $to $from
      local.get $dst i32.const 0
      ref.func $work cont.new $leaf array.new_fixed $children 1
      i32.const 0 i32.const 1 array.copy $parents $children
      global.get $slot ref.is_null
      if (result i32)
        i32.const 0 table.get $to resume $base
        local.get $dst i32.const 0 array.get $parents resume $base
        i32.add
      else i32.const 0 end))`)
  for (let round = 0; round <= 2; round++) {
    checkWithGC('run', '42')
    if (round === 2) break
    const result = reverse('run')
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
  }
}
