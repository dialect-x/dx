import {copyFileSync, writeFileSync} from 'node:fs'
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

// Use Wasmtime for stack switching.
// The Node engine hosting the reader need not implement the instructions in the input or recovered module.
export function checkContinuations(path, reverse, compile) {
  // Execute the exact standalone bytes and print them only for instruction assertions.
  const inspect = input => typeof input === 'string' ? input :
    execFileSync('wasm-tools', ['print', '-'], {input, encoding: 'utf8'})
  const handlersFor = input => inspect(input).split('(func ').filter(body => /\(on 0 (?:\$paused\d*|\d+)(?=\s|\))/.test(body))
  const assemble = input => typeof input !== 'string' ? writeFileSync(path, input) : execFileSync('wasm-tools', ['parse', '-', '-o', path], {input})
  const validate = () => execFileSync('wasm-tools', ['validate', '--features', 'stack-switching', path])
  const run = (name, ...options) => execFileSync('wasmtime', ['run', '-W', 'stack-switching=y', ...options, '--invoke', name, path],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim()
  // Continuations stored in GC arrays need a runtime that supports both features together.
  // Keep validation unconditional and execute these cases on capable V8 builds.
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
    assemble(compile(`(struct Request [(value i32/T)])
      (tag ask [Request] i32/T)
      (fn/private work [] i32/T (+ 1 (cont/suspend ask (new Request 40))))
      (fn run [] i32/T
        (cont/resume (cont/new (ref/func work))
          (:on ask [{:value} rest] (cont/resume rest (+ value 1)))))`))
    validate()
    assert.equal(run('run'), '42')
  }
  {
    assemble(compile(`(fn/private work [] i32/T 1)
      (fn run [] i32/T
        (cont/resume-throw-ref (cont/new (ref/func work)) (ref/null noexn/T)))`))
    validate()
    checkTrap('run', /wasm trap: null reference/)
  }
  {
    const empty = `(module
      (type $f (func (result i32)))
      (type $k (cont $f))
      (global $absent (export "absent") nullcontref (ref.null nocont))
      (global $typed (ref null $k) (global.get $absent))
      (table $slots (export "slots") 2 nullcontref)
      (func $id (param nullcontref) (result (ref null $k)) local.get 0)
      (func (export "test") (result i32) global.get $absent call $id ref.is_null)
      (func (export "read") (result i32) i32.const 0 table.get $slots ref.is_null)
      (func (export "typed") (result i32) global.get $typed ref.is_null)
      (func (export "run") (result i32) i32.const 1 table.get $slots resume $k)
      (func (export "bind") (result i32) i32.const 0 table.get $slots cont.bind $k $k ref.is_null))`
    function checkEmpty() {
      validate()
      for (const name of ['test', 'read', 'typed']) assert.equal(run(name), '1')
      for (const name of ['run', 'bind']) checkTrap(name, /wasm trap: null reference/)
    }
    assemble(empty)
    checkEmpty()
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(Nullable nocont\/T\)/)
    assemble(compile(result.stdout))
    checkEmpty()
    const host = path + '.empty.wasm'
    copyFileSync(path, host)
    assemble(`(module
      (type $f (func (result i32)))
      (type $k (cont $f))
      (import "host" "absent" (global $seed nullcontref))
      (global $alias nullcontref (global.get $seed))
      (global $direct (ref null $k) (global.get $seed))
      (global $indirect (ref null $k) (global.get $alias))
      (func (export "run") (result i32)
        global.get $direct ref.is_null global.get $indirect ref.is_null i32.add))`)
    validate()
    assert.equal(run('run', '--preload', 'host=' + host), '2')
    const consumer = reverse()
    assert.equal(consumer.status, 0, consumer.stderr)
    assemble(compile(consumer.stdout))
    validate()
    assert.equal(run('run', '--preload', 'host=' + host), '2')
    assemble(compile(`(import std/nocont :as empty)
      (type/alias Missing (Nullable empty/T))
      (fn/private work [] i32/T 42)
      (fn/private absent [(x Missing)] bool/T (match x (null true)))
      (fn run [] i32/T
        (let/* [
          (x (ref/null empty/T))
          (k (if (absent x) (cont/new (ref/func work)) x))]
          (cont/resume k)))`))
    validate()
    assert.equal(run('run'), '42')
  }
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
    const host = path + '.erased.wasm'
    assemble(`(module
      (type $f (func (result i32)))
      (type $k (cont $f))
      (global $absent nullcontref (ref.null nocont))
      (global $wide (export "wide") contref (global.get $absent))
      (global $typed (export "typed") (ref null $k) (ref.null $k))
      (global $erased (export "erased") contref (global.get $typed))
      (table $table (export "table") 1 contref)
      (func $work (type $f) i32.const 42)
      (elem declare func $work)
      (func $erase (param (ref $k)) (result (ref cont)) local.get 0)
      (func (export "read") (result i32)
        global.get $wide ref.is_null
        i32.const 0 table.get $table ref.is_null i32.add
        i32.const 0 ref.func $work cont.new $k call $erase table.set $table
        i32.const 0 table.get $table ref.is_null i32.sub))`)
    validate()
    assert.equal(run('read'), '2')
    const provider = reverse()
    assert.equal(provider.status, 0, provider.stderr)
    assert.match(provider.stdout, /\(Nullable contref\/T\)/)
    assemble(compile(provider.stdout))
    validate()
    assert.equal(run('read'), '2')
    copyFileSync(path, host)
    assemble(`(module
      (type $f (func (result i32)))
      (type $k (cont $f))
      (import "host" "typed" (global $seed (ref null $k)))
      (table $slots 1 contref (global.get $seed))
      (global $saved contref (global.get $seed))
      (func (export "read") (result i32)
        global.get $saved ref.is_null
        i32.const 0 table.get $slots ref.is_null i32.add))`)
    validate()
    assert.equal(run('read', '--preload', 'host=' + host), '2')
    const consumer = reverse()
    assert.equal(consumer.status, 0, consumer.stderr)
    assemble(compile(consumer.stdout))
    validate()
    assert.equal(run('read', '--preload', 'host=' + host), '2')
  }
  {
    // Growth, filling and copying store aliases of the same one-shot continuation.
    function checkAliases() {
      validate()
      assert.equal(run('run'), '42')
      checkTrap('twice', /continuation already consumed/)
    }
    assemble(compile(`(type/alias Job (cont/T i32/T i32/T))
    (table jobs (Nullable Job) 1 3)
    (fn/private work [(n i32/T)] i32/T (+ 1 n))
    (fn run [] i32/T
      (let/* [
        (job (cont/new (ref/func work)))
        (_ (table/set jobs 0 job))
        (start (table/grow jobs job 2))
        (_ (table/fill jobs start job 2))]
        (cont/resume (table/get jobs 2) 41)))
    (fn twice [] i32/T
      (do (run) (cont/resume (table/get jobs 0) 0)))`))
    checkAliases()
    const original = path + '.typed.wasm'
    const rebuilt = path + '.typed-rebuilt.wasm'
    assemble(`(module
      (type $sig (func (param i32) (result i32)))
      (type $k (cont $sig))
      (table $items (export "items") 2 (ref null $k) (ref.null nocont))
      (table $saved 1 contref)
      (table $empty 1 nullcontref)
      (elem $reset (ref null $k) (ref.null $k))
      (func $work (type $sig) local.get 0 i32.const 1 i32.add)
      (elem declare func $work)
      (func $setup
        i32.const 0 ref.func $work cont.new $k table.set $items
        i32.const 1 i32.const 0 i32.const 1 table.copy $items $items
        i32.const 0 i32.const 0 i32.const 1 table.copy $saved $items)
      (func $run (export "run") (result i32)
        call $setup
        i32.const 41 i32.const 0 table.get $items resume $k
        i32.const 0 table.get $saved ref.is_null i32.add)
      (func (export "twice") (result i32)
        call $run drop
        i32.const 0 i32.const 1 table.get $items resume $k)
      (func (export "clear") (result i32)
        call $setup
        i32.const 0 i32.const 0 i32.const 1 table.init $items $reset
        i32.const 1 i32.const 0 i32.const 1 table.copy $items $empty
        i32.const 0 table.get $items ref.is_null i32.const 1 table.get $items ref.is_null i32.add))`)
    checkAliases()
    assert.equal(run('clear'), '2')
    copyFileSync(path, original)
    const provider = reverse()
    assert.equal(provider.status, 0, provider.stderr)
    assemble(compile(provider.stdout))
    checkAliases()
    assert.equal(run('clear'), '2')
    copyFileSync(path, rebuilt)
    assemble(`(module
      (type $sig (func (param i32) (result i32)))
      (type $k (cont $sig))
      (import "host" "items" (table $items 2 (ref null $k)))
      (func $work (type $sig) local.get 0 i32.const 1 i32.add)
      (elem declare func $work)
      (elem (table $items) (i32.const 0) (ref null $k) (ref.null nocont))
      (func (export "linked") (result i32)
        i32.const 1 ref.func $work cont.new $k table.set $items
        i32.const 41 i32.const 1 table.get $items resume $k))`)
    validate()
    assert.equal(run('linked', '--preload', 'host=' + rebuilt), '42')
    const consumer = reverse()
    assert.equal(consumer.status, 0, consumer.stderr)
    assemble(compile(consumer.stdout))
    validate()
    assert.equal(run('linked', '--preload', 'host=' + original), '42')

    // A table read can resume a callback with multiple native results.
    assemble(`(module
      (type $f (func (result i32 i64)))
      (type $k (cont $f))
      (table $jobs 1 (ref null $k))
      (func $work (type $f) i32.const 40 i64.const 2)
      (elem declare func $work)
      (func (export "sum") (result i32)
        i32.const 0 ref.func $work cont.new $k table.set $jobs
        i32.const 0 table.get $jobs resume $k
        i32.wrap_i64 i32.add))`)
    validate()
    assert.equal(run('sum'), '42')
    const pair = reverse()
    assert.equal(pair.status, 0, pair.stderr)
    assemble(compile(pair.stdout))
    validate()
    assert.equal(run('sum'), '42')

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

    // Inspect invalid instructions without instantiating the module.
    assemble(`(module
      (type $sig (func (param i32) (result i32)))
      (type $other (func (param i64) (result i32)))
      (type $k (cont $sig))
      (type $j (cont $other))
      (table $a 1 (ref null $k))
      (table $b 1 (ref null $j))
      (table $c 1 contref)
      (func (export "copy") i32.const 0 i32.const 0 i32.const 1 table.copy $a $b)
      (func (export "narrow") i32.const 0 i32.const 0 i32.const 1 table.copy $a $c)
      (func (export "write") i32.const 0 ref.null $j table.set $a)
      (func (export "call") (result i32) i32.const 1 i32.const 0 call_indirect $a (type $sig)))`)
    for (const [name, message] of [
      ['copy', /unsupported table at index 0/],
      ['narrow', /unsupported table at index 0/],
      ['write', /unsupported operand type at instruction 2/],
      ['call', /unsupported call target or signature at index 0/],
    ]) {
      const result = reverse(name)
      assert.equal(result.status, 1)
      assert.equal(result.stdout, '')
      assert.match(result.stderr, message)
    }
  }
  // Exercise the same binary used for instruction and type-index decoding.
  assemble(boundContinuationWat)
  validate()
  assert.equal(run('run'), '42')
  const bound = reverse('run')
  assert.equal(bound.status, 0, bound.stderr)
  assert.doesNotMatch(bound.stdout, /\(as \(cont\/T /)
  assemble(compile(bound.stdout))
  validate()
  assert.equal(run('run'), '42')

  // Equivalent open roots share a name even across duplicate function definitions.
  // The handler creates a fresh, non-null capture for a nullable label.
  assemble(`(module
    (type $work (func (param i32) (result i32)))
    (type $source (sub (cont $work)))
    (type $same (func (param i32) (result i32)))
    (type $again (sub (cont $same)))
    (type $reply (func (result i32)))
    (type $bound (sub (cont $reply)))
    (type $final (cont $reply))
    (tag $ask (param (ref null $source)) (result i32))
    (func $id (type $same) local.get 0)
    (func $suspend (type $reply) ref.null $again suspend $ask)
    (elem declare func $id $suspend)
    (func (export "run") (result i32)
      i32.const 42 ref.func $id cont.new $source cont.bind $source $again
      cont.bind $again $bound cont.bind $bound $final
      cont.bind $final $bound resume $bound)
    (func (export "pause") (result i32) (local (ref null $again))
      block $captured (result (ref null $again) (ref null $again))
        ref.func $suspend cont.new $bound resume $bound (on $ask $captured) return
      end
      local.set 0 drop i32.const 42 local.get 0 resume $again))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('run'), '42')
    assert.equal(run('pause'), '42')
    if (round === 2) break
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    const source = result.stdout
    assert.equal(source.match(/\(cont\/type\b/g)?.length, 2)
    const [, input] = source.match(/\(cont\/type (\w+) \(FnRef i32\/T i32\/T\) :wasm\/open\)/) ?? []
    const [, target] = source.match(/\(cont\/type\/private (\w+) \(FnRef i32\/T\) :wasm\/open\)/) ?? []
    assert.ok(input && target, source)
    assert.ok(source.includes(`(ref/null ${input})`), source)
    assert.ok(source.includes(`(caught ${input})`), source)
    assert.ok(source.includes(`(as ${input} (cont/new `), source)
    assert.equal(source.split(`(as ${target} (cont/bind `).length - 1, 2, source)
    assert.ok(source.includes('(as (cont/T i32/T) (cont/bind '), source)
    assemble(compile(source))
  }

  // Equal pairs share their declarations, while an outside function keeps its own table identity.
  assemble(`(module
    (rec (type $step (func (param (ref null $k)) (result i32))) (type $k (cont $step)))
    (rec (type $alias (func (param (ref null $next)) (result i32))) (type $next (cont $alias)))
    (type $outside (func (param (ref null $next)) (result i32)))
    (type $ordinary (cont $outside))
    (tag $swap (result i32))
    (table 1 funcref)
    (global $empty (ref null $k) ref.null $next)
    (func $work (type $alias)
      local.get 0 ref.is_null
      if (result i32) i32.const 40
      else local.get 0 switch $next $swap ref.is_null i32.const 42 i32.add end)
    (func $plain (type $outside) i32.const 7)
    (elem (i32.const 0) $work)
    (elem declare func $plain)
    (func (export "run") (result i32)
      ref.func $work cont.new $k ref.func $work cont.new $next resume $k (on $swap switch))
    (func (export "plain") (result i32)
      ref.null $k ref.func $plain cont.new $ordinary resume $ordinary)
    (func (export "inside") (result i32)
      global.get $empty i32.const 0 call_indirect (type $step))
    (func (export "outside") (result i32)
      ref.null $next i32.const 0 call_indirect (type $outside)))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('run'), '42')
    assert.equal(run('plain'), '7')
    assert.equal(run('inside'), '40')
    checkTrap('outside', /wasm trap: indirect call type mismatch/)
    if (round === 2) break
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    const source = result.stdout
    assert.equal(source.match(/\(wasm\/rec /g)?.length, 1)
    const [, callback, task] = source.match(/\(wasm\/rec \[(\w+) (\w+)\]\)/) ?? []
    assert.ok(source.includes(`(fn/type ${callback} (FnRef (Nullable ${task}) i32/T))`), source)
    assert.ok(source.includes(`(cont/type ${task} ${callback})`), source)
    assert.equal(source.split(`:wasm/type ${callback}`).length - 1, 2, source)
    assemble(compile(source))
  }

  // Neither callback refers to its own continuation, but both must retain their group.
  assemble(`(module
    (rec
      (type $receive (func (param (ref null $job)) (result i32)))
      (type $receiver (cont $receive))
      (type $work (func (param i32) (result i32)))
      (type $job (cont $work)))
    (tag $yield (result i32))
    (func $take (type $receive)
      i32.const 40 local.get 0 resume $job i32.const 2 i32.add)
    (func $send (type $work)
      ref.func $take cont.new $receiver switch $receiver $yield)
    (elem declare func $send $take)
    (func (export "run") (result i32)
      i32.const 0 ref.func $send cont.new $job resume $job (on $yield switch)))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('run'), '42')
    if (round === 2) break
    const result = reverse('run')
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /\(wasm\/rec \[\w+ \w+ \w+ \w+\]\)/)
    assemble(compile(result.stdout))
  }

  // Two continuations without incoming references cost two nodes at every use of the group.
  for (const width of [509, 510]) {
    assemble(`(module
      (rec (type $step (func (param ${'i32 '.repeat(width)})))
        (type $a (cont $step)) (type $b (cont $step)))
      (func (export "run") (param ${'(ref $a) (ref $b) '.repeat(4)})))`)
    validate()
    const result = reverse('run')
    if (width === 509) {
      assert.equal(result.status, 0, result.stderr)
      assemble(compile(result.stdout))
      validate()
    } else {
      assert.deepEqual(result, {status: 1, stdout: '',
        stderr: 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots\n'})
    }
  }

  // Keep unsupported groups and external identities out of the named continuation path.
  for (const declarations of [
    '(type $outside (func)) (rec (type $f (func)) (type $k (cont $outside)))',
    '(type $base (sub (func (param (ref null nocont))))) ' +
      '(rec (type $f (sub final $base (func (param (ref null $k))))) (type $k (cont $f)))',
  ]) {
    assemble(`(module ${declarations} (func (export "run") (param (ref $k))))`)
    validate()
    assert.deepEqual(reverse('run'), {status: 1, stdout: '',
      stderr: 'unsupported function signature or mismatched tail call results\n'})
  }

  // A continuation cached alongside its callback cannot be a parent of a function.
  assemble(`(module
    (rec (type $f (func (param (ref null $k)))) (type $k (sub (cont $f))))
    (type $bad (sub final $k (func (param (ref null $k)))))
    (func (export "run") (param (ref $bad))))`)
  assert.deepEqual(reverse('run'), {status: 1, stdout: '',
    stderr: 'unsupported function signature or mismatched tail call results\n'})

  // A full bind can widen the result, even when its continuation is dropped.
  // A partial bind also narrows an input after the bound prefix and widens the middle result.
  assemble(`(module
    (type $f (func (result i32)))
    (type $one (func (param i32) (result (ref $f))))
    (type $zero (func (result (ref func))))
    (type $in (cont $one)) (type $out (cont $zero))
    (func (export "bind") (param (ref $in))
      i32.const 7 local.get 0 cont.bind $in $out drop)
    (func (export "empty")
      i32.const 7 ref.null nocont cont.bind $in $out drop)
    (type $source (func (param i32 funcref i64) (result i64 (ref $f) i32)))
    (type $target (func (param (ref $f) i64) (result i64 (ref func) i32)))
    (type $before (cont $source)) (type $after (cont $target))
    (func $answer (type $f) i32.const 42)
    (func $work (type $source)
      local.get 2 ref.func $answer local.get 0 local.get 1 ref.is_null i32.add)
    (elem declare func $answer $work)
    (func (export "run") (result i32) (local i32)
      ref.func $answer i64.const 40 i32.const 2 ref.func $work cont.new $before
      cont.bind $before $after resume $after
      local.set 0 drop i32.wrap_i64 local.get 0 i32.add))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('run'), '42')
    checkTrap('empty', /wasm trap: null reference/)
    if (round === 2) break
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    assert.ok(result.stdout.includes('(as (cont/T non-null-funcref) (cont/bind '), result.stdout)
    assert.ok(result.stdout.includes('(as (cont/T (FnRef i32/T) i64/T [i64/T non-null-funcref i32/T]) (cont/bind '), result.stdout)
    assemble(compile(result.stdout))
  }

  const bind = (source, target, declarations = '') => assemble(`(module ${declarations}
    (type $from (func ${source})) (type $to (func ${target}))
    (type $before (cont $from)) (type $after (cont $to))
    (func (export "bind") (param (ref $before)) local.get 0 cont.bind $before $after drop))`)
  // A zero-prefix bind may be the only reference to a private record.
  const childTask = '(type $step (func)) (type $base (sub (cont $step))) (type $task (sub $base (cont $step)))'
  const cell = '(type $cell (struct (field i32)))'
  for (const [source, target, declarations, needed] of [
    ['(param anyref)', '(param (ref $cell))', childTask + ' (type $cell (struct (field (ref $task))))',
      /\(cont\/type\/private \w+ \(FnRef \[\]\) :wasm\/open :wasm\/parent /],
    ['(param (ref $base)) (result (ref $task))', '(param (ref $task)) (result (ref $base))',
      childTask, /:wasm\/parent /],
    ['(param anyref)', '(param (ref $cell))', cell, /\(struct\/private /],
    ['(param anyref)', '(param (ref $cell))',
      '(type $step (sub (func))) (type $task (sub (cont $step))) (type $cell (struct (field (ref $task))))',
      /\(cont\/type\/private \w+ \w+ :wasm\/open\)/],
    ['(param anyref)', '(param (ref $cell))',
      '(type $step (func)) (type $task (sub (cont $step))) (type $cell (struct (field (ref $task))))',
      /\(cont\/type\/private /],
    ['(param (ref $base)) (result (ref $leaf))', '(param (ref $leaf)) (result (ref $base))',
      '(type $base (sub (func))) (type $leaf (sub final $base (func)))', /:wasm\/parent /],
  ]) {
    bind(source, target, declarations)
    validate()
    for (let round = 0; round < 2; round++) {
      const result = reverse('bind')
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, needed)
      assert.match(result.stdout, /\(as \(cont\/T .*\) \(cont\/bind p0\)\)/)
      assemble(compile(result.stdout))
      validate()
    }
  }
  // Keep unrelated recursion groups out of the standalone continuation path.
  for (const types of [
    '(rec (type $step (func)) (type (func))) (type $task (sub (cont $step)))',
    '(type $step (func)) (rec (type $task (sub (cont $step))) (type (func)))',
  ]) {
    bind('(param anyref)', '(param (ref $cell))', types + ' (type $cell (struct (field (ref $task))))')
    validate()
    assert.deepEqual(reverse('bind'), {status: 1, stdout: '', stderr: 'unsupported control flow at instruction 1\n'})
  }

  for (const [source, target, declarations] of [
    ['', '(param i32)'],
    ['(result i32)', '(result i32 i64)'],
    ['(result i32 i64)', '(result i32)'],
    ['(param i64 (ref func) i32)', '(param i64 funcref i32)'],
    ['(result i32 funcref i64)', '(result i32 (ref func) i64)'],
    ['(result (ref $a))', '(result (ref $b))',
      '(type $step (func)) (type $a (sub (cont $step))) (type $b (cont $step))'],
    ['(param (ref $task))', '(param (ref $base))', childTask],
    // Identical signatures in different slots of one recursion group remain distinct.
    ['(result (ref $a))', '(result (ref $b))', '(rec (type $a (func)) (type $b (func)))'],
  ]) {
    bind(source, target, declarations)
    const invalid = spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path], {encoding: 'utf8'})
    assert.equal(invalid.status, 1, invalid.stderr)
    assert.match(invalid.stderr, /type mismatch/)
    assert.deepEqual(reverse('bind'), {status: 1, stdout: '', stderr: 'unsupported operand type at instruction 1\n'})
  }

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
  const tasks = `(global (mut total) i32/T 0)
    (fn/private record [(n i32/T)] unit/T
      (global/set total (+ (global/get total) n)))
    (fn/private parts [(n i32/T)] (pair/T i32/T i64/T)
      (pair/make n (i64/from-i32 (+ n (global/get total)))))`
  // Direct receivers need no GC container.
  // Use the same trait for both result shapes and observe the effect before reading the second result.
  assemble(compile(`(import std/pair)
    (trait Resume (type Input) (type Output) (run [Self Input] Output))
    (type/alias (Job A B) (cont/T A [A B]))
    (fn/private (last A B) [(k (Job A B)) (n A)] B
      (let [_ b] (cont/resume k n) b))
    (impl Resume (Job A B) :params [A B]
      (type Input A) (type Output B) (run last))
    (fn/private (notify A) [(k (cont/T A [])) (n A)] unit/T
      (cont/resume k n))
    (impl Resume (cont/T A []) :params [A]
      (type Input A) (type Output unit/T) (run notify))
    ${tasks}
    (fn run [] i64/T
      (do
        (method Resume run (cont/new (ref/values record)) 2)
        (method Resume run (cont/new (ref/values parts)) 40)))`))
  validate()
  assert.equal(run('run'), '42')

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

  // A typed null is a valid input to cont.new and traps when executed.
  assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
    (func (export "null") (result i32) ref.null $fn cont.new $k drop i32.const 0))`)
  function checkTrap(name, message, ...options) {
    validate()
    const result = spawnSync('wasmtime', ['run', '-W', 'stack-switching=y', ...options, '--invoke', name, path], {encoding: 'utf8'})
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, message)
  }
  checkTrap('null', /wasm trap: null reference/)
  const nullable = reverse('null')
  assert.equal(nullable.status, 0, nullable.stderr)
  assemble(compile(nullable.stdout))
  checkTrap('null', /wasm trap: null reference/)

  // Dynamic nofunc operands still evaluate once and trap at cont.new.
  assemble(`(module
    (type $f (func (param i32) (result i32 i64)))
    (type $task (cont $f))
    (type $open (sub (cont $f)))
    (table 1 nullfuncref)
    (global $seen (export "seen") (mut i32) i32.const 0)
    (func $empty (result nullfuncref)
      global.get $seen i32.const 1 i32.add global.set $seen ref.null nofunc)
    (func $make (param nullfuncref) (result (ref $task)) local.get 0 cont.new $task)
    (func (export "strict") (param (ref nofunc)) (result (ref $open)) local.get 0 cont.new $open)
    (func (export "parameter") ref.null nofunc call $make drop)
    (func $from (param i32) local.get 0 table.get 0 cont.new $task drop)
    (func (export "slot") i32.const 0 call $from)
    (func (export "past") i32.const 1 call $from)
    (func (export "once") call $empty cont.new $open drop))`)
  for (let round = 0; round < 2; round++) {
    for (const name of ['parameter', 'slot', 'once']) checkTrap(name, /wasm trap: null reference/)
    checkTrap('past', /wasm trap: .*out of bounds table access/)
    if (wasmfx) {
      // Observe the counter on the same instance after the trap.
      const observe = `
        const bytes = require('node:fs').readFileSync(process.argv[1])
        const {once, seen} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
        require('node:assert/strict').throws(once, WebAssembly.RuntimeError)
        process.stdout.write(String(seen.value))
      `
      assert.equal(execFileSync(process.execPath,
        ['--experimental-wasm-wasmfx', '-e', observe, path], {encoding: 'utf8'}), '1')
    }
    if (round === 1) break
    const result = reverse()
    assert.equal(result.status, 0, result.stderr)
    const rebuilt = compile(result.stdout)
    assert.equal(inspect(rebuilt).match(/\btable\.get\b/g)?.length, 1)
    assemble(rebuilt)
  }

  // The expected continuation signature specializes the callback before the caller provides any arguments, including through nullable coercion.
  assemble(compile(`(import std/pair)
    (fn/private (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    (fn/private (identity A) [(x A)] A x)
    (fn/private ready [] (cont/T i32/T [i32/T i32/T])
      (cont/new (ref/values duplicate)))
    (fn/private scalar [] (cont/T i32/T i32/T)
      (cont/new (ref/nullable (ref/func identity))))
    (fn run [] i32/T
      (let [x y] (cont/resume (ready) 21)
        (cont/resume (scalar) (+ x y))))`))
  validate()
  assert.equal(run('run'), '42')

  // The first slot fixes A before resumption.
  // The caller learns B from the other slot without an annotation on the local result.
  assemble(compile(`(import std/pair)
    (import std/option)
    (type/alias (Job B) (cont/T [(option/T i32/T) B]))
    (fn/private (empty-two A) [] (pair/T (option/T A) (option/T A))
      (let absent (variant (option/T A) None)
        (pair/make absent absent)))
    (fn/private (second B) [(k (Job B))] B
      (let [_ b] (cont/resume k) b))
    (fn run [] i32/T
      (let x (second (cont/new (ref/nullable (ref/values empty-two))))
        (match x ((None) 42) ((Some _) 0))))
    (fn/private (duplicate A) [(x A)] (pair/T A A) (pair/make x x))
    (fn/private (resume A B) [(k (cont/T A [A B])) (x A)] B
      (let [_ b] (cont/resume k x) b))
    (fn later [] i32/T
      (let value (resume (cont/new (if true (ref/values duplicate) (ref/values duplicate))) 42)
        value))`))
  validate()
  assert.equal(run('run'), '42')
  assert.equal(run('later'), '42')

  // Immediate resumption uses the callback's positional arguments for inference.
  // The tag observes both argument effects in written order.
  const immediate = compile(`(import std/pair)
    (import std/option)
    (import std/cont :as c)
    (global (mut trace) i32/T 0)
    (tag ask [i32/T] i32/T)
    (fn/private mark [(n i32/T)] i32/T
      (do (global/set trace (+ (* (global/get trace) 10) n)) n))
    (fn/private (work A) [(a A) (b A)] (pair/T A i32/T)
      (pair/make a (c/suspend ask (global/get trace))))
    (fn run [] i32/T
      (let [x y] (c/resume (c/new (ref/values work)) (mark 1) (mark 2)
        (:on ask [n rest] (c/resume rest (+ n 29))))
        (+ x y)))
    (fn/private (identity A) [(x A)] A x)
    (fn scalar [] i32/T
      (c/resume (c/new (ref/nullable (ref/func identity))) 42))
    (fn/private (missing A) [] (option/T A) (variant (option/T A) None))
    (fn/private factory [] (option/T i32/T)
      (c/resume (c/new (ref/func missing))))
    (fn result-only [] i32/T
      (match (factory) ((None) 42) ((Some _) 0)))
    (fn/private (notify A) [(ignored A)] unit/T (global/set trace 42))
    (fn empty [] i32/T
      (do (c/resume (c/new (ref/values notify)) (i64/literal "1"))
        (global/get trace)))`)
  const immediateBody = handlersFor(immediate)[0]
  assert.ok(immediateBody)
  assert.match(immediateBody, /cont\.new .*resume /s)
  assert.doesNotMatch(immediateBody, /struct\.(new|get)/)
  assemble(immediate)
  validate()
  for (const name of ['run', 'scalar', 'result-only', 'empty']) assert.equal(run(name), '42')

  // The prefix runs at bind time.
  // The remaining input runs before the callback body.
  // An empty prefix still produces a one-shot continuation.
  const genericBound = compile(`(import std/pair)
    (import std/cont :as c)
    (global (mut trace) i32/T 0)
    (fn/private mark [(x i32/T)] i32/T
      (do (global/set trace (+ (* (global/get trace) 10) x)) x))
    (fn/private (both A B) [(x A) (y B)] (pair/T A B)
      (do (mark 3) (pair/make x y)))
    (fn/private begin-job [] (c/T i64/T [i32/T i64/T])
      (c/bind (c/new (ref/values both)) (mark 1)))
    (fn partial [] i32/T
      (let/* [(k (begin-job))
        (before (global/get trace))
        ([x y] (c/resume k (i64/from-i32 (mark 2))))]
        (if (and (= before 1) (= (global/get trace) 123))
          (+ (+ x (i64/low-bits y)) 39) 0)))
    (fn/private (identity A) [(x A)] A x)
    (fn/private (pick A B) [(ignored A) (value B)] B value)
    (fn/private pending [] (c/T i32/T i32/T)
      (c/bind (c/new (ref/func pick)) (i64/literal "99")))
    (fn independent [] i32/T (c/resume (pending) 42))
    (fn full [] i32/T
      (let k (c/bind (c/new (ref/func identity)) 42)
        (c/resume k)))
    (fn twice [] i32/T
      (let k (c/bind (c/new (ref/func identity)) 42)
        (do (c/resume k) (c/resume k))))
    (fn/private make [] (c/T (pair/T i32/T i64/T) [i32/T i64/T])
      (c/bind (c/new (ref/values identity))))
    (fn empty [] i32/T
      (let [x y] (c/resume (make) (pair/make 40 (i64/literal "2")))
        (+ x (i64/low-bits y))))`)
  assert.match(inspect(genericBound), /cont\.bind /)
  assemble(genericBound)
  validate()
  for (const name of ['partial', 'independent', 'full', 'empty']) assert.equal(run(name), '42')
  checkTrap('twice', /continuation already consumed/)

  // Binding preserves both result slots and executes the callback once.
  assemble(`(module
    (type $sig (func (param i32) (result i32 i64)))
    (type $ready (func (result i32 i64)))
    (type $source (cont $sig)) (type $k (cont $ready))
    (global $calls (mut i32) (i32.const 0))
    (func $split (type $sig)
      global.get $calls i32.const 1 i32.add global.set $calls
      local.get 0 i64.const 2)
    (elem declare func $split)
    (func (export "run") (result i32)
      i32.const 39 ref.func $split cont.new $source cont.bind $source $k
      resume $k i32.wrap_i64 i32.add global.get $calls i32.add))`)
  validate()
  assert.equal(run('run'), '42')
  const split = reverse('run')
  assert.equal(split.status, 0, split.stderr)
  assemble(compile(split.stdout))
  validate()
  assert.equal(run('run'), '42')

  // A suspension reply supplies the first result.
  // The second has a different width, and only resuming the saved reference increments count.
  const capture = `(local $saved (ref $rest))
    block $caught (result i32 (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $caught)
      i32.wrap_i64 i32.sub return
    end
    local.set $saved`
  assemble(`(module
    (type $start (func (result i32 i64)))
    (type $reply (func (param i32) (result i32 i64)))
    (type $k (cont $start)) (type $rest (cont $reply))
    (tag $pause (param i32) (result i32))
    (global $count (mut i32) (i32.const 0))
    (func $work (type $start)
      i32.const 44 suspend $pause
      global.get $count i32.const 1 i32.add global.set $count
      i64.const 3)
    (elem declare func $work)
    (func (export "finish") (result i32) ${capture}
      i32.const 2 i32.sub global.get $count i32.sub)
    (func (export "continue") (result i32) ${capture}
      local.get $saved resume $rest
      i32.wrap_i64 i32.sub global.get $count i32.add)
    (func (export "reuse") (result i32) ${capture}
      local.get $saved resume $rest drop drop
      i32.const 0 local.get $saved resume $rest drop))`)
  function checkSuspendedResults() {
    validate()
    assert.equal(run('finish'), '42')
    assert.equal(run('continue'), '42')
    checkTrap('reuse', /continuation already consumed/)
  }
  checkSuspendedResults()
  const suspendedResults = reverse()
  assert.equal(suspendedResults.status, 0, suspendedResults.stderr)
  const rebuiltResults = compile(suspendedResults.stdout)
  const joins = handlersFor(rebuiltResults)
  assert.equal(joins.length, 3)
  const resultBlock = /block (?:\$resumeDone|\(type \d+\)) \(result i32 i64\)/
  for (const body of joins) {
    assert.match(body, /block (?:\$block\d+|\(type \d+\)) \(result i32 \(ref (?:\$cont)?\d+\)\)/)
    assert.doesNotMatch(body, resultBlock)
    assert.doesNotMatch(body, /struct\.(new|get)/)
  }
  assemble(rebuiltResults)
  checkSuspendedResults()

  // Direct dX handlers can replace the results or resume for both values.
  // An early exit after a side effect also needs a valid block signature.
  const directHandlers = compile(`(import std/pair)
    (tag pause [i32/T] i32/T)
    (global (mut calls) i32/T 0)
    (fn/private work [] (pair/T i32/T i64/T)
      (let n (cont/suspend pause 44)
        (do (global/set calls (+ (global/get calls) 1))
          (pair/make n (i64/literal "3")))))
    (fn replace [] i32/T
      (let [a b] (cont/resume (cont/new (ref/values work))
        (:on pause [n _] (pair/make n (i64/literal "2"))))
        (- (- a (i64/low-bits b)) (global/get calls))))
    (fn resume [] i32/T
      (let [a b] (cont/resume (cont/new (ref/values work))
        (:on pause [n rest] (cont/resume rest n)))
        (+ (- a (i64/low-bits b)) (global/get calls))))
    (fn exit [] i32/T
      (let [a b] (cont/resume (cont/new (ref/values work))
        (:on pause [n _] (do (global/set calls 2) (return (- n (global/get calls))))))
        (+ a (i64/low-bits b))))`)
  const computed = handlersFor(directHandlers)
  assert.equal(computed.length, 3)
  for (const body of computed) assert.match(body, resultBlock)
  assemble(directHandlers)
  validate()
  for (const name of ['replace', 'resume', 'exit']) assert.equal(run(name), '42')

  // A zero-result resume leaves the previous stack intact.
  // The side effect must happen exactly once, including through a bound argument.
  assemble(`(module
    (type $set (func (param i32))) (type $work (func))
    (type $source (cont $set)) (type $k (cont $work))
    (global $count (mut i32) (i32.const 0))
    (func $add (type $set) global.get $count local.get 0 i32.add global.set $count)
    (elem declare func $add)
    (func (export "run") (result i32) (local (ref null $k))
      i32.const 2 i32.const 40 ref.func $add cont.new $source cont.bind $source $k
      local.set 0 local.get 0 resume $k global.get $count i32.add)
    (func (export "missing") (result i32) ref.null $k resume $k i32.const 0)
    (func (export "empty") (result i32)
      ref.null $work cont.new $k drop i32.const 0))`)
  validate()
  assert.equal(run('run'), '42')
  checkTrap('empty', /wasm trap: null reference/)
  checkTrap('missing', /wasm trap: null reference/)
  const zero = reverse('run', 'empty', 'missing')
  assert.equal(zero.status, 0, zero.stderr)
  assert.match(zero.stdout, /\(ref\/values /)
  assert.match(zero.stdout, /\(FnRef \[\]\)/)
  assert.match(zero.stdout, /\(cont\/T \[\]\)/)
  assemble(compile(zero.stdout))
  validate()
  assert.equal(run('run'), '42')
  checkTrap('empty', /wasm trap: null reference/)
  checkTrap('missing', /wasm trap: null reference/)

  const locals = `(module ${types}
    (func (export "saved") (type $empty) (local $k (ref $two)) (local $bound (ref null $one))
      i32.const 2 i32.const 4 ref.func $digits cont.new $two local.set $k
      local.get $k cont.bind $two $one local.tee $bound drop local.get $bound resume $one)
    (func (export "branch") (type $empty) (local $k (ref $two))
      ref.func $digits cont.new $two local.set $k
      i32.const 4 i32.const 2
      block (result (ref $two)) local.get $k end resume $two)
    (type $same (cont $binary))
    (func (export "present") (type $empty) (local $k (ref null $two))
      ref.func $digits cont.new $two local.set $k
      i32.const 4 i32.const 2
      block (result (ref $two))
        ref.null $same br_on_non_null 0
        local.get $k br_on_non_null 0 unreachable
      end resume $two)
    (func (export "choice") (type $empty) (local $k (ref $two))
      ref.func $digits cont.new $two local.set $k
      i32.const 4 i32.const 2 local.get $k ref.null $two i32.const 1
      select (result (ref null $two)) resume $two)
    (func (export "alias") (type $empty) (local $k (ref $two)) (local $other (ref $two))
      ref.func $digits cont.new $two local.tee $k local.set $other
      i32.const 4 i32.const 2 local.get $k resume $two drop
      i32.const 1 i32.const 2 local.get $other resume $two)
    (func (export "default") (type $empty) (local (ref null $zero))
      local.get 0 ref.is_null)
    (func (export "unset") (type $empty) (local (ref null $zero))
      local.get 0 resume $zero)
    (func (export "reset") (type $empty) (local (ref null $zero))
      ref.null $zero local.set 0 local.get 0 resume $zero)
    (func (export "directnull") (type $empty)
      ref.null nocont resume $zero))`
  function checkLocals() {
    validate()
    for (const name of ['saved', 'branch', 'present', 'choice']) assert.equal(run(name), '42')
    assert.equal(run('default'), '1')
    checkTrap('alias', /continuation already consumed/)
    for (const name of ['unset', 'reset', 'directnull']) checkTrap(name, /wasm trap: null reference/)
  }
  assemble(locals)
  checkLocals()
  const recovered = reverse()
  assert.equal(recovered.status, 0, recovered.stderr)
  assert.match(recovered.stdout, /\(ref\/null \(cont\/T i32\/T\)\)/)
  assert.doesNotMatch(recovered.stdout, /array\/literal/)
  assemble(compile(recovered.stdout))
  checkLocals()

  const helpers = `(module ${types}
    (func $pass (param (ref $two)) (result (ref $two)) local.get 0)
    (func $maybe (param (ref null $two)) (result (ref null $two)) local.get 0)
    (func $apply (param (ref null $two)) (result i32)
      i32.const 4 i32.const 2 local.get 0 resume $two)
    (func (export "via") (type $empty)
      ref.func $digits cont.new $two call $pass call $maybe call $apply)
    (func (export "absent") (type $empty)
      ref.null $two call $maybe call $apply)
    (func (export "reuse") (type $empty) (local $saved (ref $two))
      ref.func $digits cont.new $two local.tee $saved call $pass call $apply drop
      local.get $saved call $apply))`
  function checkHelpers() {
    validate()
    assert.equal(run('via'), '42')
    checkTrap('absent', /wasm trap: null reference/)
    checkTrap('reuse', /continuation already consumed/)
  }
  assemble(helpers)
  checkHelpers()
  for (const names of [['via', 'absent', 'reuse'], []]) {
    assemble(helpers)
    const result = reverse(...names)
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
    checkHelpers()
  }

  // Cross-link in both directions so matching mistakes in the recovered import and export signatures cannot cancel each other out.
  const signature = `(type $fn (func (param i32) (result i32))) (type $k (cont $fn))`
  const pass = '(param (ref $k)) (result (ref null $k))'
  const provider = `(module ${signature} (func (export "pass") ${pass} local.get 0))`
  const client = `(module ${signature}
    (import "host" "pass" (func $pass ${pass}))
    (func $id (type $fn) local.get 0) (elem declare func $id)
    (func (export "run") (result i32)
      i32.const 42 ref.func $id cont.new $k call $pass resume $k))`
  function crossLink(provider, name, client, checkExtra) {
    const hosts = [path + '.original.wasm', path + '.rebuilt.wasm']
    assemble(provider)
    validate()
    copyFileSync(path, hosts[0])
    const host = reverse(name)
    assert.equal(host.status, 0, host.stderr)
    assemble(compile(host.stdout))
    validate()
    copyFileSync(path, hosts[1])
    function checkClient() {
      validate()
      for (const file of hosts) {
        assert.equal(run('run', '--preload', 'host=' + file), '42')
        checkExtra?.(file)
      }
    }
    assemble(client)
    checkClient()
    const consumer = reverse()
    assert.equal(consumer.status, 0, consumer.stderr)
    assemble(compile(consumer.stdout))
    checkClient()
  }
  crossLink(provider, 'pass', client)
  crossLink(`(module ${signature}
    (global (export "slot") (mut (ref null $k)) (ref.null $k)))`, 'slot',
    `(module ${signature}
    (import "host" "slot" (global $slot (mut (ref null $k))))
    (func $id (type $fn) local.get 0) (elem declare func $id)
    (func (export "run") (result i32)
      ref.func $id cont.new $k global.set $slot
      i32.const 42 global.get $slot resume $k))`)

  // The final continuation takes an open callback and accepts its declared subtype.
  const namedTask = `(type $input (func))
    (type $step (sub (func (param (ref $input)) (result i32))))
    (type $work (sub final $step (func (param (ref func)) (result i32))))
    (type $task (cont $step))`
  crossLink(`(module ${namedTask}
    (func $answer (type $work) i32.const 42) (elem declare func $answer)
    (func (export "make") (result (ref $task)) ref.func $answer cont.new $task))`, 'make',
    `(module ${namedTask}
      (import "host" "make" (func $make (result (ref $task))))
      (func $arg (type $input)) (elem declare func $arg)
      (func (export "run") (result i32) ref.func $arg call $make resume $task))`)

  // Extending a callback alone cannot widen an existing continuation.
  assemble(`(module ${namedTask} (type $other (cont $work))
    (func (export "run") (param (ref $other)) (result (ref $task)) local.get 0))`)
  assert.deepEqual(reverse('run'), {status: 1, stdout: '', stderr: 'unsupported operand type at instruction 1\n'})

  // Even an array of continuations must retain the hidden record in the callback's parent.
  assemble(`(module (type $cell (struct (field i32)))
    (type $step (sub (func (param (ref $cell)))))
    (type $work (sub final $step (func (param anyref))))
    (type $task (cont $work)) (type $queue (array (mut (ref null $task))))
    (import "host" "run" (func $run (param (ref $queue)))) (export "run" (func $run)))`)
  validate()
  assert.deepEqual(reverse('run'), {status: 1, stdout: '',
    stderr: 'unsupported function signature or mismatched tail call results\n'})

  // The client's duplicate root must accept the host's child through both parent links.
  const hierarchy = `${namedTask}
    (type $parent (sub (cont $step)))
    (type $mid (sub $parent (cont $work)))
    (type $child (sub final $mid (cont $work)))`
  crossLink(`(module ${hierarchy}
    (func $answer (type $work) i32.const 42) (elem declare func $answer)
    (func (export "create") (result (ref $child)) ref.func $answer cont.new $child))`, 'create',
    `(module ${hierarchy} (type $alias (sub (cont $step)))
      (import "host" "create" (func $create (result (ref $child))))
      (func $arg (type $input)) (elem declare func $arg)
      (func (export "run") (result i32)
        ref.func $arg call $create resume $alias))`)

  // An exported record exposes both a stored child and its otherwise private ancestors.
  assemble(`(module ${hierarchy} (type $box (struct (field (ref null $child))))
    (func (export "run") (param (ref $box))))`)
  validate()
  const box = reverse('run')
  assert.equal(box.status, 0, box.stderr)
  assert.equal(box.stdout.match(/\(cont\/type /g)?.length, 3)
  assemble(compile(box.stdout))
  validate()

  // Reject a final parent, a non-continuation parent and a cycle.
  for (const declarations of [
    '(type $f (func)) (type $base (cont $f)) (type $bad (sub final $base (cont $f)))',
    '(type $f (sub (func))) (type $bad (sub final $f (cont $f)))',
    '(type $f (func)) (type $bad (sub $bad (cont $f)))',
  ]) {
    assemble(`(module ${declarations} (func (export "run") (param (ref $bad))))`)
    assert.equal(spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path]).status, 1)
    assert.deepEqual(reverse('run'), {status: 1, stdout: '',
      stderr: 'unsupported function signature or mismatched tail call results\n'})
  }

  // The producer and consumer must agree on the reverse order and both open flags.
  const recursive = `(rec (type $task (sub (cont $step)))
    (type $step (sub (func (param (ref null $task)) (result i32)))))`
  crossLink(`(module ${recursive} (func (export "answer") (type $step) i32.const 42))`, 'answer',
    `(module ${recursive}
      (import "host" "answer" (func $answer (type $step)))
      (elem declare func $answer)
      (func (export "run") (result i32)
        ref.null $task ref.func $answer cont.new $task resume $task))`)

  // A sibling unused by the function still contributes to the continuation's group identity.
  const paddedTasks = '(rec (type $f (func (param (ref null $k)))) (type $k (cont $f)) (type (func)))'
  crossLink(`(module ${paddedTasks}
    (func (export "receive") (param (ref $k)) ref.null $k local.get 0 resume $k))`, 'receive',
    `(module ${paddedTasks}
      (import "host" "receive" (func $receive (param (ref $k))))
      (global $answer (mut i32) i32.const 0)
      (func $work (type $f) i32.const 42 global.set $answer)
      (elem declare func $work)
      (func (export "run") (result i32)
        ref.func $work cont.new $k call $receive global.get $answer))`)

  // The provider binds across two equivalent groups while the client uses a single group.
  const boundTasks = `(rec (type $bound (func (result (ref null $task))))
    (type $step (func (param i32) (result (ref null $task))))
    (type $task (cont $step)))`
  crossLink(`(module ${boundTasks} (type $done (cont $bound))
    (rec (type $aliasBound (func (result (ref null $aliasTask))))
      (type $aliasStep (func (param i32) (result (ref null $aliasTask))))
      (type $aliasTask (cont $aliasStep)))
    (type $start (cont $aliasStep))
    (func (export "bind") (param (ref $start)) (result (ref $done))
      i32.const 41 local.get 0 cont.bind $start $done))`, 'bind',
    `(module ${boundTasks}
      (type $done (cont $bound)) (type $start (cont $step))
      (import "host" "bind" (func $bind (param (ref $start)) (result (ref $done))))
      (global $visits (mut i32) i32.const 0)
      (func $work (type $step) local.get 0 global.set $visits ref.null $task)
      (elem declare func $work)
      (func (export "run") (result i32)
        ref.func $work cont.new $start call $bind resume $done
        ref.is_null global.get $visits i32.add))`)

  // The bound continuation widens the freshly created child before the client resumes it.
  const recursiveTypes = `(rec
    (type $parent (sub (func (result (ref null $base)))))
    (type $child (sub $parent (func (result (ref null $task)))))
    (type $work (sub (func (param i32) (result (ref null $task)))))
    (type $base (sub (cont $parent)))
    (type $task (sub $base (cont $child))))
    (type $start (cont $work)) (type $finish (cont $parent))`
  crossLink(`(module ${recursiveTypes}
    (func (export "bind") (param (ref $start)) (result (ref $finish))
      i32.const 40 local.get 0 cont.bind $start $finish))`, 'bind',
    `(module ${recursiveTypes}
      (import "host" "bind" (func $bind (param (ref $start)) (result (ref $finish))))
      (global $total (mut i32) i32.const 0)
      (func $add (type $child)
        global.get $total i32.const 1 i32.add global.set $total ref.null $task)
      (func $make (type $work)
        local.get 0 global.set $total ref.func $add cont.new $task)
      (elem declare func $add $make)
      (func (export "run") (result i32)
        ref.func $make cont.new $start call $bind resume $finish resume $base
        ref.is_null global.get $total i32.add))`)

  // A hidden dependency of an unused sibling also hides the child's own tag signature.
  const hiddenTag = recursiveTypes.replace('(rec', '(rec (type (func (param (ref $cell))))')
  assemble(`(module (type $cell (struct (field i32))) ${hiddenTag}
    (import "host" "notify" (tag $notify (type $child))) (export "run" (tag $notify)))`)
  validate()
  assert.deepEqual(reverse('run'), {status: 1, stdout: '', stderr: 'unsupported Wasm tag at index 0\n'})

  // A parent must already be a checked continuation inside this group.
  for (const parent of ['$task', '$finish', '100']) {
    const bad = recursiveTypes.replace('(sub (cont $parent))', `(sub ${parent} (cont $parent))`)
    assemble(`(module ${bad} (func (export "run") (param (ref $task))))`)
    assert.equal(spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path]).status, 1)
    assert.deepEqual(reverse('run'), {status: 1, stdout: '',
      stderr: 'unsupported function signature or mismatched tail call results\n'})
  }

  // The same expansion bound applies to a group of ordinary functions.
  assemble(`(module (rec (type $entry (func)) ${'(type (func)) '.repeat(4096)})
    (func (export "run") (param (ref $entry))))`)
  validate()
  assert.deepEqual(reverse('run'), {status: 1, stdout: '',
    stderr: 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots\n'})

  // A shared callback does not erase the continuation parent depth.
  for (const depth of [16, 17]) {
    const family = Array.from({length: depth}, (_, i) =>
      `(type $k${i} (sub ${i ? '$k' + (i - 1) : ''} (cont $step)))`)
    const inputs = family.map((_, i) => `(ref null $k${i})`)
    assemble(`(module
      (rec (type $step (func (param ${inputs.join(' ')}))) ${family.join(' ')})
      (func (export "run") (param (ref $k${depth - 1}))))`)
    validate()
    const result = reverse('run')
    if (depth === 16) {
      assert.equal(result.status, 0, result.stderr)
      assemble(compile(result.stdout))
      validate()
    } else {
      assert.deepEqual(result, {status: 1, stdout: '',
        stderr: 'callback nesting exceeds the recovery limit of 16 signatures\n'})
    }
  }

  // A private record inside the callback still prevents an import through its continuation.
  assemble(`(module (type $cell (struct (field i32)))
    (rec (type $work (func (param (ref null $k)) (result (ref $cell)))) (type $k (cont $work)))
    (import "host" "receive" (func $receive (param (ref $k)))) (export "run" (func $receive)))`)
  validate()
  assert.deepEqual(reverse('run'), {status: 1, stdout: '',
    stderr: 'unsupported function signature or mismatched tail call results\n'})

  // An unused sibling can make the whole group unstable at a tag boundary.
  assemble(`(module
    (type $cell (struct (field i32)))
    (rec (type $unused (func (param (ref $cell))))
      (type $work (func (param (ref null $job)))) (type $job (cont $work)))
    (type $outer (cont $work))
    (tag (export "notify") (param (ref $outer))))`)
  validate()
  assert.deepEqual(reverse('notify'), {status: 1, stdout: '', stderr: 'unsupported Wasm tag at index 0\n'})

  // A callback field can mention a continuation whose callback follows it in the binary.
  assemble(`(module ${recursive}
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param (ref $node) (ref $task)))))
    (func (export "run") (param (ref $node))))`)
  validate()
  const nestedTask = reverse('run')
  assert.equal(nestedTask.status, 0, nestedTask.stderr)
  assemble(compile(nestedTask.stdout))
  validate()

  // Send a fresh job to the handler and return it to the suspended worker as a nullable reply.
  const jobs = '(type $work (func (result i32))) (type $job (cont $work))'
  const spawnTag = '(param (ref $job)) (result (ref null $job))'
  crossLink(`(module ${jobs} (tag (export "spawn") ${spawnTag}))`, 'spawn',
    `(module ${jobs}
      (type $same (cont $work))
      (type $reply (func (param (ref null $job)) (result i32)))
      (type $saved (cont $reply))
      (import "host" "spawn" (tag $spawn ${spawnTag}))
      (func $answer (type $work) i32.const 40)
      (func $start (type $work)
        ref.func $answer cont.new $same suspend $spawn resume $job i32.const 2 i32.add)
      (elem declare func $start $answer)
      (func (export "run") (type $work)
        block $send (result (ref $job) (ref $saved))
          ref.func $start cont.new $job resume $job (on $spawn $send) return
        end
        resume $saved))`)

  const queryTypes = `(rec (type (func (param i32) (result i32)))
    (type $query (func (param i32) (result i32))))`
  crossLink(`(module ${queryTypes} (tag (export "ask") (type $query)))`, 'ask',
    `(module ${queryTypes}
      (type $work (func (result i32))) (type $job (cont $work))
      (type $reply (func (param i32) (result i32))) (type $rest (cont $reply))
      (import "host" "ask" (tag $ask (type $query)))
      (func $worker (type $work) i32.const 41 suspend $ask) (elem declare func $worker)
      (func (export "run") (result i32) (local $k (ref null $rest))
        block $answer (result i32 (ref $rest))
          ref.func $worker cont.new $job resume $job (on $ask $answer) return
        end
        local.set $k i32.const 1 i32.add local.get $k resume $rest))`)

  // A sibling in the recursion group changes the tag type even with the same job signature.
  assemble(`(module
    (type $work (func (result i32)))
    (rec (type $job (cont $work)) (type (func)))
    (import "host" "spawn" (tag $spawn ${spawnTag})))`)
  validate()
  assert.deepEqual(reverse(), {status: 1, stdout: '', stderr: 'unsupported Wasm tag at index 0\n'})

  // The selected slot depends on an immutable global and reaches the record only through its signature.
  const pointTypes = `
    (type $point (struct (field i32)))
    (type $step (func (param (ref $point)) (result i32)))
    (type $k (cont $step))`
  crossLink(`(module ${pointTypes}
    (global $absent (ref null $k) (ref.null $k))
    (global (export "slot") (mut (ref null $k)) (global.get $absent)))`, 'slot',
    `(module ${pointTypes}
    (import "host" "slot" (global $slot (mut (ref null $k))))
    (func $read (type $step) local.get 0 struct.get $point 0)
    (elem declare func $read)
    (func (export "run") (result i32)
      global.get $slot ref.is_null
      ref.func $read cont.new $k global.set $slot
      i32.const 41 struct.new $point global.get $slot resume $k i32.add))`)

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

  // Equal arity does not make a different record layout compatible.
  const otherPoint = `
    (type $other (struct (field i64)))
    (type $otherStep (func (param (ref $other)) (result i32)))
    (type $otherK (cont $otherStep))`
  for (const [declaration, index] of [
    ['(global (export "bad") (ref $k) (ref.null $k))', 0],
    ['(global (export "bad") (ref null $k) (ref.null $otherK))', 0],
    ['(global (ref null $otherK) (ref.null $otherK)) (global (export "bad") (ref null $k) (global.get 0))', 1],
  ]) {
    assemble(`(module ${pointTypes} ${otherPoint} ${declaration})`)
    for (const names of [[], ['bad']]) {
      assert.deepEqual(reverse(...names), {status: 1, stdout: '',
        stderr: 'unsupported global type at index ' + index + '\n'}, declaration)
    }
  }

  const callbackTypes = `${signature}
    (type $cb (func (param (ref null $k)) (result (ref null $k))))`
  const invoke = '(param (ref $cb) (ref null $k)) (result (ref null $k))'
  const invokeHost = `(module ${callbackTypes}
    (func (export "invoke") ${invoke}
      local.get 1 local.get 0 call_ref $cb))`
  const invokeClient = `(module ${callbackTypes}
    (import "host" "invoke" (func $invoke ${invoke}))
    (func $id (type $fn) local.get 0)
    (global $calls (mut i32) (i32.const 0))
    (func $keep (type $cb)
      global.get $calls i32.const 1 i32.add global.set $calls local.get 0)
    (elem declare func $id $keep)
    (func (export "run") (result i32)
      i32.const 41 ref.func $keep ref.func $id cont.new $k call $invoke resume $k
      global.get $calls i32.add)
    (func (export "absent") (result i32)
      i32.const 42 ref.func $keep ref.null $k call $invoke resume $k)
    (func (export "reuse") (result i32) (local $saved (ref $k))
      i32.const 42 ref.func $keep ref.func $id cont.new $k local.tee $saved call $invoke resume $k drop
      i32.const 1 local.get $saved resume $k))`
  crossLink(invokeHost, 'invoke', invokeClient, file => {
    checkTrap('absent', /wasm trap: null reference/, '--preload', 'host=' + file)
    checkTrap('reuse', /continuation already consumed/, '--preload', 'host=' + file)
  })

  // An imported callback global can use an equivalent continuation at another index.
  // The target of call_ref names the original signature.
  crossLink(`(module ${callbackTypes}
    (func $keep (type $cb) local.get 0)
    (global $seed (ref $cb) (ref.func $keep))
    (global (export "callback") (ref $cb) (global.get $seed)))`, 'callback',
    `(module ${callbackTypes}
    (type $alias (cont $fn))
    (type $equivalent (func (param (ref null $alias)) (result (ref null $alias))))
    (import "host" "callback" (global $callback (ref $equivalent)))
    (func $id (type $fn) local.get 0) (elem declare func $id)
    (func (export "run") (result i32)
      i32.const 42 ref.func $id cont.new $k global.get $callback call_ref $cb resume $k))`)

  // Matching outer arity is insufficient.
  // The continuation signature and its nullability have to agree independently in both positions.
  for (const shape of [
    '(param (ref null $wideK)) (result (ref null $k))',
    '(param (ref null $k)) (result (ref null $wideK))',
    '(param (ref $k)) (result (ref null $k))',
    '(param (ref null $k)) (result (ref $k))',
  ]) {
    assemble(`(module ${callbackTypes}
      (type $wide (func (param i64) (result i32))) (type $wideK (cont $wide))
      (type $actual (func ${shape}))
      (func (export "bad") (param (ref $actual) (ref null $k)) (result (ref null $k))
        local.get 1 local.get 0 call_ref $cb))`)
    const invalid = spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path], {encoding: 'utf8'})
    assert.equal(invalid.status, 1, shape)
    assert.match(invalid.stderr, /type mismatch/)
    assert.deepEqual(reverse(), {status: 1, stdout: '', stderr: 'unsupported operand type at instruction 2\n'}, shape)
  }

  // The nested callback resumes a continuation that passes through a second continuation.
  const deepTypes = `${callbackTypes}
    (type $deep (cont $cb))
    (type $nested (func (param (ref $deep)) (result i32)))`
  const deepArgs = '(param (ref $nested) (ref $deep)) (result i32)'
  crossLink(`(module ${deepTypes}
    (func (export "apply") ${deepArgs}
      local.get 1 local.get 0 call_ref $nested))`, 'apply',
    `(module ${deepTypes}
    (import "host" "apply" (func $apply ${deepArgs}))
    (func $id (type $fn) local.get 0)
    (func $keep (type $cb) local.get 0)
    (func $both (type $nested)
      i32.const 42 ref.func $id cont.new $k local.get 0 resume $deep resume $k)
    (elem declare func $id $keep $both)
    (func (export "run") (result i32)
      ref.func $both ref.func $keep cont.new $deep call $apply))`)

  // Alternate function and continuation references down a single chain.
  // Each continuation uses the level of its underlying function.
  function mixed(depth) {
    const layers = Array.from({length: depth - 1}, (_, i) =>
      `(type $k${i} (cont $f${i})) (type $f${i + 1} (func (param (ref null $${i % 2 ? 'f' : 'k'}${i}))))`)
    assemble(`(module (type $f0 (func (result i32))) ${layers.join(' ')}
      (func (export "pass") (param (ref null $f${depth - 1})) (result (ref null $f${depth - 1})) local.get 0))`)
    validate()
    return reverse()
  }
  const limit = mixed(16)
  assert.equal(limit.status, 0, limit.stderr)
  assert.equal(limit.stdout.match(/cont\/T /g)?.length, 16)
  assemble(compile(limit.stdout))
  validate()
  assert.deepEqual(mixed(17), {status: 1, stdout: '',
    stderr: 'callback nesting exceeds the recovery limit of 16 signatures\n'})

  // The parent chain consumes the same nesting allowance even when all callbacks are equal.
  for (const depth of [16, 17]) {
    const chain = Array.from({length: depth}, (_, i) =>
      `(type $k${i} (sub ${i ? '$k' + (i - 1) : ''} (cont $f)))`)
    assemble(`(module (type $f (func)) ${chain.join(' ')}
      (func (export "run") (param (ref $k${depth - 1}))))`)
    validate()
    const result = reverse('run')
    if (depth === 16) {
      assert.equal(result.status, 0, result.stderr)
      assemble(compile(result.stdout))
      validate()
    } else {
      assert.deepEqual(result, {status: 1, stdout: '',
        stderr: 'callback nesting exceeds the recovery limit of 16 signatures\n'})
    }
  }

  // Each member charges the shared signature, including a cached reference through its sibling.
  for (const extra of ['', '(ref $k)', '(ref $f)']) {
    assemble(`(module
      (rec (type $f (func (param ${'i32 '.repeat(510)}(ref null $k)))) (type $k (cont $f)))
      (func (export "wide") (param ${'(ref $f) (ref $k) '.repeat(4)}${extra})))`)
    validate()
    const result = reverse('wide')
    if (extra) {
      assert.deepEqual(result, {status: 1, stdout: '',
        stderr: 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots\n'})
    } else {
      assert.equal(result.status, 0, result.stderr)
      assemble(compile(result.stdout))
      validate()
    }
  }

  // Callback and continuation parameters share the same size budget.
  assemble(`(module
    (type $f (func (param ${'i32 '.repeat(511)})))
    (type $k (cont $f))
    (func (export "wide") (param ${'(ref $f) (ref $k) '.repeat(4)}(ref $k))))`)
  validate()
  assert.deepEqual(reverse('wide'), {status: 1, stdout: '',
    stderr: 'callback expansion exceeds the recovery limit of 4096 signature nodes and slots\n'})

  // The mutable global must link at the declared parent type even with a child-typed initializer.
  const storedJob = `(type $step (func (result i32)))
    (type $base (sub (cont $step)))
    (type $child (sub final $base (cont $step)))`
  crossLink(`(module ${storedJob}
    (global (export "slot") (mut (ref null $base)) ref.null $child))`, 'slot',
    `(module ${storedJob}
      (import "host" "slot" (global $slot (mut (ref null $base))))
      (table 1 (ref null $base) (ref.null $child))
      (func $work (type $step) i32.const 42) (elem declare func $work)
      (func (export "run") (result i32)
        global.get $slot ref.is_null i32.const 0 table.get 0 ref.is_null i32.and
        if (result i32)
          ref.func $work cont.new $child global.set $slot
          global.get $slot resume $base
        else i32.const 0 end))`)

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

  const globals = `(module ${types}
    (global $initial (ref null $two) (ref.null nocont))
    (global $slot (export "slot") (mut (ref null $two)) (global.get $initial))
    (func $save ref.func $digits cont.new $two global.set $slot)
    (func $load (result (ref null $two)) global.get $slot)
    (func (export "before") (type $empty)
      i32.const 4 i32.const 2 call $load resume $two)
    (func (export "after") (type $empty)
      call $save i32.const 4 i32.const 2 call $load resume $two)
    (func (export "overwrite") (type $empty)
      call $save i32.const 4 i32.const 2 global.get $slot
      ref.null $two global.set $slot resume $two)
    (func (export "again") (type $empty)
      call $save i32.const 4 i32.const 2 call $load resume $two drop
      i32.const 1 i32.const 2 global.get $slot resume $two))`
  function checkGlobals() {
    validate()
    checkTrap('before', /wasm trap: null reference/)
    assert.equal(run('after'), '42')
    assert.equal(run('overwrite'), '42')
    checkTrap('again', /continuation already consumed/)
  }
  assemble(globals)
  checkGlobals()
  for (const names of [['before', 'after', 'overwrite', 'again'], []]) {
    assemble(globals)
    const result = reverse(...names)
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
    checkGlobals()
  }

  for (const [decl, index] of [
    ['(global (export "bad") (ref $two) (ref.null $two))', 0],
    ['(global (export "bad") (ref null $two) (ref.null $binary))', 0],
    ['(global (export "bad") (ref null $two) (ref.null $one))', 0],
    ['(global (export "bad") (ref null $two) (ref.func $digits))', 0],
    ['(global (export "bad") (ref null $two) (global.get 0))', 0],
    ['(global (mut (ref null $two)) (ref.null $two)) (global (export "bad") (ref null $two) (global.get 0))', 1],
  ]) {
    assemble(`(module ${types} ${decl})`)
    for (const names of [['bad'], []]) {
      assert.deepEqual(reverse(...names), {status: 1, stdout: '',
        stderr: 'unsupported global type at index ' + index + '\n'}, decl)
    }
  }
  for (const [decl, body, error] of [
    ['(ref null $two)', 'ref.null $two global.set 0', 'cannot write an immutable global'],
    ['(mut (ref null $two))', 'ref.null $one global.set 0', 'unsupported operand type at instruction 1'],
  ]) {
    assemble(`(module ${types} (global ${decl} (ref.null $two))
      (func (export "bad") (type $empty) ${body} i32.const 0))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'})
  }

  // A continuation consumed inside its defining block needs no mutable storage.
  assemble(`(module ${types}
    (func (export "scoped") (type $empty) (local $k (ref null $two))
      block (result i32)
        ref.func $digits cont.new $two local.set $k
        i32.const 4 i32.const 2 local.get $k resume $two
      end))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('scoped'), '42')
    if (round === 2) break
    const scoped = reverse('scoped')
    assert.equal(scoped.status, 0, scoped.stderr)
    assert.doesNotMatch(scoped.stdout, /array\/literal/)
    assemble(compile(scoped.stdout))
  }

  // A write that outlives its arm still needs a cell.
  assemble(`(module ${types}
    (func (export "nested") (type $empty) (local $k (ref null $two))
      i32.const 1 if ref.func $digits cont.new $two local.set $k end
      i32.const 4 i32.const 2 local.get $k resume $two))`)
  for (let round = 0; round <= 2; round++) {
    validate()
    assert.equal(run('nested'), '42')
    if (round === 2) break
    const nested = reverse('nested')
    assert.equal(nested.status, 0, nested.stderr)
    assert.match(nested.stdout, /array\/literal \(Nullable \(cont\/T /)
    const rebuilt = compile(nested.stdout)
    assert.doesNotMatch(inspect(rebuilt), /\(array\s|\barray\./)
    assemble(rebuilt)
  }

  // Keep the handler independent of the reader.
  // It consumes payloads in stack order and supplies a reply to the captured continuation.
  const protocol = path + '.protocol.wasm'
  assemble('(module (tag (export "pause")))')
  validate()
  copyFileSync(path, protocol)
  const worker = `(module
    (import "protocol" "pause" (tag $pause))
    (export "pause" (tag $pause))
    (tag $ask (export "ask") (param i32 i64) (result i64))
    (global $counter (mut i32) (i32.const 0))
    (func $next (result i32)
      global.get $counter i32.const 1 i32.add global.set $counter global.get $counter)
    (func (export "work") (result i32)
      call $next i32.const 4 i32.mul
      call $next i32.const 1 i32.sub i64.extend_i32_s
      suspend $ask i32.wrap_i64 i32.const 1 i32.add)
    (func (export "wait") (result i32) suspend $pause i32.const 41)
    (func (export "discard") (result i32)
      i32.const 4 i64.const 1 suspend $ask drop i32.const 0))`
  const handler = `(module
    (type $start (func (result i32)))
    (type $reply (func (param i64) (result i32)))
    (type $k (cont $start)) (type $r (cont $reply))
    (import "worker" "ask" (tag $ask (param i32 i64) (result i64)))
    (import "worker" "pause" (tag $pause))
    (import "worker" "work" (func $work (type $start)))
    (import "worker" "wait" (func $wait (type $start)))
    (elem declare func $work $wait)
    (func (export "answer") (result i32) (local $rest (ref $r)) (local $last i64)
      block $caught (result i32 i64 (ref $r))
        ref.func $work cont.new $k resume $k (on $ask $caught) return
      end
      local.set $rest local.set $last i64.extend_i32_s i64.const 10 i64.mul
      local.get $last i64.add local.get $rest resume $r)
    (func (export "continue") (result i32)
      block $caught (result (ref $k))
        ref.func $wait cont.new $k resume $k (on $pause $caught) return
      end
      resume $k i32.const 1 i32.add))`
  function checkWorker() {
    validate()
    for (const name of ['wait', 'discard']) {
      checkTrap(name, /wasm trap: unhandled tag/, '--preload', 'protocol=' + protocol)
    }
    const file = path + '.worker.wasm'
    copyFileSync(path, file)
    assemble(handler)
    validate()
    for (const name of ['answer', 'continue']) {
      assert.equal(run(name, '--preload', 'protocol=' + protocol, '--preload', 'worker=' + file), '42')
    }
  }
  assemble(worker)
  checkWorker()
  for (const names of [['work', 'wait', 'discard', 'ask', 'pause'], []]) {
    assemble(worker)
    const result = reverse(...names)
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
    checkWorker()
  }
  assemble(worker)
  const selected = reverse('discard')
  assert.equal(selected.status, 0, selected.stderr)
  assert.doesNotMatch(selected.stdout, /import\/tag/)
  assemble(compile(selected.stdout))
  checkTrap('discard', /wasm trap: unhandled tag/)
  for (const [body, error] of [
    ['suspend 7', 'invalid suspension tag at index 7'],
    ['suspend $ask', 'missing operand at instruction 0'],
    ['i32.const 1 suspend $ask', 'unsupported operand type at instruction 1'],
  ]) {
    assemble(`(module (tag $ask (param i64) (result i32))
      (func (export "bad") (result i32) ${body}))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'})
  }

  // Recover the client independently and run it with the original worker.
  assemble(worker)
  const original = path + '.worker.wasm'
  copyFileSync(path, original)
  for (const names of [['answer'], ['continue'], []]) {
    assemble(handler)
    const resumed = reverse(...names)
    assert.equal(resumed.status, 0, resumed.stderr)
    const wat = compile(resumed.stdout)
    if (!names.includes('continue')) {
      assert.match(inspect(wat), /block (?:\$block\d+|\(type \d+\)) \(result i32 i64 \(ref (?:\$cont)?\d+\)\)/)
      const body = handlersFor(wat)[0]
      assert.ok(body)
      assert.doesNotMatch(body, /struct\.(new|get)/)
    }
    assemble(wat)
    validate()
    for (const name of names.length ? names : ['answer', 'continue']) {
      assert.equal(run(name, '--preload', 'protocol=' + protocol, '--preload', 'worker=' + original), '42')
    }
  }

  // Recover each side independently.
  // The middle reply is discarded.
  const multiWorker = `(module
    (tag $ask (export "ask") (param i32) (result i64 f32 i32))
    (func (export "work") (result i32) (local $last i32)
      i32.const 44 suspend $ask local.set $last drop
      i32.wrap_i64 local.get $last i32.sub))`
  const multiHandler = `(module
    (type $start (func (result i32)))
    (type $reply (func (param i64 f32 i32) (result i32)))
    (type $k (cont $start)) (type $r (cont $reply))
    (import "worker" "ask" (tag $ask (param i32) (result i64 f32 i32)))
    (import "worker" "work" (func $work (type $start)))
    (elem declare func $work)
    (func (export "answer") (result i32) (local $rest (ref $r))
      block $caught (result i32 (ref $r))
        ref.func $work cont.new $k resume $k (on $ask $caught) return
      end
      local.set $rest i64.extend_i32_s f32.const 3 i32.const 2
      local.get $rest resume $r))`
  function multiModule(source, rebuild) {
    assemble(source)
    validate()
    if (rebuild) {
      const result = reverse()
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /\[i64\/T f32\/T i32\/T\]/)
      const wat = compile(result.stdout)
      assert.doesNotMatch(inspect(wat), /struct\.new (?:\$r|\d)/)
      assemble(wat)
      validate()
    }
  }
  for (const rebuilt of [false, true]) {
    multiModule(multiWorker, rebuilt)
    copyFileSync(path, original)
    multiModule(multiHandler, !rebuilt)
    assert.equal(run('answer', '--preload', 'worker=' + original), '42')
  }
  assemble(multiHandler.replace('result i64 f32 i32', 'result i64 f64 i32'))
  assert.deepEqual(reverse('answer'), {
    status: 1, stdout: '', stderr: 'branch values do not match the label at depth 0\n',
  })

  // Narrow the middle reply and widen the middle result of the captured continuation.
  // The payload controls the first reply through the selected branch.
  const typedHandler = (slot, result = '(ref $f)') => `(module
    (type $f (func (result i32)))
    (type $source (func (result i32 ${result} i64)))
    (type $target (func (param i64 (ref $f) i32) (result i32 (ref func) i64)))
    (type $job (cont $source))
    (type $reply (cont $target))
    (tag $ask (param i32) (result i64 (ref func) i32))
    (func $answer (type $f) i32.const 40)
    (func $work (type $source) (local i32) (local (ref $f))
      i32.const 3 suspend $ask local.set 0 ref.cast (ref $f) local.set 1
      i32.wrap_i64 local.get 0 i32.sub local.get 1 i64.const 7)
    (elem declare func $answer $work)
    (func (export "run") (result i32) (local ${slot})
      block $captured (result i32 ${slot})
        ref.func $work cont.new $job resume $job (on $ask $captured) drop drop return
      end
      local.set 0 i64.extend_i32_s ref.func $answer i32.const 1 local.get 0
      resume $reply drop ref.cast (ref $f) call_ref $f i32.add))`
  for (const slot of ['(ref $reply)', '(ref null $reply)']) {
    assemble(typedHandler(slot))
    for (let round = 0; round <= 2; round++) {
      validate()
      assert.equal(run('run'), '42')
      if (round === 2) break
      const source = reverse('run')
      assert.equal(source.status, 0, source.stderr)
      const binder = '[caught0 (caught (cont/T i64/T (FnRef i32/T) i32/T [i32/T non-null-funcref i64/T]))]'
      assert.ok(source.stdout.includes(binder), source.stdout)
      if (round === 0 && slot.includes('null')) assert.match(source.stdout, /\(ref\/nullable caught\)/)
      assemble(compile(source.stdout))
    }
  }

  for (const invalid of [
    typedHandler('(ref $reply)', 'funcref'),
    // Only the last slot holds a fresh continuation.
    // A continuation in the tag payload must keep its declared identity.
    `(module
      (type $f (func))
      (type $k (cont $f))
      (type $wide (func (param (ref func))))
      (type $narrow (func (param (ref $f))))
      (type $in (cont $wide)) (type $out (cont $narrow))
      (tag $ask (param (ref $in)) (result (ref func)))
      (func (export "bad") (param (ref $k))
        block (result (ref $out) (ref $out))
          local.get 0 resume $k (on $ask 0) return
        end drop drop))`,
  ]) {
    assemble(invalid)
    const check = spawnSync('wasm-tools', ['validate', '--features', 'stack-switching', path], {encoding: 'utf8'})
    assert.equal(check.status, 1, check.stderr)
    assert.match(check.stderr, /type mismatch/)
    assert.deepEqual(reverse(), {status: 1, stdout: '', stderr: 'branch values do not match the label at depth 0\n'})
  }

  // The suspension normally expects an i64 reply.
  // An injected exception replaces that reply and is caught inside the suspended computation.
  const suspended = `(local $saved (ref $rest))
    block $paused (result (ref $rest))
      ref.func $work cont.new $k resume $k (on $pause $paused) return
    end local.set $saved`
  const forwarded = `block $got (result (ref exn))
      try_table (catch_all_ref $got) i32.const 40 i64.const 2 throw $failed end
      unreachable
    end local.get $saved resume_throw_ref $rest`
  const tagged = 'i32.const 40 i64.const 2 local.get $saved resume_throw $rest $failed'
  const inject = `(module
    (type $start (func (result i32))) (type $k (cont $start))
    (type $reply (func (param i64) (result i32))) (type $rest (cont $reply))
    (tag $pause (result i64)) (tag $failed (param i32 i64)) (tag $other)
    (tag $again)
    (func $work (type $start)
      block $caught (result i32 i64)
        try_table (catch $failed $caught)
          suspend $pause i32.wrap_i64 return
        end unreachable
      end
      i32.wrap_i64 i32.add suspend $again)
    (elem declare func $work)
    ${[tagged, forwarded].map((operation, i) => `
      (func (export "caught${i}") (type $start) ${suspended}
        block $next (result (ref $k))
          ${operation} (on $again $next) return
        end resume $k)
      (func (export "twice${i}") (type $start) ${suspended}
        block $next (result (ref $k))
          ${operation} (on $again $next) return
        end drop i64.const 0 local.get $saved resume $rest)`).join('')}
    (func (export "escape") (type $start) ${suspended}
      local.get $saved resume_throw $rest $other)
    (func (export "nullExn") (type $start) ${suspended}
      ref.null exn local.get $saved resume_throw_ref $rest))`
  function checkInjection() {
    validate()
    for (const i of [0, 1]) {
      assert.equal(run('caught' + i), '42')
      checkTrap('twice' + i, /continuation already consumed/)
    }
    checkTrap('escape', /thrown Wasm exception/)
    checkTrap('nullExn', /wasm trap: null reference/)
  }
  assemble(inject)
  checkInjection()
  for (const names of [['caught0', 'caught1', 'twice0', 'twice1', 'escape', 'nullExn'], []]) {
    assemble(inject)
    const result = reverse(...names)
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
    checkInjection()
  }
  for (const [body, error] of [
    ['ref.null $k resume_throw $k $fail', 'missing operand at instruction 1'],
    ['i64.const 1 ref.null $k resume_throw $k $fail', 'unsupported operand type at instruction 2'],
    ['ref.null $k resume_throw $k 7', 'invalid exception tag for throw at index 7'],
    ['ref.null $k resume_throw $k $reply', 'invalid exception tag for throw at index 1'],
    ['ref.null $k resume_throw_ref $k', 'missing operand at instruction 1'],
    ['ref.null func ref.null $k resume_throw_ref $k', 'unsupported operand type at instruction 2'],
    ['ref.null exn ref.null $k resume_throw_ref $k (on $fail 3)', 'branch depth exceeds enclosing labels'],
  ]) {
    assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
      (tag $fail (param i32)) (tag $reply (result i32))
      (func (export "bad") (type $fn) ${body}))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'}, body)
  }

  const routes = `(module
    (type $start (func (param i32) (result i32)))
    (type $reply (func (param i64) (result i32)))
    (type $k (cont $start)) (type $r (cont $reply))
    (tag $first (result i64)) (tag $second (result i64))
    (func $work (type $start)
      local.get 0 i32.eqz if i32.const 7 return end
      local.get 0 i32.const 1 i32.eq
      if (result i64) suspend $first else suspend $second end
      i32.wrap_i64 i32.const 1 i32.add)
    (elem declare func $work)
    (func $dispatch (type $start)
      i64.const 41
      block $outer (result (ref $r))
        i64.const 20
        block $inner (result (ref $r))
          local.get 0 ref.func $work cont.new $k
          resume $k (on $first $inner) (on $second $outer) (on $first $outer) return
        end
        resume $r return
      end
      resume $r)
    (func (export "plain") (result i32) i32.const 0 call $dispatch)
    (func (export "inner") (result i32) i32.const 1 call $dispatch)
    (func (export "outer") (result i32) i32.const 2 call $dispatch))`
  function checkRoutes() {
    validate()
    assert.equal(run('plain'), '7')
    assert.equal(run('inner'), '21')
    assert.equal(run('outer'), '42')
  }
  assemble(routes)
  checkRoutes()
  const routed = reverse()
  assert.equal(routed.status, 0, routed.stderr)
  assemble(compile(routed.stdout))
  checkRoutes()

  // The handler transfers both values through a native multi-result block.
  assemble(`(module
    (type $start (func (result i32)))
    (type $reply (func (param i64) (result i32)))
    (type $k (cont $start)) (type $r (cont $reply))
    (tag $ask (param i32) (result i64))
    (func $work (type $start)
      i32.const 40 suspend $ask i32.wrap_i64 i32.const 1 i32.add)
    (elem declare func $work)
    (func (export "answer") (result i32) (local $rest (ref $r))
      block $caught (result i32 (ref $r))
        ref.func $work cont.new $k resume $k (on $ask $caught) return
      end
      local.set $rest i64.extend_i32_s i64.const 1 i64.add
      local.get $rest resume $r)
    (func (export "twice") (result i32) (local $rest (ref $r))
      block $caught (result i32 (ref $r))
        ref.func $work cont.new $k resume $k (on $ask $caught) return
      end
      local.set $rest i64.extend_i32_s local.get $rest resume $r drop
      i64.const 0 local.get $rest resume $r))`)
  validate()
  assert.equal(run('answer'), '42')
  checkTrap('twice', /continuation already consumed/)
  const payload = reverse('answer', 'twice')
  assert.equal(payload.status, 0, payload.stderr)
  const code = compile(payload.stdout)
  assert.match(inspect(code), /block (?:\$block\d+|\(type \d+\)) \(result i32 \(ref (?:\$cont)?\d+\)\)/)
  const handlers = handlersFor(code)
  assert.equal(handlers.length, 2)
  for (const body of handlers) assert.doesNotMatch(body, /struct\.(new|get)/)
  assemble(code)
  validate()
  assert.equal(run('answer'), '42')
  checkTrap('twice', /continuation already consumed/)

  assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
    (tag $t (result i32))
    (func $s (type $fn) i32.const 42) (elem declare func $s)
    (func (export "run") (result i32) ref.func $s cont.new $k resume $k (on $t switch)))`)
  validate()
  assert.equal(run('run'), '42')
  const switching = reverse('run')
  assert.equal(switching.status, 0, switching.stderr)
  assert.match(switching.stdout, /:switch/)
  const switched = compile(switching.stdout)
  assert.doesNotMatch(inspect(switched), /\bblock\b/)
  assemble(switched)
  validate()
  assert.equal(run('run'), '42')

  // The peer either finishes directly or resumes the stack that switched to it.
  // The tag describes the final result, while the outgoing parameters type the replies.
  const handoff = (params, send, receive, ref = 'ref') => `(module
    (type $base (func (result i32))) (type $start (cont $base))
    (type $reply (func ${params} (result i32))) (type $back (cont $reply))
    (type $peer (func (param i64 i32 (${ref} $back)) (result i32))) (type $target (cont $peer))
    (tag $move (result i32))
    (func $peer-fn (type $peer) ${send})
    (func $work (type $base)
      i64.const 40 i32.const 2 ref.func $peer-fn cont.new $target switch $target $move
      ${receive})
    (elem declare func $peer-fn $work)
    (func (export "run") (type $base)
      ref.func $work cont.new $start resume $start (on $move switch)))`
  for (const input of [
    // A switch with no reply still transfers control.
    // Pass the target in a parameter so no other instruction in the relay needs a binding.
    `(module
      (type $entry (func (result i32)))
      (type $back (cont $entry))
      (type $step (func (param (ref $back)) (result i32)))
      (type $target (cont $step))
      (tag $move (result i32))
      (func $done (type $step) i32.const 42)
      (func $relay (param (ref $target)) (result i32)
        local.get 0 switch $target $move i32.const -1)
      (func $begin (type $entry) ref.func $done cont.new $target call $relay)
      (elem declare func $begin $done)
      (func (export "run") (result i32)
        ref.func $begin cont.new $back resume $back (on $move switch)))`,
    handoff('', 'local.get 0 i32.wrap_i64 local.get 1 i32.add', 'unreachable'),
    handoff('', 'local.get 2 resume $back', 'i32.const 42', 'ref null'),
    handoff('(param i64)', 'local.get 0 local.get 2 resume $back', 'i32.wrap_i64 i32.const 2 i32.add'),
    handoff('(param i32 i64 i32)', 'local.get 1 local.get 0 i32.const 1 local.get 2 resume $back',
      'i32.const 1 i32.ne if unreachable end i32.wrap_i64 i32.add'),
  ]) {
    assemble(input)
    validate()
    assert.equal(run('run'), '42')
    for (const names of [['run'], []]) {
      assemble(input)
      const result = reverse(...names)
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /cont\/switch/)
      const rebuilt = compile(result.stdout)
      const receivers = inspect(rebuilt).split('(func ').filter(body => /\bswitch (?:\$cont|\d)/.test(body))
      assert.equal(receivers.length, 1)
      assert.doesNotMatch(receivers[0], /struct\.(new|get)/)
      assemble(rebuilt)
      validate()
      assert.equal(run('run'), '42')
    }
  }

  // The reply to switch is one i32 even when the enclosing computation finishes with zero or two values.
  // Observe the outgoing stack's write.
  for (const [results, finish, consume] of [
    ['', 'global.set $seen', 'global.get $seen'],
    ['(result i32 i64)', 'i64.const 2', 'i32.wrap_i64 i32.sub'],
  ]) {
    assemble(`(module
      (type $base (func ${results})) (type $start (cont $base))
      (type $reply (func (param i32) ${results})) (type $back (cont $reply))
      (type $peer (func (param (ref $back)) ${results})) (type $target (cont $peer))
      (tag $move ${results})
      (global $seen (mut i32) (i32.const 0))
      (func $peer-fn (type $peer) i32.const ${results ? 44 : 42} local.get 0 resume $back)
      (func $work (type $base) ref.func $peer-fn cont.new $target switch $target $move ${finish})
      (elem declare func $peer-fn $work)
      (func (export "run") (result i32)
        ref.func $work cont.new $start resume $start (on $move switch) ${consume}))`)
    validate()
    assert.equal(run('run'), '42')
    const result = reverse('run')
    assert.equal(result.status, 0, result.stderr)
    assemble(compile(result.stdout))
    validate()
    assert.equal(run('run'), '42')
  }

  const validSwitch = handoff('(param i32)', 'i32.const 42', 'drop i32.const 0').replace(' (on $move switch)', '')
  const badSwitch = 'unsupported control flow at instruction 4'
  for (const [from, to, diagnostic] of [
    ['(tag $move (result i32))', '(tag $move (param i32) (result i32))', badSwitch],
    ['(tag $move (result i32))', '(tag $move (result i64))', badSwitch],
    ['$reply (func (param i32) (result i32))', '$reply (func (param i32) (result i64))', badSwitch],
    ['(ref $back)', 'i32', badSwitch],
    ['i32.const 2 ref.func', 'ref.func', 'unsupported operand type at instruction 3'],
    ['i64.const 40 ', '', 'missing operand at instruction 3'],
  ]) {
    assert.ok(validSwitch.includes(from))
    assemble(validSwitch.replace(from, to))
    assert.deepEqual(reverse('run'), {status: 1, stdout: '', stderr: diagnostic + '\n'}, to)
  }

  const mismatch = 'branch values do not match the label at depth 0'
  for (const [tag, target, depth, error] of [
    ['', '(ref $k)', 3, 'branch depth exceeds enclosing labels'],
    ['', '(ref $wide)', 0, mismatch],
    ['(result i64)', '(ref $k)', 0, mismatch],
    ['(param (ref $k))', '(ref $wide) (ref $k)', 0, mismatch],
    ['(param (ref null $k))', '(ref $k) (ref $k)', 0, mismatch],
    ['(param i32)', '(ref $k)', 0, mismatch],
    ['(param i64)', 'i32 (ref $k)', 0, mismatch],
    ['(param i32 i64)', 'i32 (ref $k)', 0, mismatch],
    ['(param i32 i64)', 'i32 i32 (ref $k)', 0, mismatch],
    ['(param i32 i64)', 'i64 i64 (ref $k)', 0, mismatch],
    ['(result i64)', '(ref $narrow)', 0, mismatch],
    ['', 'i32', 0, mismatch],
  ]) {
    assemble(`(module (type $fn (func (result i32))) (type $k (cont $fn))
      (type $other (func (result i64))) (type $wide (cont $other))
      (type $unary (func (param i32) (result i32))) (type $narrow (cont $unary))
      (tag $t ${tag})
      (func $s (type $fn) i32.const 42) (elem declare func $s)
      (func (export "bad") (result i32)
        block (result ${target})
          ref.func $s cont.new $k resume $k (on $t ${depth}) return
        end drop i32.const 0))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'})
  }

  for (const [body, error] of [
    ['ref.null $two call $take', 'unsupported operand type at instruction 1'],
    ['ref.func $digits cont.new $two call $wrong', 'unsupported operand type at instruction 2'],
    ['(local (ref $zero)) local.get 0 resume $zero', 'read of uninitialized local 0'],
    ['(local (ref $zero)) ref.null $zero local.set 0 i32.const 0', 'unsupported operand type at instruction 1'],
    ['(local (ref null $zero)) ref.null $empty local.set 0 i32.const 0', 'unsupported operand type at instruction 1'],
    ['(local (ref $one)) ref.func $digits cont.new $two local.set 0 i32.const 0', 'unsupported operand type at instruction 2'],
    ['ref.func $digits cont.new 99', 'unsupported control flow at instruction 1'],
    ['ref.func $digits cont.new $one', 'unsupported operand type at instruction 1'],
    ['ref.func $digits cont.new $two resume $one', 'unsupported operand type at instruction 2'],
    ['ref.func $digits cont.new $two resume $two', 'missing operand at instruction 2'],
    ['ref.func $digits cont.new $two cont.bind $two $bad', 'unsupported operand type at instruction 2'],
    ['i64.const 1 i32.const 2 ref.func $digits cont.new $two resume $two', 'unsupported operand type at instruction 4'],
  ]) {
    assemble(`(module ${types}
      (type $mismatch (func (param i64) (result i32))) (type $bad (cont $mismatch))
      (func $take (param (ref $two)) (result i32) i32.const 0)
      (func $wrong (param (ref $bad)) (result i32) i32.const 0)
      (func (export "bad") (type $empty) ${body}))`)
    assert.deepEqual(reverse('bad'), {status: 1, stdout: '', stderr: error + '\n'}, body)
  }
}
