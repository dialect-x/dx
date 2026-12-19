import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

/** Exercises nested function references against an independent provider. */
export function checkCallbackRecovery(compile, {assemble, recover, recoverAll}) {
  checkExactImports(compile, assemble, recover, recoverAll)
  checkImportedEntries(compile, assemble, recover, recoverAll)
  checkErasedCasts(compile, assemble, recoverAll)
  checkCastBranches(compile, assemble, recover, recoverAll)
  checkSubtypeBoundaries(compile, assemble, recover, recoverAll)
  checkLocalSubtypes(compile, assemble, recover, recoverAll)
  checkContravariantCalls(compile, assemble, recover)
  checkCovariantCalls(compile, assemble, recover)
  checkTailResults(compile, assemble, recover)
  checkMultipleTailResults(compile, assemble, recover)
  checkGroupLimits(assemble, recover)
  checkSiblingBoundaries(compile, assemble, recover, recoverAll)
  checkSiblingCallbacks(compile, assemble, recover, recoverAll)
  checkFunctionGroups(compile, assemble, recover, recoverAll)
  checkMixedFunctionGroups(compile, assemble, recover, recoverAll)
  checkRecursiveMembers(compile, assemble, recover, recoverAll)
  checkEarlierMembers(compile, assemble, recover, recoverAll)
  checkEarlierStorage(compile, assemble, recover, recoverAll)
  checkFunctionCycles(compile, assemble, recover, recoverAll)
  checkGroupSubtypes(compile, assemble, recover, recoverAll)
  checkRecordGroupSubtypes(compile, assemble, recover, recoverAll)
  checkGroupVariance(compile, assemble, recover, recoverAll)
  checkGroupParents(compile, assemble, recover)
  checkRecursiveSignatures(compile, assemble, recover, recoverAll)
  checkSubtypeTables(compile, assemble, recover, recoverAll)
  checkSubtypeGlobals(compile, assemble, recover, recoverAll)
  checkCallbackGlobals(compile, assemble, recover, recoverAll)
  checkGlobalChain(compile, assemble, recover, recoverAll)
  checkCallbackFields(compile, assemble, recover, recoverAll)
  for (const array of [false, true]) checkSubtypeFields(compile, assemble, recover, recoverAll, array)
  const types = `
    (type $step (func (param i64 i32) (result i64)))
    (type $relay (func (param (ref null $step) i32) (result (ref null $step))))
    (type $invoke (func (param (ref $step) i64) (result i64)))
    (type $factory (func (result (ref $step))))`
  const provider = assemble(`(module ${types}
    (func $step (export "step") (type $step)
      local.get 0 local.get 1 i64.extend_i32_s i64.add)
    (func (export "relay") (type $relay)
      local.get 0 ref.null $step local.get 1 select (result (ref null $step)))
    (func (export "invoke") (type $invoke)
      local.get 1 i32.const 3 local.get 0 return_call_ref $step)
    (func (export "factory") (type $factory) ref.func $step))`)
  const {step, relay, invoke, factory} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  const original = assemble(`(module ${types}
    (type $same (func (param i64 i32) (result i64)))
    (type $copy (func (param (ref null $same) i32) (result (ref null $same))))
    (func (export "forward") (param (ref null $relay) (ref null $step) i32) (result (ref null $step))
      local.get 1 local.get 2 local.get 0 return_call_ref $copy)
    (func (export "chain") (param (ref $factory) i64) (result i64)
      local.get 1 i32.const 4 local.get 0 call_ref $factory call_ref $step)
    (func (export "invoke") (param (ref $invoke) (ref $step) i64) (result i64)
      local.get 1 local.get 2 local.get 0 call_ref $invoke)
    (func (export "saved") (param (ref $factory)) (result (ref $factory)) (local (ref $factory))
      local.get 0 local.set 1 local.get 1)
    (func (export "empty") (result (ref null $relay)) ref.null $relay))`)
  const n = 9007199254740993n
  for (const [name, args, expected] of [
    ['forward', [relay, step, 1], step],
    ['chain', [factory, n], n + 4n],
    ['invoke', [invoke, step, n], n + 3n],
    ['saved', [factory], factory],
    ['empty', [], null],
  ]) {
    const source = recover(original, name)
    assert.match(source, /FnRef .*FnRef/)
    const rebuilt = compile(source)
    if (name === 'forward') {
      assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /return_call_ref/)
    }
    for (const binary of [original, rebuilt]) {
      const run = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports[name]
      assert.equal(run(...args), expected, name)
      if (name === 'forward') {
        assert.equal(run(relay, null, 1), null)
        assert.equal(run(relay, step, 0), null)
        assert.throws(() => run(null, step, 1), WebAssembly.RuntimeError)
      }
    }
  }
  for (const [arg, result] of [
    ['(ref $step)', '(ref null $step)'],
    ['(ref null $step)', '(ref $step)'],
    ['(ref null $bad)', '(ref null $step)'],
    ['(ref null $step)', '(ref null $bad)'],
  ]) {
    const raw = assemble(`(module ${types}
      (type $bad (func (param i64 i64) (result i64)))
      (type $wrong (func (param ${arg} i32) (result ${result})))
      (func (export "run") (param (ref $wrong) (ref null $step)) (result (ref null $step))
        local.get 1 i32.const 1 local.get 0 call_ref $relay))`)
    assert.equal(WebAssembly.validate(raw), false)
    assert.equal(recover(raw, 'run'), 'invalid')
  }
  const nested = `${types}
    (type $outer (func (param (ref $relay)) (result i32)))
    (type $make (func (result (ref $relay))))`
  const functions = assemble(`(module ${nested}
    (func $keep (type $relay) local.get 0)
    (elem declare func $keep)
    (func (export "apply") (type $outer)
      i32.const 41 ref.null $step i32.const 1 local.get 0 call_ref $relay ref.is_null i32.add)
    (func (export "make") (type $make) ref.func $keep))`)
  const {apply, make} = new WebAssembly.Instance(new WebAssembly.Module(functions)).exports
  const deep = assemble(`(module ${nested}
    (func (export "apply") (param (ref null $outer) (ref $relay)) (result i32)
      local.get 1 local.get 0 return_call_ref $outer)
    (func (export "make") (param (ref $make)) (result (ref $relay))
      local.get 0 call_ref $make))`)
  for (const name of ['apply', 'make']) {
    const source = recover(deep, name)
    const leaf = '(Nullable (FnRef i64/T i32/T i64/T))'
    const inner = `(FnRef ${leaf} i32/T ${leaf})`
    const expected = name === 'apply' ? `(Nullable (FnRef ${inner} i32/T))` : `(FnRef ${inner})`
    assert.ok(source.includes(expected), source)
    for (const bytes of [deep, compile(source)]) {
      const run = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
      if (name === 'apply') {
        assert.equal(run(apply, relay), 42)
        assert.throws(() => run(null, relay), WebAssembly.RuntimeError)
      } else {
        assert.equal(run(make), make())
        assert.equal(run(make)(step, 1), step)
      }
    }
  }
  // Only the innermost slot differs between the source and target of the call.
  for (const [param, result, nullable, valid] of [
    ['i32', 'i64', 'null ', true],
    ['i64', 'i64', 'null ', false],
    ['i32', 'i32', 'null ', false],
    ['i32', 'i64', '', false],
  ]) {
    const raw = assemble(`(module ${nested}
      (type $leaf (func (param i64 ${param}) (result ${result})))
      (type $middle (func (param (ref ${nullable}$leaf) i32) (result (ref null $step))))
      (type $actual (func (param (ref $middle)) (result i32)))
      (func (export "run") (param (ref $actual) (ref $relay)) (result i32)
        local.get 1 local.get 0 call_ref $outer))`)
    assert.equal(WebAssembly.validate(raw), valid)
    const source = recover(raw, 'run')
    if (!valid) {
      assert.equal(source, 'invalid')
      continue
    }
    for (const bytes of [raw, compile(source)]) {
      const run = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run
      assert.equal(run(apply, relay), 42)
    }
  }

  checkExpansion(compile, assemble, recover)

  for (const layout of ['(struct)', '(sub (struct))']) {
    const concrete = `(type $data ${layout})
      (type $mid (func (param (ref $data))))
      (type $outer (func (param (ref $mid))))`
    const accept = assemble(`(module ${types} ${concrete}
      (func (export "run") (param (ref $outer)) (result i32) i32.const 0))`)
    const supply = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${concrete}
      (func (export "supply") (type $outer)))`))).exports.supply
    for (const bytes of [accept, compile(recover(accept, 'run'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(supply), 0)
    }
  }

  const nestedGroup = `(rec (type (array (ref null $open))) (type $open (sub (func))))
    (type $root (sub (struct)))
    (type $data (sub final $root (struct (field (ref null $open)))))
    (type $mid (func (param (ref $data))))
    (type $outer (func (param (ref $mid))))`
  const mixed = assemble(`(module ${types} ${nestedGroup}
    (func (export "run") (param (ref $outer)) (result i32) i32.const 0))`)
  const supply = group => new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${group}
    (func (export "supply") (type $outer)))`))).exports.supply
  for (const bytes of [mixed, compile(recover(mixed, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(supply(nestedGroup)), 0)
    assert.throws(() => run(supply(nestedGroup.replace('array (ref null', 'array (ref'))), TypeError)
  }
}

function checkExactTargets(compile, assemble, recover, recoverAll, step) {
  const original = assemble(`(module ${step}
    (type $base (sub (struct)))
    (rec (type $left (sub final $base (struct))) (type $right (sub final $base (struct))))
    (type $bytes (array i8))
    (type $open (sub (array i8)))
    (type $packed (sub final $open (array i8)))
    (type $proc (func))
    (rec (type $first (func (param i32) (result i32))) (type $second (func (param i32) (result i32))))
    (import "host" "empty" (func $empty (type $proc)))
    (elem declare func $empty)
    (func (export "zero") (result i32) ref.func $empty ref.test (ref (exact $proc)))
    (func (export "base") (result anyref) struct.new $base)
    (func (export "left") (result anyref) struct.new $left)
    (func (export "right") (result anyref) struct.new $right)
    (func (export "bytes") (result anyref) array.new_fixed $bytes 0)
    (func (export "open") (result anyref) array.new_fixed $open 0)
    (func (export "packed") (result anyref) array.new_fixed $packed 0)
    (func (export "is-open") (param anyref) (result i32) local.get 0 ref.test (ref (exact $open)))
    (func (export "ordinary") (param anyref) (result i32) local.get 0 ref.test (ref $base))
    (func (export "strict") (param anyref) (result i32) local.get 0 ref.test (ref (exact $base)))
    (func (export "fresh-left") (result (ref (exact $left))) struct.new $left)
    (func (export "fresh-packed") (result (ref (exact $packed))) array.new_fixed $packed 0)
    (func (export "fresh-length") (result i32)
      (block (result (ref (exact $bytes))) i32.const 42 array.new_fixed $bytes 1)
      array.len)
    (func (export "known") (result i32) struct.new $left ref.test (ref (exact $base)))
    (func (export "take") (param anyref) (result anyref) local.get 0 ref.cast (ref null (exact $left)))
    (func (export "left-only") (param anyref) (result (ref (exact $left))) local.get 0 ref.cast (ref (exact $left)))
    (func (export "widen") (param (ref (exact $left))) (result (ref $base)) local.get 0)
    (func (export "packed-only") (param anyref) (result (ref null (exact $packed)))
      (local (ref null (exact $packed)))
      local.get 0 ref.cast (ref null (exact $packed)) local.set 1 local.get 1)
    (func (export "branch") (param anyref) (result i32)
      (block (result anyref)
        local.get 0 br_on_cast 0 anyref (ref (exact $left))
        drop i32.const 0 return)
      drop i32.const 1)
    (func (export "miss") (param anyref) (result i32)
      (block (result anyref)
        local.get 0 br_on_cast_fail 0 anyref (ref null (exact $left))
        drop i32.const 0 return)
      drop i32.const 1)
    (func (export "array") (param anyref) (result i32) local.get 0 ref.test (ref (exact $bytes)))
    (func (export "first") (type $first) local.get 0)
    (func (export "second") (type $second) local.get 0)
    (func (export "slot") (param funcref) (result (ref (exact $second)))
      local.get 0 ref.cast (ref (exact $second)))
    (func (export "checked") (param funcref) (result (ref (exact $step)))
      local.get 0 ref.cast (ref (exact $step)))
    (func (export "loose") (param funcref) (result (ref $step))
      local.get 0 ref.cast (ref $step))
    (func (export "invoke") (param (ref (exact $step))) (result i32)
      i32.const 41 local.get 0 call_ref $step)
    (func (export "stored") (param (ref null (exact $step))) (result (ref null (exact $step)))
      (local (ref null (exact $step)))
      ref.null nofunc local.set 1
      block local.get 0 local.set 1 end local.get 1)
    (func (export "wider") (param (ref null $base)) (result (ref null $base))
      (local (ref null $base))
      ref.null $left local.set 1
      block local.get 0 local.set 1 end local.get 1)
    (func (export "pair") (param (ref null (exact $step))) (result (ref null (exact $step)) i32)
      (local (ref null (exact $step))) local.get 0 local.set 1 local.get 1 i32.const 7)
    (func (export "call") (param funcref) (result i32)
      i32.const 41 local.get 0 ref.cast (ref (exact $step)) call_ref $step))`)
  const all = recoverAll(original)
  assert.match(all, /\(ref\/test :wasm\/exact /)
  assert.match(all, /\(as \(:wasm\/exact \S+\) \(new /)
  assert.match(all, /\(as \(:wasm\/exact \S+\) \(array\/type\/literal /)
  assert.match(all, /\(ref\/cast :wasm\/exact \(Nullable /)
  const stored = recover(original, 'stored')
  assert.match(stored, /\(array\/literal \(Nullable \(:wasm\/exact (\w+)\)\) \(ref\/null \(:wasm\/exact \1\)\)\)/)
  assert.equal(stored.match(/\(array\/set /g)?.length, 1)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(recover(original, 'take'))]
  for (const input of clients) {
    execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  }
  const blocked = assemble(`(module (type $open (sub (array (mut i8))))
    (func (export "test") (param anyref) (result i32) local.get 0 ref.test (ref (exact $open))))`)
  assert.equal(recover(blocked, 'test'), 'invalid')
  const field = assemble(`(module
    (rec (type $r (struct (field (ref (exact $s))))) (type $s (func)))
    (func (export "read") (param (ref $r)) (result (ref $s)) local.get 0 struct.get $r 0))`)
  for (const input of [field, compile(recover(field, 'read')), compile(recoverAll(field))]) {
    execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  }
  for (const body of [
    '(type $r (struct)) (func (export "bad") (param (ref $r)) (result (ref (exact $r))) local.get 0)',
    '(rec (type $a (struct)) (type $b (struct))) (func (export "bad") (result (ref (exact $b))) struct.new $a)',
    '(type $a (array i8)) (func (export "bad") (result (ref (exact $a))) (local (ref $a)) array.new_fixed $a 0 local.set 0 local.get 0)',
    '(type $a (array i8)) (func (export "bad") (param (ref null (exact $a))) (result (ref (exact $a))) local.get 0)',
    '(rec (type $a (struct)) (type $b (struct))) (func (export "bad") (param (ref (exact $a))) (result (ref (exact $b))) local.get 0)',
    '(func (export "bad") (local (ref null (exact $step))) ref.null $step local.set 0 block ref.null nofunc local.set 0 end)',
    '(func (export "bad") (local (ref $step)) ref.null nofunc local.set 0 block ref.null nofunc local.set 0 end)',
    '(func (export "bad") (param (ref $step)) (result (ref (exact $step))) local.get 0)',
    '(func (export "bad") (param (ref (exact $child))) (result (ref (exact $step))) local.get 0)',
    '(func (export "bad") (param (ref null (exact $step))) (result (ref (exact $step))) local.get 0)',
    '(rec (type $a (func)) (type $b (func))) (func (export "bad") (param (ref (exact $a))) (result (ref (exact $b))) local.get 0)'
  ]) {
    const bad = assemble(`(module ${step} (type $child (sub $step (func (param i32) (result i32)))) ${body})`)
    assert.equal(recover(bad, 'bad'), 'invalid', body)
  }
  return clients
}

function checkExactGlobals(compile, assemble, recover, recoverAll, step) {
  // A selected call can inline its private immutable local and run without custom descriptors.
  const local = assemble(`(module ${step}
    (func $f (type $step) local.get 0 i32.const 1 i32.add)
    (global $g (ref (exact $step)) ref.func $f)
    (func (export "run") (param i32) (result i32) local.get 0 global.get $g call_ref $step))`)
  const projected = recover(local, 'run')
  assert.doesNotMatch(projected, /:wasm\/exact/)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(projected))).exports.run(41), 42)
  assert.match(recoverAll(local), /:wasm\/exact/)

  const original = assemble(`(module ${step}
    ${step.replace('$step', '$alias')}
    (type $row (sub (struct (field i32))))
    (import "host" "strict" (func $strict (exact (type $step))))
    (import "host" "seed" (global $seed (ref (exact $step))))
    (import "host" "row" (global $cell (ref (exact $row))))
    (global (export "saved") (ref (exact $row)) global.get $cell)
    (global (export "absent") (ref null (exact $row)) ref.null (exact $row))
    (global $copy (export "copy") (ref (exact $alias)) global.get $seed)
    (global (export "direct") (ref (exact $step)) ref.func $strict)
    (func (export "call") (param i32) (result i32) local.get 0 global.get $copy call_ref $step))`)
  const all = recoverAll(original)
  const selected = recover(original, 'call')
  assert.match(all, /\(import\/global .*"seed" .* :wasm\/exact\)/)
  assert.match(all, /\(import\/global .*"row" \(:wasm\/exact \S+\)\)/)
  assert.match(all, /\(global \S+ \(:wasm\/exact \S+\) \(global\/get /)
  assert.match(all, /\(ref\/null \(:wasm\/exact /)
  assert.match(all, /\(global .*\(ref\/func .* :wasm\/exact\)/)
  assert.match(selected, /\(global .*\(global\/get .* :wasm\/exact\)/)
  assert.doesNotMatch(selected, /"strict"|"row"|ref\/null/)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(selected)]
  for (const [index, input] of clients.entries()) {
    execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
    const wat = execFileSync('wasm-tools', ['print', '--skeleton'], {input, encoding: 'utf8'})
    assert.equal(wat.match(/\(ref \(exact /g).length, index === clients.length - 1 ? 2 : 5)
  }

  for (const declaration of [
    '(import "host" "g" (global $bad (mut (ref (exact $step)))))',
    '(import "host" "g" (global $bad (ref null (exact $step))))',
    '(type $r (struct)) (import "host" "g" (global $bad (mut (ref (exact $r)))))',
    '(type $r (struct)) (import "host" "g" (global (ref $r))) (global $bad (ref (exact $r)) global.get 0)',
    '(type $a (array i8)) (global $bad (ref null (exact $a)) ref.null $a)',
    '(type $a (array i8)) (global $bad (mut (ref (exact $a))) array.new_fixed $a 0)',
    '(import "host" "f" (func (type $step))) (global $bad (ref (exact $step)) ref.func 0)',
    '(import "host" "g" (global (ref $step))) (global $bad (ref (exact $step)) global.get 0)',
    '(type $sub (sub $step (func (param i32) (result i32)))) ' +
      '(func (type $sub) local.get 0) (global $bad (ref (exact $step)) ref.func 0)'
  ]) {
    const bad = assemble(`(module ${step} ${declaration} (export "bad" (global $bad)))`)
    assert.equal(recover(bad, 'bad'), 'unsupported global type', declaration)
    assert.equal(recoverAll(bad), 'unsupported global type', declaration)
  }
  return clients
}

function checkDescriptorInheritance(compile, assemble, recover, recoverAll) {
  const root = '(type $row (sub (descriptor $meta) (struct (field i32))))'
  const meta = '(type $meta (sub (describes $row) (struct (field i32))))'
  const child = '(type $child (sub final $row (descriptor $detail) (struct (field i32 i64))))'
  const detail = '(type $detail (sub final $meta (describes $child) (struct (field i32 f32))))'
  const modules = []
  for (const types of [`(rec ${root} ${child} ${meta} ${detail})`, `(rec ${root} ${meta}) (rec ${child} ${detail})`]) {
    const provider = assemble(`(module ${types}
      (func (export "create") (result (ref (exact $child)))
        i32.const 42 i64.const 91 i32.const 23 f32.const 5 struct.new $detail struct.new_desc $child)
      (func (export "root") (result (ref (exact $row)))
        i32.const 31 i32.const 4 struct.new $meta struct.new_desc $row))`)
    const original = assemble(`(module ${types}
      (func (export "read") (param (ref $row)) (result i32) local.get 0 struct.get $row 0)
      (func (export "child") (param (ref $child)) (result i64) local.get 0 struct.get $child 1)
      (func (export "exact") (param anyref) (result i32) local.get 0 ref.test (ref (exact $row)))
      (func (export "metadata") (param (ref null $row)) (result (ref $meta)) local.get 0 ref.get_desc $row)
      (func (export "widen") (param (ref (exact $child))) (result (ref $meta)) local.get 0 ref.get_desc $row)
      (func (export "detail") (param (ref (exact $child))) (result (ref (exact $detail)))
        local.get 0 ref.get_desc $child)
      (func (export "tag") (param (ref null $row)) (result i32) local.get 0 ref.get_desc $row struct.get $meta 0)
      (func (export "discard") (param (ref null $row)) (result i32) local.get 0 ref.get_desc $row drop i32.const 1)
      (func (export "is-null") (param (ref null $row)) (result i32) local.get 0 ref.get_desc $row ref.is_null)
      (func (export "null") (result (ref (exact $meta))) ref.null none ref.get_desc $row))`)
    const source = recoverAll(original)
    assert.equal(source.match(/\(ref\/descriptor /g).length, 7)
    assert.match(source, /:wasm\/open :wasm\/descriptor /)
    assert.match(source, /:wasm\/parent \S+ :wasm\/descriptor /)
    const rebuilt = compile(source)
    modules.push([provider, original, rebuilt, compile(recoverAll(rebuilt)), compile(recover(original, 'child'))])
  }
  for (const input of modules.flat()) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  for (const body of [
    '(result (ref (exact $meta))) ref.null $row ref.get_desc $row',
    '(result (ref (exact $meta))) ref.null (exact $child) ref.get_desc $row',
    '(result (ref $detail)) ref.null (exact $child) ref.get_desc $row',
    'ref.null any ref.get_desc $row drop',
    'ref.null none ref.get_desc $meta drop',
    'ref.null none ref.get_desc 99 drop',
    'unreachable ref.get_desc $meta drop',
    'block unreachable ref.get_desc 99 drop end',
    'ref.get_desc $row drop'
  ]) {
    const bad = assemble(`(module (rec ${root} ${meta} ${child} ${detail}) (func (export "bad") ${body}))`)
    assert.equal(recover(bad, 'bad'), body.startsWith('ref.get_desc') ? 'missing operand' : 'invalid', body)
  }
  const alias = `(rec ${root} ${meta})`.replaceAll('$row', '$other').replaceAll('$meta', '$peer')
  // Check both sides of every edge even when selection would omit all records.
  for (const types of [
    `(rec ${root} ${meta}) (type (sub final $row (struct (field i32))))`,
    `(rec ${root} ${meta}) (type (sub final $meta (struct (field i32))))`,
    `(rec ${root} ${meta.replace('sub ', 'sub final ')})`,
    `(rec ${root.replace('sub ', 'sub final ')} ${meta})`,
    `(rec ${root} ${meta} ${child} ${detail.replace('final $meta', 'final')})`,
    // Structurally equal earlier groups still name different immediate pairs.
    `(rec ${root} ${meta}) ${alias} (rec ${child} ${detail.replace('$meta', '$peer')})`,
    `(rec ${root} ${meta} ${child.replace('i32 i64', 'i16 i64')} ${detail})`,
    `(type $row (sub (struct (field i32)))) (rec ${child} ${detail.replace('final $meta', 'final')})`
  ]) {
    const bad = assemble(`(module ${types} (func (export "keep")))`)
    assert.equal(recover(bad, 'keep'), 'invalid', types)
  }
  // A mutable sibling of an earlier parent prevents this group from using structural records.
  const blocked = assemble(`(module
    (rec (type $base (sub (struct))) (type (struct (field (mut i32)))))
    (rec (type (sub final $base (struct))) ${root} ${meta})
    (func (export "take") (param (ref $row)))
    (func (export "keep") (result i32) i32.const 42))`)
  assert.equal(recover(blocked, 'take'), 'signature')
  const kept = recover(blocked, 'keep')
  assert.match(kept, /\(export "keep"/)
  assert.doesNotMatch(kept, /:wasm\/descriptor/)
  return modules
}

function checkDescriptorRecords(compile, assemble, recover, recoverAll) {
  const types = `
    (rec
      (type $row (descriptor $info) (struct (field i32)))
      (type $info (describes $row) (struct (field i32))))`
  const original = assemble(`(module ${types}
    (rec (type $duplicate (descriptor $alias) (struct (field i32)))
         (type $alias (describes $duplicate) (struct (field i32))))
    (rec (type $plain (struct (field i32))) (type $other (struct (field i32))))
    (global (export "metadata") (ref null (exact $info)) i32.const 17 struct.new $info)
    (global (export "instance") (ref (exact $row)) i32.const 31 global.get 0 struct.new_desc $row)
    (func (export "create") (param (ref null (exact $info))) (result (ref (exact $row)))
      i32.const 42 local.get 0 struct.new_desc $row)
    (func (export "zero") (param (ref null (exact $info))) (result (ref (exact $row)))
      local.get 0 struct.new_default_desc $row)
    (func (export "fresh") (result (ref (exact $info)))
      i32.const 9 struct.new $info struct.new_default_desc $row ref.get_desc $row)
    (func (export "discard") (param (ref null (exact $info))) (result i32)
      local.get 0 struct.new_default_desc $row drop i32.const 1)
    (func (export "cast") (param anyref (ref null (exact $info))) (result (ref (exact $row)))
      local.get 0 local.get 1 ref.cast_desc_eq (ref (exact $row)))
    (func (export "nullable") (param anyref (ref null $alias)) (result (ref null $row))
      local.get 0 local.get 1 ref.cast_desc_eq (ref null $duplicate))
    (func (export "check") (param (ref $row) (ref null $info)) (result i32)
      local.get 0 local.get 1 ref.cast_desc_eq (ref $row) drop i32.const 42)
    (func (export "branch") (param anyref (ref null (exact $info))) (result i32)
      block (result i32 (ref (exact $row)))
        i32.const 9 local.get 0 local.get 1
        (@metadata.code.branch_hint "\\01") br_on_cast_desc_eq 0 anyref (ref (exact $row))
        drop i32.const 1 i32.add return
      end struct.get $row 0 i32.add)
    (func (export "miss") (param anyref (ref null $alias)) (result i32)
      block (result (ref any))
        local.get 0 local.get 1 br_on_cast_desc_eq_fail 0 anyref (ref null $duplicate)
        ref.is_null return
      end drop i32.const 2)
    (func (export "matches") (param anyref (ref null (exact $info))) (result i32)
      block (result i32)
        block (result anyref)
          local.get 0 local.get 1 br_on_cast_desc_eq 0 anyref (ref (exact $row))
          drop i32.const 0 br 1
        end drop i32.const 1
      end)
    (func (export "different") (param anyref (ref null $info)) (result i32)
      block (result i32)
        block (result anyref)
          local.get 0 local.get 1 br_on_cast_desc_eq 0 anyref (ref null $row)
          drop i32.const 0 br 1
        end drop i32.const 1
      end i32.eqz)
    (func (export "absent-tag") (result (ref null $row))
      ref.null none ref.null none ref.cast_desc_eq (ref null $row))
    (func (export "info") (param (ref (exact $row))) (result (ref (exact $info))) local.get 0 ref.get_desc $row)
    (func (export "read") (param (ref $row)) (result i32) local.get 0 struct.get $row 0)
    (func (export "tag") (param (ref $alias)) (result i32) local.get 0 struct.get $info 0)
    (func (export "make") (param i32) (result (ref null (exact $info))) local.get 0 struct.new $info)
    (func (export "absent") (result (ref null $row)) ref.null none)
    (func (export "ordinary") (result i32) i32.const 7 struct.new $plain struct.get $plain 0))`)
  const all = recoverAll(original)
  // Recovering the compiler's two-block test again must not synthesize another test and cast.
  for (const name of ['matches', 'different']) {
    const test = recover(original, name)
    assert.match(test, /\(if \(ref\/test /)
    assert.doesNotMatch(test, /\(block |\((?:ref\/cast|leave) /)
    const once = compile(test)
    assert.deepEqual(compile(recoverAll(once)), once)
  }
  // Only the duplicate pair shares names and the selected accessor needs the whole pair.
  assert.equal(all.match(/:wasm\/descriptor \S+ :wasm\/structural/g).length, 1)
  assert.equal(all.match(/\(new R\d+ [^\n]*:wasm\/descriptor /g).length, 5)
  assert.equal(all.match(/\(ref\/cast [^\n]*:wasm\/descriptor /g).length, 6)
  assert.match(recover(original, 'branch'), /\(if\/likely \(ref\/test :wasm\/exact \S+ p0 :wasm\/descriptor p1\)/)
  assert.match(recover(original, 'miss'), /\(! \(ref\/test \(Nullable \S+\) p0 :wasm\/descriptor p1\)/)
  assert.match(recover(original, 'cast'), /\(ref\/cast :wasm\/exact \S+ p0 :wasm\/descriptor p1\)/)
  assert.equal(all.match(/\(wasm\/rec /g).length, 2)
  const selected = recover(original, 'read')
  assert.match(selected, /:wasm\/descriptor \S+ :wasm\/structural/)
  assert.equal(selected.match(/\(wasm\/rec /g).length, 1)
  assert.doesNotMatch(recover(original, 'ordinary'), /:wasm\/descriptor/)
  const consumer = assemble(`(module ${types}
    (import "api" "read" (func $read (param (ref $row)) (result i32)))
    (func (export "run") (result i32) i32.const 42 i32.const 9 struct.new $info struct.new_desc $row call $read))`)
  const plain = assemble(`(module
    (rec (type $plain (struct (field i32))) (type (struct (field i32))))
    (import "api" "read" (func (param (ref $plain)) (result i32))))`)
  const storage = assemble(`(module ${types}
    (import "api" "metadata" (global $item (ref null (exact $info))))
    (func (export "tag") (result i32) global.get $item struct.get $info 0))`)
  // The explicit descriptor pair supplies the same layout to direct imports and native results.
  const host = assemble(`(module ${types}
    (import "api" "read" (func $read (param (ref $row)) (result i32)))
    (export "read" (func $read)))`)
  const indirect = assemble(`(module (type (func)) ${types}
    (import "api" "read" (func $read (param (ref $row)) (result i32)))
    (table 1 funcref) (elem (i32.const 0) func $read)
    (func (export "run") (result i32)
      i32.const 42 i32.const 9 struct.new $info struct.new_desc $row
      i32.const 0 call_indirect (param (ref $row)) (result i32)))`)
  const results = assemble(`(module ${types}
    (func (export "split") (param (ref $row)) (result i32 (ref $info) (ref $row))
      local.get 0 struct.get $row 0 local.get 0 ref.get_desc $row local.get 0))`)
  const rebuilt = compile(all)
  const modules = [consumer, plain, compile(recoverAll(storage)),
    compile(recover(consumer, 'run')), compile(recoverAll(consumer)), compile(recover(host, 'read')),
    compile(recoverAll(indirect)), compile(recover(results, 'split')), compile(recoverAll(results)),
    original, rebuilt, compile(recoverAll(rebuilt)), compile(selected)]
  for (const input of modules) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  for (const body of [
    'struct.new_default $row', 'i32.const 7 struct.new $row',
    'ref.null $info struct.new_default_desc $row',
    'i32.const 7 ref.null (exact $row) struct.new_desc $row',
    'ref.null none struct.new_default_desc $info',
    'unreachable struct.new_desc $info',
    'ref.null extern ref.null none ref.cast_desc_eq (ref $row)',
    'ref.null none ref.null $info ref.cast_desc_eq (ref (exact $row))',
    'unreachable ref.cast_desc_eq (ref $info)',
    'unreachable ref.cast_desc_eq (ref null any)',
    'unreachable br_on_cast_desc_eq_fail 0 anyref (ref $info)',
    'block (result anyref) ref.null none ref.null $info br_on_cast_desc_eq 0 anyref (ref (exact $row)) end',
    'block (result anyref) ref.null extern ref.null none br_on_cast_desc_eq_fail 0 anyref (ref $row) end'
  ]) {
    const bad = assemble(`(module ${types} (func (export "bad") ${body} drop))`)
    assert.equal(recover(bad, 'bad'), 'invalid', body)
  }
  // Each constructor can prevent instantiation even though the record never reaches an export.
  const traps = []
  for (const storage of [
    '(global (ref (exact $row)) i32.const 1 ref.null none struct.new_desc $row)',
    '(global (ref (exact $row)) ref.null (exact $info) struct.new_default_desc $row)',
    '(global (ref null (exact $info)) ref.null none) (global (ref (exact $row)) global.get 0 struct.new_default_desc $row)',
    '(table 0 (ref null (exact $row)) (struct.new_default_desc $row (ref.null none)))',
    '(table 2 (ref null (exact $row)) (struct.new_default_desc $row (ref.null none)))'
  ]) {
    const input = assemble(`(module ${types} ${storage})`)
    const once = compile(recoverAll(input))
    traps.push(input, once, compile(recoverAll(once)))
  }
  for (const input of traps) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  // The engine can defer passive initialization, so check that the expression survives in the element section.
  const passive = assemble(`(module ${types}
    (elem (ref (exact $row)) (struct.new_default_desc $row (ref.null none))))`)
  const kept = compile(recoverAll(passive))
  for (const input of [kept, compile(recoverAll(kept))]) {
    execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
    assert.match(execFileSync('wasm-tools', ['print'], {input, encoding: 'utf8'}), /\(elem [^\n]*struct\.new_desc/)
  }
  return {descriptors: modules, traps}
}

function checkExactArguments(compile, assemble, recover, recoverAll) {
  const types = `
    (type $row (sub (struct (field i32))))
    (type $child (sub final $row (struct (field i32))))
    (type $read (sub (func (param (ref (exact $row)) i32) (result i32))))
    (type $wide (sub final $read (func (param (ref $row) i32) (result i32))))
    (type $bytes (array (mut i8)))
    (type $size (func (param (ref (exact $bytes))) (result i32)))
    (func $read (export "read") (type $read) local.get 0 struct.get $row 0 local.get 1 i32.add)
    (func $wide (type $wide) local.get 0 struct.get $row 0 local.get 1 i32.add)
    (elem declare func $wide)`
  const original = assemble(`(module ${types}
    (table 1 funcref)
    (elem (i32.const 0) $size)
    (global $count (mut i32) i32.const 0)
    (func $next (result i32) global.get $count i32.const 1 i32.add global.set $count global.get $count)
    (func $size (type $size) local.get 0 array.len)
    (func (export "direct") (result i32) i32.const 41 struct.new $row call $next call $read)
    (func (export "dynamic") (param (ref $read)) (result i32)
      i32.const 40 struct.new $row call $next local.get 0 return_call_ref $read)
    (func (export "known") (result i32)
      i32.const 40 struct.new $row i32.const 2 ref.func $wide call_ref $read)
    (func (export "trap") (result i32)
      i32.const 40 struct.new $row call $next ref.null $read call_ref $read)
    (func (export "indirect") (result i32)
      i32.const 42 array.new_default $bytes i32.const 0 return_call_indirect (type $size)))`)
  const all = recoverAll(original)
  assert.match(all, /\(as \(:wasm\/exact \S+\) \(new \S+ 41\)\)/)
  assert.doesNotMatch(all, /\(ref\/cast /)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(recover(original, 'direct'))]
  for (const input of clients) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  // A known child accepts ordinary rows but the call site still requires its parent's exact slot.
  for (const body of [
    '(param (ref $row)) local.get 0 i32.const 2 call $read',
    'i32.const 40 struct.new $child i32.const 2 ref.func $wide call_ref $read',
    '(local (ref $row)) i32.const 40 struct.new $row local.tee 0 i32.const 2 call $read',
    '(block (result (ref $row)) i32.const 40 struct.new $row) i32.const 2 ref.null $read call_ref $read',
    '(local (ref $bytes)) i32.const 42 array.new_default $bytes local.tee 0 i32.const 0 call_indirect (type $size)'
  ]) {
    const bad = assemble(`(module ${types} (table 1 funcref) (func (export "bad") ${body} drop))`)
    assert.equal(recover(bad, 'bad'), 'invalid', body)
  }
  return clients
}

function checkExactFields(compile, assemble, recover, recoverAll) {
  const types = `
    (type $row (sub (struct (field i32))))
    (type $child (sub final $row (struct (field i32))))
    (type $bytes (array i8))
    (type $box (struct (field (ref (exact $row))) (field (mut (ref null (exact $bytes))))))
    (type $items (array (mut (ref null (exact $row)))))
    (type $step (sub (func (param i32) (result i32))))
    (type $next (sub final $step (func (param i32) (result i32))))
    (type $cell (struct (field (mut (ref null (exact $step))))))
    (type $steps (array (mut (ref null (exact $step)))))`
  const original = assemble(`(module ${types}
    (type $chain (array (ref null (exact $chain))))
    (rec (type $node (struct (field (ref null (exact $visit)))))
      (type $nodes (array (ref null (exact $node))))
      (type $visit (func (param (ref null (exact $node))) (result (ref (exact $nodes))))))
    (global $box (ref $box) i32.const 42 struct.new $row ref.null (exact $bytes) struct.new $box)
    (global $items (ref $items) i32.const 2 array.new_default $items)
    (func (export "read") (result i32) global.get $box struct.get $box 0 struct.get $row 0)
    (func (export "packed") (result i32)
      global.get $box i32.const 17 array.new_fixed $bytes 1 struct.set $box 1
      global.get $box struct.get $box 1 i32.const 0 array.get_u $bytes)
    (func (export "item") (param i32) (result (ref null (exact $row)))
      global.get $items local.get 0 array.get $items)
    (func (export "fill") (param i32)
      global.get $items i32.const 0 i32.const 33 struct.new $row local.get 0 i32.const 1 i32.add array.fill $items)
    (global $cell (ref $cell) struct.new_default $cell)
    (global $steps (ref $steps) i32.const 1 array.new_default $steps)
    (func (export "inc") (type $step) local.get 0 i32.const 1 i32.add)
    (func (export "other") (type $next) local.get 0)
    (func (export "assign") (param (ref null (exact $step)))
      global.get $cell local.get 0 struct.set $cell 0
      global.get $steps i32.const 0 global.get $cell struct.get $cell 0 array.set $steps)
    (func (export "current") (result (ref null (exact $step)))
      global.get $steps i32.const 0 array.get $steps)
    (func (export "apply") (param i32) (result i32)
      local.get 0 global.get $steps i32.const 0 array.get $steps call_ref $step)
    (func (export "clear")
      global.get $steps i32.const 0 ref.null nofunc array.set $steps)
    (func $make (export "make") (type $visit) local.get 0 array.new_fixed $nodes 1)
    (func (export "store") (param (ref (exact $visit))) (result (ref null (exact $visit)))
      local.get 0 struct.new $node struct.get $node 0)
    (func (export "recursive") (result i32)
      ref.null (exact $node) call $make i32.const 0 array.get $nodes ref.is_null)
    (func (export "chain") (result (ref null (exact $chain)))
      i32.const 1 array.new_default $chain i32.const 0 array.get $chain))`)
  const all = recoverAll(original)
  assert.match(all, /\(field0 \(:wasm\/exact /)
  assert.match(all, /\(mut field1 \(Nullable \(:wasm\/exact /)
  assert.match(all, /\(array\/T \(Nullable \(:wasm\/exact /)
  assert.match(all, /\(as \(:wasm\/exact \S+\) \(new \S+ 42\)\)/)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(recover(original, 'read'))]
  for (const input of clients) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  for (const body of [
    '(param (ref $row)) local.get 0 ref.null (exact $bytes) struct.new $box drop',
    'i32.const 1 struct.new $child ref.null (exact $bytes) struct.new $box drop',
    '(param (ref $box)) local.get 0 ref.null $bytes struct.set $box 1',
    '(local (ref $row)) i32.const 0 struct.new $row local.tee 0 array.new_fixed $items 1 drop',
    '(param (ref $items)) local.get 0 i32.const 0 ref.null $row i32.const 0 array.fill $items',
    '(param (ref $step)) local.get 0 struct.new $cell drop',
    '(param (ref (exact $next))) local.get 0 struct.new $cell drop',
    '(param (ref $cell)) local.get 0 ref.null $step struct.set $cell 0',
    '(param (ref $steps)) local.get 0 i32.const 0 ref.null (exact $next) array.set $steps'
  ]) {
    const bad = assemble(`(module ${types} (func (export "bad") ${body}))`)
    assert.equal(recover(bad, 'bad'), 'invalid', body)
  }
  return clients
}

function checkExactTables(compile, assemble, recover, recoverAll) {
  const types = `
    (type $row (sub (struct (field i32))))
    (type $item (sub final $row (struct (field i32))))
    (type $bytes (array i8))`
  const original = assemble(`(module ${types}
    (import "host" "rows" (table $rows 2 (ref null (exact $row))))
    (table $wide 2 (ref null $row))
    (table $packed 2 (ref (exact $bytes)) (array.new_fixed $bytes 1 (i32.const 9)))
    (elem (table $rows) (i32.const 1) (ref (exact $row)) (struct.new $row (i32.const 42)))
    (elem $items (ref (exact $row)) (struct.new $row (i32.const 17)))
    (func (export "read") (param i32) (result (ref null (exact $row))) local.get 0 table.get $rows)
    (func (export "value") (param i32) (result i32) local.get 0 table.get $rows struct.get $row 0)
    (func (export "update") (result i32)
      i32.const 0 i32.const 0 i32.const 1 table.init $rows $items
      i32.const 0 i32.const 0 i32.const 2 table.copy $wide $rows
      i32.const 0 i32.const 11 struct.new $row table.set $rows
      i32.const 0 table.get $wide struct.get $row 0)
    (func (export "choose") (param i32) (result i32)
      i32.const 0 i32.const 19 struct.new $row local.get 0 i32.const 0 i32.add table.fill $rows
      local.get 0 if (result (ref $row))
        i32.const 37 struct.new $row
      else
        i32.const 41 struct.new $item
      end struct.get $row 0)
    (func (export "packed") (param i32) (result (ref (exact $bytes))) local.get 0 table.get $packed))`)
  // Projecting a function must not discover a table after a terminal instruction or a known trap.
  for (const exit of ['return', 'unreachable', 'ref.null eq ref.as_non_null drop']) {
    const dead = assemble(`(module
      (type $f (func))
      (table 1 (ref null (exact $f)))
      (func (export "skip") ${exit} i32.const 0 ref.null (exact $f) table.set 0))`)
    const selected = recover(dead, 'skip')
    assert.match(selected, /\(export\/values "skip" /)
    assert.doesNotMatch(selected, /:wasm\/exact|\(table /)
    assert.ok(WebAssembly.validate(compile(selected)))
  }
  const all = recoverAll(original)
  assert.match(all, /\(import\/table .*"rows" \(Nullable \(:wasm\/exact /)
  assert.match(all, /\(passive-elements \S+ \(:wasm\/exact /)
  assert.match(all, /\(as \(:wasm\/exact \S+\) \(new \S+ 19\)\)/)
  assert.doesNotMatch(all, /\(as \(:wasm\/exact \S+\) \(new \S+ 37\)\)/)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(recover(original, 'read'))]
  for (const input of clients) execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
  for (const code of [
    '(table 1 (ref null (exact $row)) (ref.null $row))',
    '(table 1 (ref (exact $row)) (struct.new $item (i32.const 1)))',
    '(table 1 (ref null (exact $row))) (elem (table 0) (i32.const 0) (ref null $row))',
    '(table 1 (ref null $row)) (elem (table 0) (i32.const 0) (ref null (exact $row)) (ref.null $row))',
    '(type $f (func)) (table 1 (ref null (exact $f)))'
  ]) assert.equal(recover(assemble(`(module ${types} ${code} (export "bad" (table 0)))`), 'bad'), 'unsupported table 0', code)
  return clients
}

function checkExactImports(compile, assemble, recover, recoverAll) {
  const step = '(type $step (sub (func (param i32) (result i32))))'
  const original = assemble(`(module ${step}
    (import "host" "strict" (func $strict (exact (type $step))))
    (import "host" "loose" (func $loose (type $step)))
    (import "host" "split" (func $split (exact (param i32) (result i32 i64))))
    (export "saved" (func $strict))
    (export "split" (func $split))
    (func (export "target") (result (ref $step)) ref.func $strict)
    (func (export "run") (param i32) (result i32) local.get 0 call $strict call $loose))`)
  const selected = recover(original, 'run')
  assert.match(selected, /"strict" .* :wasm\/type \S+ :wasm\/exact\)/)
  assert.doesNotMatch(selected, /"split"|"loose".*:wasm\/exact/)
  const all = recoverAll(original)
  assert.match(all, /\(import\/values .*"split" .* :wasm\/exact\)/)
  const rebuilt = compile(all)
  const clients = [original, rebuilt, compile(recoverAll(rebuilt)), compile(selected)]
  for (const [index, input] of clients.entries()) {
    execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input})
    const wat = execFileSync('wasm-tools', ['print', '--skeleton'], {input, encoding: 'utf8'})
    assert.match(wat, /"strict" \(func .*\(exact \(type /)
    assert.doesNotMatch(wat, /"loose" \(func .*\(exact /)
    assert.equal(wat.match(/\(exact \(type /g).length, index === clients.length - 1 ? 1 : 2)
  }

  const ancestry = checkDescriptorInheritance(compile, assemble, recover, recoverAll)
  const {descriptors, traps} = checkDescriptorRecords(compile, assemble, recover, recoverAll)
  const calls = checkExactArguments(compile, assemble, recover, recoverAll)
  const fields = checkExactFields(compile, assemble, recover, recoverAll)
  const tables = checkExactTables(compile, assemble, recover, recoverAll)
  const globals = checkExactGlobals(compile, assemble, recover, recoverAll, step)
  const targets = checkExactTargets(compile, assemble, recover, recoverAll, step)
  const alias = compile(`
    (fn/type Step (FnRef i32/T i32/T) :wasm/open)
    (type/alias Strict (:wasm/exact Step))
    (fn test [(x funcref)] bool/T (ref/test Strict x))
    (fn rank [(x funcref)] i32/T (match x ((:is Strict _) 1) ((:is Step _) 2) (_ 0)))
    (fn maybe [(x funcref)] (Nullable Strict) (ref/cast (Nullable Strict) x))
    (fn run [(x funcref)] i32/T (match x ((:is Strict f) (f 41)) (_ 0)))`)
  execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input: alias})
  const contract = assemble(`(module ${step}
    (import "host" "check" (func $check (param funcref) (result (ref (exact $step)))))
    (import "host" "invoke" (func $invoke (param (ref (exact $step))) (result i32)))
    (func (export "run") (param funcref) (result i32) local.get 0 call $check call $invoke))`)
  execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input: contract})
  // A strict import checks the dynamic type even if all parameter and result slots match.
  const provider = assemble(`(module ${step}
    (type $child (sub $step (func (param i32) (result i32))))
    (type $row (sub (struct (field i32))))
    (type $item (sub final $row (struct (field i32))))
    (table (export "rows") 2 (ref null (exact $row)))
    (table (export "ordinaryRows") 2 (ref null $row))
    (table (export "childRows") 2 (ref null (exact $item)))
    (table (export "requiredRows") 2 (ref (exact $row)) (struct.new $row (i32.const 1)))
    (global (export "row") (ref (exact $row)) i32.const 42 struct.new $row)
    (global (export "plain") (ref $row) i32.const 42 struct.new $row)
    (global (export "item") (ref (exact $item)) i32.const 42 struct.new $item)
    (func $parent (export "parent") (type $step) local.get 0 i32.const 1 i32.add)
    (func $child-fn (export "child") (type $child) local.get 0 i32.const 2 i32.add)
    (global (export "base") (ref (exact $step)) ref.func $parent)
    (global (export "unmarked") (ref $step) ref.func $parent)
    (global (export "derived") (ref (exact $child)) ref.func $child-fn)
    (func (export "empty"))
    (func (export "split") (param i32) (result i32 i64) local.get 0 i64.const 9007199254740993))`)
  const flags = WebAssembly.validate(original) && WebAssembly.validate(globals[0]) && WebAssembly.validate(targets[0])
    && WebAssembly.validate(tables[0]) && WebAssembly.validate(fields[0]) && WebAssembly.validate(calls[0])
    && WebAssembly.validate(descriptors[0]) && WebAssembly.validate(ancestry[0][0])
    ? [] : ['--experimental-wasm-custom-descriptors']
  if (flags.length && !execFileSync(process.execPath, ['--v8-options'], {encoding: 'utf8'}).includes(flags[0])) {
    console.warn('Validated exact references and descriptor records without execution (V8 lacks custom descriptors)')
    return
  }
  execFileSync(process.execPath, [...flags, '-e', `
    const assert = require('node:assert/strict')
    const [[provider, contract, alias], clients, globals, targets, tables, fields, calls, descriptors, traps, ...ancestry] = JSON.parse(require('node:fs').readFileSync(0))
      .map(group => group.map(data => new WebAssembly.Module(Buffer.from(data, 'base64'))))
    const {parent, child, split, base, unmarked, derived, empty, row, plain, item} = new WebAssembly.Instance(provider).exports
    const {ordinaryRows, childRows, requiredRows} = new WebAssembly.Instance(provider).exports
    const checked = new WebAssembly.Instance(alias).exports
    assert.deepEqual([parent, child, null].map(checked.test), [1, 0, 0])
    assert.deepEqual([parent, child, null].map(checked.rank), [1, 2, 0])
    assert.equal(checked.maybe(parent), parent)
    assert.equal(checked.maybe(null), null)
    assert.throws(() => checked.maybe(child), WebAssembly.RuntimeError)
    assert.deepEqual([parent, child, null].map(checked.run), [42, 0, 0])
    for (const [index, client] of clients.entries()) {
      const link = strict => new WebAssembly.Instance(client, {host: {strict, loose: child, split}}).exports
      assert.throws(() => link(child), WebAssembly.LinkError)
      const api = link(parent)
      assert.equal(api.run(39), 42)
      if (index === clients.length - 1) assert.deepEqual(Object.keys(api), ['run'])
      else {
        assert.equal(api.saved, parent)
        assert.equal(api.target(), parent)
        assert.equal(api.split, split)
        assert.deepEqual(api.split(7), [7, 9007199254740993n])
      }
    }
    assert.equal(unmarked.value, parent)
    for (const [index, client] of globals.entries()) {
      const link = (seed, value = row) => new WebAssembly.Instance(client, {host: {seed, strict: parent, row: value}}).exports
      assert.throws(() => link(derived), WebAssembly.LinkError)
      assert.throws(() => link(unmarked), WebAssembly.LinkError)
      const api = link(base)
      assert.equal(api.call(41), 42)
      if (index === globals.length - 1) assert.deepEqual(Object.keys(api), ['call'])
      else {
        assert.equal(api.copy.value, parent)
        assert.equal(api.direct.value, parent)
        assert.equal(api.saved.value, row.value)
        assert.equal(api.absent.value, null)
        assert.throws(() => link(base, plain), WebAssembly.LinkError)
        assert.throws(() => link(base, item), WebAssembly.LinkError)
      }
    }
    for (const [i, [source, ...readers]] of ancestry.entries()) {
      const {root, create} = new WebAssembly.Instance(source).exports
      const wrong = new WebAssembly.Instance(ancestry[1 - i][0]).exports
      const sub = create()
      for (const [j, binary] of readers.entries()) {
        const api = new WebAssembly.Instance(binary).exports
        assert.equal(api.child(sub), 91n)
        assert.throws(() => api.child(wrong.create()), TypeError)
        if (j === readers.length - 1) continue
        assert.equal(api.read(root()), 31)
        assert.equal(api.read(sub), 42)
        assert.equal(api.exact(root()), 1)
        assert.equal(api.exact(sub), 0)
        assert.equal(api.tag(root()), 4)
        assert.equal(api.tag(sub), 23)
        assert.equal(api.metadata(sub), api.detail(sub))
        assert.equal(api.widen(sub), api.detail(sub))
        assert.equal(api.discard(sub), 1)
        assert.equal(api['is-null'](sub), 0)
        assert.throws(() => api.metadata(null), WebAssembly.RuntimeError)
        assert.throws(() => api.discard(null), WebAssembly.RuntimeError)
        assert.throws(() => api['is-null'](null), WebAssembly.RuntimeError)
        assert.throws(() => api.detail(root()), TypeError)
        assert.throws(api.null, WebAssembly.RuntimeError)
      }
    }
    for (const binary of traps) assert.throws(() => new WebAssembly.Instance(binary), WebAssembly.RuntimeError)
    const [consumer, unlinked, metadata, selected, whole, forward, indirect, selectedSplit, allSplit, ...records] = descriptors
    for (const [index, binary] of records.entries()) {
      const api = new WebAssembly.Instance(binary).exports
      const relay = new WebAssembly.Instance(forward, {api}).exports
      assert.equal(relay.read, api.read)
      for (const client of [consumer, selected, whole, indirect]) {
        assert.equal(new WebAssembly.Instance(client, {api: relay}).exports.run(), 42)
      }
      assert.throws(() => new WebAssembly.Instance(unlinked, {api}), WebAssembly.LinkError)
      if (index === records.length - 1) continue
      assert.equal(new WebAssembly.Instance(metadata, {api}).exports.tag(), 17)
      assert.equal(api.read(api.instance.value), 31)
      assert.equal(api.info(api.instance.value), api.metadata.value)
      for (const provider of [selectedSplit, allSplit]) {
        const [n, tag, value] = new WebAssembly.Instance(provider).exports.split(api.instance.value)
        assert.equal(n, 31)
        assert.equal(tag, api.metadata.value)
        assert.equal(value, api.instance.value)
      }
      const tag = api.make(5)
      const made = api.create(tag)
      assert.equal(api.read(made), 42)
      assert.equal(api.info(made), tag)
      assert.equal(api.cast(made, tag), made)
      assert.equal(api.nullable(made, tag), made)
      assert.equal(api.nullable(null, tag), null)
      assert.equal(api.check(made, tag), 42)
      assert.equal(api.branch(made, tag), 51)
      assert.equal(api.branch(made, api.make(5)), 10)
      assert.equal(api.branch(null, tag), 10)
      assert.equal(api.miss(made, tag), 0)
      assert.equal(api.miss(null, tag), 1)
      assert.equal(api.miss(made, api.make(5)), 2)
      assert.equal(api.matches(made, tag), 1)
      assert.equal(api.matches(made, api.make(5)), 0)
      assert.equal(api.matches(null, tag), 0)
      assert.equal(api.different(made, tag), 0)
      assert.equal(api.different(made, api.make(5)), 1)
      assert.equal(api.different(null, tag), 0)
      for (const op of [api.branch, api.miss, api.matches, api.different]) assert.throws(() => op(null, null), WebAssembly.RuntimeError)
      // The same field value in a different descriptor does not satisfy the cast.
      for (const op of [api.cast, api.nullable, api.check]) {
        assert.throws(() => op(made, api.make(5)), WebAssembly.RuntimeError)
        assert.throws(() => op(made, null), WebAssembly.RuntimeError)
      }
      assert.throws(() => api.cast(null, tag), WebAssembly.RuntimeError)
      assert.throws(api['absent-tag'], WebAssembly.RuntimeError)
      assert.equal(api.read(api.zero(tag)), 0)
      assert.equal(api.tag(api.fresh()), 9)
      assert.equal(api.discard(tag), 1)
      for (const op of [api.create, api.zero, api.discard]) assert.throws(() => op(null), WebAssembly.RuntimeError)
      assert.equal(api.tag(api.metadata.value), 17)
      assert.equal(api.tag(api.make(5)), 5)
      assert.equal(api.absent(), null)
      assert.equal(api.ordinary(), 7)
    }
    for (const [index, client] of calls.entries()) {
      const api = new WebAssembly.Instance(client).exports
      assert.equal(api.direct(), 42)
      if (index === calls.length - 1) continue
      assert.throws(api.trap, WebAssembly.RuntimeError)
      // The failed call must evaluate its second argument before trapping.
      assert.equal(api.dynamic(api.read), 43)
      assert.equal(api.known(), 42)
      assert.equal(api.indirect(), 42)
    }
    for (const [index, client] of fields.entries()) {
      const api = new WebAssembly.Instance(client).exports
      assert.equal(api.read(), 42)
      if (index === fields.length - 1) continue
      assert.equal(api.packed(), 17)
      assert.equal(api.recursive(), 1)
      assert.equal(api.store(api.make), api.make)
      assert.equal(api.current(), null)
      api.assign(api.inc)
      assert.equal(api.current(), api.inc)
      assert.equal(api.apply(41), 42)
      assert.throws(() => api.assign(api.other), TypeError)
      api.clear()
      assert.equal(api.current(), null)
      assert.throws(() => api.apply(41), WebAssembly.RuntimeError)
      assert.equal(api.chain(), null)
      assert.equal(api.item(0), null)
      api.fill(1)
      assert.notEqual(api.item(0), null)
      assert.equal(api.item(0), api.item(1))
      assert.throws(() => api.fill(2), WebAssembly.RuntimeError)
    }
    for (const [index, client] of tables.entries()) {
      const link = rows => new WebAssembly.Instance(client, {host: {rows}}).exports
      for (const incompatible of [ordinaryRows, childRows, requiredRows]) {
        assert.throws(() => link(incompatible), WebAssembly.LinkError)
      }
      const fresh = new WebAssembly.Instance(provider).exports
      const api = link(fresh.rows)
      assert.equal(api.read(0), null)
      assert.equal(api.read(1), fresh.rows.get(1))
      if (index === tables.length - 1) continue
      assert.equal(api.value(1), 42)
      assert.equal(api.update(), 17)
      assert.equal(api.value(0), 11)
      assert.equal(api.packed(0), api.packed(1))
      assert.deepEqual([api.choose(0), api.choose(1)], [41, 37])
      assert.equal(api.value(0), 19)
      assert.throws(() => api.read(2), WebAssembly.RuntimeError)
    }
    // The children have identical layouts and a shared parent but different slots in one group.
    const link = target => new WebAssembly.Instance(target, {host: {empty}}).exports
    const sample = link(targets[0])
    const left = sample.left(), right = sample.right()
    for (const [index, target] of targets.entries()) {
      const api = link(target)
      assert.equal(api.take(null), null)
      assert.equal(api.take(left), left)
      assert.throws(() => api.take(right), WebAssembly.RuntimeError)
      if (index === targets.length - 1) continue
      const fresh = api['fresh-left'](), bytes = api['fresh-packed']()
      assert.equal(sample['left-only'](fresh), fresh)
      assert.equal(sample['packed-only'](bytes), bytes)
      assert.notEqual(api['fresh-packed'](), bytes)
      assert.equal(api['fresh-length'](), 1)
      assert.equal(api['left-only'](left), left)
      assert.throws(() => api['left-only'](right), WebAssembly.RuntimeError)
      assert.equal(api.widen(left), left)
      const packed = sample.packed()
      assert.equal(api['packed-only'](packed), packed)
      assert.equal(api['packed-only'](null), null)
      assert.throws(() => api['packed-only'](sample.open()), WebAssembly.RuntimeError)
      assert.equal(api.ordinary(left), 1)
      assert.equal(api.strict(left), 0)
      assert.equal(api.strict(sample.base()), 1)
      assert.equal(api.known(), 0)
      assert.equal(api.zero(), 1)
      assert.deepEqual([left, right, null].map(api.branch), [1, 0, 0])
      assert.deepEqual([left, right, null].map(api.miss), [0, 1, 0])
      assert.equal(api.array(sample.bytes()), 1)
      assert.equal(api.array(left), 0)
      assert.deepEqual([sample.open(), sample.packed(), sample.bytes()].map(api['is-open']), [1, 0, 0])
      assert.equal(api.call(parent), 42)
      assert.throws(() => api.call(child), WebAssembly.RuntimeError)
      assert.equal(api.slot(sample.second), sample.second)
      assert.throws(() => api.slot(sample.first), WebAssembly.RuntimeError)
      assert.equal(api.checked(parent), parent)
      assert.equal(api.stored(parent), parent)
      assert.equal(api.stored(null), null)
      assert.equal(api.wider(left), left)
      assert.equal(api.wider(null), null)
      assert.deepEqual(api.pair(parent), [parent, 7])
      assert.deepEqual(api.pair(null), [null, 7])
      const strict = check => new WebAssembly.Instance(contract, {host: {check, invoke: api.invoke}}).exports
      assert.throws(() => strict(api.loose), WebAssembly.LinkError)
      const client = strict(api.checked)
      assert.equal(client.run(parent), 42)
      assert.throws(() => client.run(child), WebAssembly.RuntimeError)
    }
  `], {input: JSON.stringify([[provider, contract, alias], clients, globals, targets, tables, fields, calls, descriptors, traps, ...ancestry].map(group =>
    group.map(bytes => Buffer.from(bytes).toString('base64'))))})
}

function checkImportedEntries(compile, assemble, recover, recoverAll) {
  const original = assemble(`(module
    (type $proc (func))
    (import "host" "mark" (func $mark (type $proc)))
    (global (export "seed") funcref ref.func $mark)
    (table 1 funcref)
    (elem (i32.const 0) func $mark)
    (func (export "test") (result i32) (local funcref)
      ref.func $mark local.set 0 local.get 0 ref.test (ref $proc))
    (func (export "direct") call $mark)
    (func (export "stored") i32.const 0 table.get ref.cast (ref $proc) call_ref $proc))`)
  let calls = 0
  const provider = assemble('(module (import "host" "tick" (func $tick)) (func (export "mark") call $tick))')
  const {mark} = new WebAssembly.Instance(new WebAssembly.Module(provider), {host: {tick() { calls++ }}}).exports
  const link = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {mark}}).exports
  const rebuilt = compile(recoverAll(original))
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = link(bytes)
    assert.equal(api.seed.value, mark)
    assert.equal(api.test(), 1)
    calls = 0
    assert.equal(api.direct(), undefined)
    assert.equal(api.stored(), undefined)
    assert.equal(calls, 2)
  }
  assert.equal(link(compile(recover(original, 'test'))).test(), 1)
  // A bare multi-result import erases the type needed by a typed table.
  const pair = assemble(`(module
    (type $split (func (result i32 i64)))
    (import "host" "split" (func $split (type $split)))
    (table (export "slots") 1 (ref null $split))
    (elem (i32.const 0) (ref $split) (ref.func $split))
    (func (export "read") (result i32 i64) i32.const 0 table.get call_ref $split))`)
  const foreign = assemble('(module (func (export "split") (result i32 i64) i32.const 7 i64.const 42))')
  const host = new WebAssembly.Instance(new WebAssembly.Module(foreign)).exports
  for (const bytes of [pair, compile(recoverAll(pair)), compile(recover(pair, 'read'))]) {
    const result = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
    if (result.slots) assert.equal(result.slots.get(0), host.split)
    assert.deepEqual(result.read(), [7, 42n])
  }

  // A dX unit callback still returns one i32 slot and its native entry returns none.
  const api = link(compile(`
(import/fn mark "host" "mark" [] unit/T)
(fn callback [] (FnRef unit/T) (ref/func mark))
(fn procedure [] (FnRef []) (ref/values mark))`))
  calls = 0
  assert.equal(api.procedure(), mark)
  assert.equal(api.procedure()(), undefined)
  assert.equal(api.callback()(), 0)
  assert.equal(calls, 2)
}

function checkErasedCasts(compile, assemble, recoverAll) {
  const original = assemble(`(module
    (import "host" "next" (func $next (result funcref)))
    (import "host" "mark" (func $mark))
    (func (export "accept") (result i32) call $next ref.test (ref null func))
    (func (export "present") (result i32) call $next ref.test (ref func))
    (func (export "maybe") (result funcref) call $next ref.cast (ref null func))
    (func (export "require") call $next ref.cast (ref func) drop call $mark)
    (func $answer (export "answer") (result i32) i32.const 42)
    (func (export "known") (result (ref func)) ref.func $answer ref.cast (ref func))
    (func (export "absent") (param nullfuncref) (result i32) local.get 0 ref.test (ref func)))`)
  const direct = compile(`
(import/fn next "host" "next" [] funcref)
(import/fn mark "host" "mark" [] unit/T)
(fn accept [] bool/T (ref/test funcref (next)))
(fn present [] bool/T (ref/test non-null-funcref (next)))
(fn maybe [] funcref (ref/cast funcref (next)))
(fn require [] unit/T (do (ref/cast non-null-funcref (next)) (mark)))
(fn answer [] i32/T 42)
(fn known [] non-null-funcref (ref/cast non-null-funcref (ref/func answer)))
(fn absent [(x (Nullable nofunc/T))] bool/T (ref/test non-null-funcref x))`)
  // Even a discarded non-null cast must trap before mark and call next exactly once.
  for (const bytes of [original, direct, compile(recoverAll(original)), compile(recoverAll(direct))]) {
    let value = null
    let calls = 0
    let marks = 0
    const host = {next() { calls++; return value }, mark() { marks++ }}
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
    assert.equal(api.known(), api.answer)
    assert.equal(api.absent(null), 0)
    for (value of [null, api.answer]) {
      calls = 0
      assert.equal(api.accept(), 1)
      assert.equal(calls, 1)
      assert.equal(api.present(), Number(value !== null))
      assert.equal(calls, 2)
      assert.equal(api.maybe(), value)
      assert.equal(calls, 3)
      if (value) api.require()
      else assert.throws(api.require, WebAssembly.RuntimeError)
      assert.equal(calls, 4)
      assert.equal(marks, Number(value !== null))
    }
  }
}

function checkCastBranches(compile, assemble, recover, recoverAll) {
  // The label widens the first argument on both paths, even when the branch is skipped.
  for (const op of ['br_on_cast', 'br_on_cast_fail']) {
    const fixture = cast => assemble(`(module
      (type $t (func))
      (func $value (export "value") (type $t))
      (func (export "run") (param funcref) (result funcref funcref)
        ref.func $value local.get 0 ${op} 0 funcref (ref $t)
        drop ${cast} call_ref $t
        ref.func $value local.get 0))`)
    const invalid = fixture('')
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), 'invalid')
    const valid = fixture('ref.cast (ref $t)')
    for (const bytes of [valid, compile(recoverAll(valid))]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (const value of [null, api.value, api.run]) assert.deepEqual(api.run(value), [api.value, value])
    }
  }

  const raw = assemble(`(module
    (type $left (func (result i32)))
    (type $right (func (param i32)))
    (import "host" "read" (func $read (result (ref null $left))))
    (func $answer (export "answer") (type $left) i32.const 42)
    (func (export "known") (result funcref)
      (block (result (ref $right))
        ref.func $answer br_on_cast 0 funcref (ref $right) return)
      drop ref.null func)
    (func (export "run") (result funcref)
      (block (result (ref func))
        call $read br_on_cast_fail 0 funcref (ref null $right)
        drop ref.null func return)))`)
  for (const bytes of [raw, compile(recoverAll(raw))]) {
    let calls = 0
    const host = {read: () => ++calls === 1 ? api.answer : null}
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host}).exports
    assert.equal(api.known(), api.answer)
    assert.equal(api.run(), api.answer)
    assert.equal(api.run(), null)
    assert.equal(calls, 2)
  }
}

function checkFunctionCycles(compile, assemble, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const [types, next] of [
    ['(type $left (func (result (ref $left))))', 'left'],
    ['(rec (type $left (func (result (ref $right)))) (type $right (func (result (ref $left)))))', 'right'],
  ]) {
    const raw = assemble(`(module ${types} ${types.replaceAll('$', '$peer-')}
      (func $left (export "left") (type $left) ref.func $${next})
      ${next === 'left' ? '' : '(func $right (export "right") (type $peer-right) ref.func $left)'}
      (table 1 funcref) (elem (i32.const 0) func $left)
      (func (export "run") (param (ref $left)) (result (ref $${next})) local.get 0 return_call_ref $peer-left)
      (func (export "slot") (result (ref $${next})) i32.const 0 call_indirect (type $peer-left)))`)
    const provider = load(raw)
    const source = recoverAll(raw)
    assert.equal(source.match(/\(fn\/type /g)?.length, next === 'left' ? 1 : 2)
    const rebuilt = compile(source)
    for (const bytes of [raw, rebuilt, compile(recoverAll(rebuilt))]) {
      const api = load(bytes)
      assert.equal(api.left()(), api.left)
      assert.equal(api.slot(), api[next])
      for (const {run} of [api, load(compile(recover(bytes, 'run')))]) {
        assert.equal(run(provider.left), provider[next])
        if (next === 'right') assert.throws(() => run(provider.right), TypeError)
      }
    }
  }

  // An anonymous wrapper must preserve the same identity checks as its named result.
  const hidden = assemble(`(module
    (type $data (struct (field i32)))
    (type $inner (func (param (ref $data)) (result (ref null $inner))))
    (type $outer (func (result (ref null $inner))))
    (func (export "run") (param funcref) (result i32) local.get 0 ref.test (ref $outer)))`)
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'run'), 'invalid')
}

function checkSubtypeBoundaries(compile, assemble, recover, recoverAll) {
  const types = `(type $base (sub (func (param eqref) (result anyref))))
    (type $child (sub final $base (func (param anyref) (result (ref i31)))))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${types}
    (func $child (export "child") (type $child) i32.const 42 ref.i31)
    (func (export "base") (type $base) ref.null any)
    (func (export "supply") (result (ref $child)) ref.func $child))`))).exports
  const original = assemble(`(module ${types}
    (import "api" "supply" (func $supply (result (ref $child))))
    (func (export "run") (param (ref $child)) (result anyref)
      ref.null eq local.get 0 call_ref $base)
    (func (export "tail") (param (ref null $child)) (result anyref)
      ref.null eq local.get 0 return_call_ref $base)
    (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0)
    (func (export "maybe") (param (ref null $child)) (result (ref null $base)) local.get 0)
    (func (export "get") (result (ref $child)) call $supply))`)
  const client = new WebAssembly.Module(assemble(`(module ${types}
    (import "dx" "get" (func $get (result (ref $child))))
    (import "dx" "up" (func $up (param (ref $child)) (result (ref $base))))
    (import "dx" "run" (func $run (param (ref $child)) (result anyref)))
    (func (export "invoke") (result anyref) call $get call $run)
    (func (export "viaParent") (result anyref) ref.null eq call $get call $up call_ref $base))`))
  const rebuilt = compile(recoverAll(original))
  for (const [bytes, whole] of [
    [original, true], [rebuilt, true], [compile(recoverAll(rebuilt)), true],
    [compile(recover(original, 'run')), false],
  ]) {
    const dx = new WebAssembly.Instance(new WebAssembly.Module(bytes), {api: provider}).exports
    assert.equal(dx.run(provider.child), 42)
    assert.throws(() => dx.run(provider.base), TypeError)
    if (!whole) {
      assert.deepEqual(Object.keys(dx), ['run'])
      continue
    }
    assert.equal(dx.tail(provider.child), 42)
    assert.throws(() => dx.tail(null), WebAssembly.RuntimeError)
    assert.equal(dx.up(provider.child), provider.child)
    assert.equal(dx.maybe(null), null)
    assert.equal(dx.maybe(provider.child), provider.child)
    const linked = new WebAssembly.Instance(client, {dx}).exports
    assert.equal(linked.invoke(), 42)
    assert.equal(linked.viaParent(), 42)
  }
  for (const body of [
    '(result (ref $child)) local.get 0',
    '(result (ref i31)) ref.null any local.get 0 call_ref $child',
    '(result (ref i31)) ref.null any local.get 0 return_call_ref $child',
  ]) {
    const bad = assemble(`(module ${types} (func (export "bad") (param (ref $base)) ${body}))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'invalid')
  }
  // Matching child signatures are interchangeable only when the parents also match.
  const duplicate = input => assemble(`(module ${types}
    (type $other (sub (func (param ${input}) (result anyref))))
    (type $copy (sub final $other (func (param anyref) (result (ref i31)))))
    (func (export "run") (param (ref $child)) (result (ref i31))
      ref.null any local.get 0 call_ref $copy))`)
  const copy = duplicate('eqref')
  const source = recover(copy, 'run')
  assert.equal(source.split(':wasm/parent ').length - 1, 1)
  for (const bytes of [copy, compile(source)]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(provider.child), 42)
  }
  const unrelated = duplicate('i31ref')
  assert.equal(WebAssembly.validate(unrelated), false)
  assert.equal(recover(unrelated, 'run'), 'invalid')
  // The child signature alone hides a nominal record in its parent.
  const hidden = `(type $record (struct (field i32)))
    (type $base (sub (func (param (ref null $record)))))
    (type $child (sub final $base (func (param anyref))))`
  for (const signature of ['(type $child)', '(param (ref $child))']) {
    const raw = assemble(`(module ${hidden}
      (import "api" "use" (func $use ${signature})) (export "use" (func $use)))`)
    assert.equal(WebAssembly.validate(raw), true)
    assert.equal(recover(raw, 'use'), 'signature')
  }
}

function checkLocalSubtypes(compile, assemble, recover, recoverAll) {
  const unused = assemble(`(module
    (type $base (sub (func)))
    (func (type $base))
    (func (export "ok") (result i32) i32.const 42))`)
  const all = recoverAll(unused)
  const selected = recover(unused, 'ok')
  assert.match(all, /:wasm\/open/)
  assert.doesNotMatch(selected, /:wasm\/open/)
  for (const source of [all, selected]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports.ok(), 42)
  }

  const make = (op, local, init, input = 'local.get 0', param = 'anyref') => assemble(`(module
    (type $base (sub (func (param eqref) (result anyref))))
    (type $mid (sub $base (func (param eqref) (result eqref))))
    (type $child (sub final $mid (func (param ${param}) (result (ref i31)))))
    (func $callback (type $child) local.get 0 ref.is_null ref.i31)
    (elem declare func $callback)
    (func (export "run") (param eqref) (result anyref) (local ${local})
      ${init} ${input} local.get 1 ${op} $base))`)
  for (const op of ['call_ref', 'return_call_ref']) {
    for (const local of ['(ref $child)', '(ref null $child)', '(ref $base)']) {
      const original = make(op, local, 'ref.func $callback local.set 1')
      const source = local === '(ref $base)' ? recoverAll(original) : recover(original, 'run')
      assert.match(source, /:wasm\/open :wasm\/parent /)
      assert.match(source, /:wasm\/type /)
      const rebuilt = compile(source)
      const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
      assert.match(wat, /\(sub final 1 \(func \(param anyref\)/)
      assert.match(wat, new RegExp('\\b' + op + ' 0\\b'))
      for (const bytes of [original, rebuilt]) {
        const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
        assert.equal(run(null), 1)
        assert.equal(run(42), 0)
      }
    }
    const empty = make(op, '(ref null $child)', '')
    for (const bytes of [empty, compile(recover(empty, 'run'))]) {
      assert.throws(() => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(null), WebAssembly.RuntimeError)
    }
    const bad = make(op, '(ref $child)', 'ref.func $callback local.set 1', 'ref.null any')
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), 'invalid')
    const narrow = make(op, '(ref $child)', 'ref.func $callback local.set 1', 'local.get 0', '(ref eq)')
    assert.equal(WebAssembly.validate(narrow), false)
    assert.equal(recover(narrow, 'run'), 'signature')
  }
}

function checkContravariantCalls(compile, assemble, recover) {
  const make = (op, callee, operand) => assemble(`(module
    (type $base (sub (func (param eqref (ref i31)) (result anyref))))
    (type $middle (sub $base (func (param eqref eqref) (result eqref))))
    (type $child (sub final $middle (func (param anyref anyref) (result (ref i31)))))
    (import "env" "observe" (func $observe (param i32) (result i32)))
    (func $child (type $child)
      local.get 0 ref.is_null if (result (ref i31))
        local.get 1 ref.cast (ref i31)
      else
        local.get 0 ref.cast (ref i31)
      end)
    (elem declare func $child)
    (func (export "run") (result anyref)
      ${operand}
      i32.const 17 call $observe ref.i31
      ${callee} ${op} $base))`)
  for (const op of ['call_ref', 'return_call_ref']) {
    for (const callee of ['ref.func $child', 'ref.null $child']) {
      for (const [input, expected, trace] of [
        ['i32.const 9 call $observe ref.i31', 9, [9, 17]],
        ['ref.null eq', 17, [17]],
      ]) {
        const original = make(op, callee, input)
        const rebuilt = compile(recover(original, 'run'))
        if (op === 'return_call_ref' && callee === 'ref.func $child') {
          assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /\breturn_call /)
        }
        for (const binary of [original, rebuilt]) {
          const seen = []
          const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
            env: {observe(n) { seen.push(n); return n }},
          }).exports
          if (callee === 'ref.func $child') assert.equal(run(), expected)
          else assert.throws(() => run(), WebAssembly.RuntimeError)
          assert.deepEqual(seen, trace)
        }
      }
      // The child accepts anyref, but the declared call requires eqref.
      const bad = make(op, callee, 'ref.null any')
      assert.equal(WebAssembly.validate(bad), false)
      assert.equal(recover(bad, 'run'), 'invalid')
    }
  }
  for (const [parent, child] of [['anyref', 'eqref'], ['eqref', '(ref eq)'], ['eqref', 'externref']]) {
    const bad = assemble(`(module
      (type $base (sub (func (param ${parent}))))
      (type $child (sub final $base (func (param ${child}))))
      (func $child (type $child))
      (elem declare func $child)
      (func (export "run") i32.const 1 ref.i31 ref.func $child call_ref $base))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), 'invalid')
  }
}

function checkCovariantCalls(compile, assemble, recover) {
  const make = (types, body, result, call) => assemble(`(module
    ${types}
    (func $provide (type $child) ${body})
    (elem declare func $provide)
    (func (export "run") (result ${result}) ref.func $provide ${call}))`)
  const base = '(type $base (sub (func (result anyref))))'
  const child = '(type $child (sub final $base (func (result eqref))))'
  const payload = 'i32.const 12 ref.i31'
  for (const [types, body, result, expected] of [
    [base + child, payload, 'anyref', 12],
    [base + child, 'ref.null eq', 'anyref', null],
    [base + '(type $middle (sub $base (func (result eqref))))' +
      '(type $child (sub final $middle (func (result (ref i31)))))', payload, 'anyref', 12],
    ['(type $base (sub (func (result i32 eqref))))' +
      '(type $child (sub final $base (func (result i32 (ref i31)))))',
      'i32.const 7 ' + payload, 'i32 eqref', [7, 12]],
    ['(type $base (sub (func (result i32 eqref))))' +
      '(type $child (sub final $base (func (result i32 (ref i31)))))',
      'i32.const 7 ' + payload, 'i32 anyref', [7, 12]],
  ]) {
    for (const op of ['call_ref', 'return_call_ref']) {
      const original = make(types, body, result, op + ' $base')
      const rebuilt = compile(recover(original, 'run'))
      const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
      if (op === 'return_call_ref') assert.match(wat, /\breturn_call /)
      for (const binary of [original, rebuilt]) {
        assert.deepEqual(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(), expected)
      }
    }
  }
  for (const op of ['call_ref', 'return_call_ref']) {
    const typedNull = result => assemble(`(module ${base} ${child}
      (func (export "run") (result ${result}) ref.null $child ${op} $base))`)
    const original = typedNull('anyref')
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.throws(() => run(), WebAssembly.RuntimeError)
    }
    if (op === 'return_call_ref') {
      const invalid = typedNull('eqref')
      assert.equal(WebAssembly.validate(invalid), false)
      assert.equal(recover(invalid, 'run'), 'signature')
    }
  }
  // The child can produce eqref, but the caller only knows the parent's anyref.
  for (const op of ['call_ref', 'return_call_ref']) {
    const bad = make(base + child, payload, 'eqref', op + ' $base')
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), op === 'call_ref' ? 'invalid' : 'signature')
  }
  for (const types of [
    base + '(type $child (sub (func (result eqref))))',
    '(type $base (func (result anyref)))' + child,
    '(type $base (sub (func (result (ref eq)))))' + child,
    '(type $base (sub (func (result eqref))))' +
      '(type $middle (sub $base (func (result anyref))))' +
      '(type $child (sub final $middle (func (result eqref))))',
    base + '(type $middle (sub $base (func (result i31ref))))' +
      '(type $child (sub final $middle (func (result eqref))))',
  ]) {
    const bad = make(types, payload, 'anyref', 'call_ref $base')
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), 'invalid')
  }
}

function checkMultipleTailResults(compile, assemble, recover) {
  // The table cannot contain the requested signature, but the caller must still accept its results.
  const mismatch = result => assemble(`(module
    (type $slot (func (result i32)))
    (type $call (func (result i32 eqref)))
    (table 1 (ref null $slot))
    (func (export "run") (result ${result})
      i32.const 0 return_call_indirect (type $call)))`)
  for (const result of ['i32 externref', 'i32']) {
    const bad = mismatch(result)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), 'signature')
  }
  const narrowing = assemble(`(module
    (type $get (func (result i32 anyref)))
    (func (export "run") (param (ref $get)) (result i32 eqref)
      local.get 0 return_call_ref $get))`)
  assert.equal(WebAssembly.validate(narrowing), false)
  assert.equal(recover(narrowing, 'run'), 'signature')
  const trapping = mismatch('i32 anyref')
  for (const binary of [trapping, compile(recover(trapping, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.throws(() => run(), WebAssembly.RuntimeError)
  }

  for (const [actual, expected, body, values] of [
    ['i32 eqref', 'i32 anyref', 'i32.const 1 i32.const 12 ref.i31', [1, 12]],
    ['(ref i31) eqref i64', 'eqref anyref i64', 'i32.const 4 ref.i31 ref.null eq i64.const 9', [4, null, 9n]],
  ]) {
    const make = (result, instruction) => assemble(`(module
      (type $get (func (result ${actual})))
      (func $get (export "get") (type $get) ${body})
      (table 1 funcref)
      (elem (i32.const 0) func $get)
      (func (export "run") (param (ref null $get)) (result ${result}) ${instruction}))`)
    for (const [instruction, op] of [
      ['return_call $get', /\breturn_call /],
      ['i32.const 0 return_call_indirect (type $get)', /\breturn_call_indirect /],
      ['ref.func $get return_call_ref $get', /\breturn_call /],
      ['local.get 0 return_call_ref $get', /\breturn_call_ref /],
      ['block local.get 0 return_call_ref $get end unreachable', /\breturn_call_ref /],
    ]) {
      const original = make(expected, instruction)
      const provider = new WebAssembly.Instance(new WebAssembly.Module(original)).exports.get
      const rebuilt = compile(recover(original, 'run'))
      const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
      assert.match(wat, op)
      assert.doesNotMatch(wat, /struct\.(new|get)/)
      for (const binary of [original, rebuilt]) {
        const run = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run
        assert.deepEqual(run(provider), values)
        if (instruction.startsWith('local')) assert.throws(() => run(null), WebAssembly.RuntimeError)
      }
    }
    for (const wrong of ['i32', expected.replace('anyref', '(ref i31)')]) {
      for (const call of ['return_call $get', 'local.get 0 return_call_ref $get',
        'ref.null $get return_call_ref $get', 'i32.const 0 return_call_indirect (type $get)']) {
        const bad = make(wrong, call)
        assert.equal(WebAssembly.validate(bad), false)
        assert.equal(recover(bad, 'run'), 'signature')
      }
    }
  }
}

function checkTailResults(compile, assemble, recover) {
  // A static conversion must not leave a cast after the tail call.
  for (const [type, create, result] of [
    ['(struct (field i32))', 'i32.const 12 struct.new $item', 'structref'],
    ['(array (mut i32))', 'i32.const 2 array.new_default $item', 'arrayref'],
  ]) {
    const original = assemble(`(module
      (type $item ${type})
      (type $get (func (result (ref $item))))
      (func $get (type $get) ${create})
      (elem declare func $get)
      (func (export "run") (result ${result}) ref.func $get return_call_ref $get))`)
    const rebuilt = compile(recover(original, 'run'))
    const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
    assert.match(wat, /\breturn_call /)
    assert.doesNotMatch(wat, /ref\.cast/)
    for (const binary of [original, rebuilt]) {
      assert.notEqual(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(), null)
    }
  }
  const module = (result, caller, callee) => assemble(`(module
    (type $get (func (result ${result})))
    (func $get (export "get") (type $get) i32.const 12 ref.i31)
    (elem declare func $get)
    (func (export "run") (param (ref null $get)) (result ${caller})
      ${callee} return_call_ref $get))`)
  for (const callee of ['ref.func $get', 'local.get 0', 'ref.null $get', 'ref.null nofunc']) {
    const direct = callee === 'ref.func $get'
    const dynamic = callee === 'local.get 0'
    for (const [result, caller] of [['eqref', 'anyref'], ['(ref i31)', 'eqref'], ['(ref eq)', 'eqref']]) {
      const original = module(result, caller, callee)
      const provider = new WebAssembly.Instance(new WebAssembly.Module(original)).exports.get
      const rebuilt = compile(recover(original, 'run'))
      const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
      if (direct) assert.match(wat, /\breturn_call /)
      if (dynamic) assert.match(wat, /\breturn_call_ref /)
      for (const binary of [original, rebuilt]) {
        const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
        if (direct || dynamic) assert.equal(run(provider), 12)
        else assert.throws(() => run(provider), WebAssembly.RuntimeError)
        if (direct) assert.equal(run(null), 12)
        else assert.throws(() => run(null), WebAssembly.RuntimeError)
      }
    }
    for (const [result, caller] of [['anyref', 'eqref'], ['eqref', '(ref eq)'], ['eqref', 'externref']]) {
      const bad = module(result, caller, callee)
      assert.equal(WebAssembly.validate(bad), false)
      assert.equal(recover(bad, 'run'), 'signature', callee)
    }
  }
}

function checkExpansion(compile, assemble, recover) {
  // Each factory returns the previous one, ending in a function that produces 42.
  const chain = count => Array.from({length: count}, (_, i) =>
    `(type $t${i} (func (result ${i ? '(ref $t' + (i - 1) + ')' : 'i32'})))`).join('\n')
  const provider = assemble(`(module ${chain(17)}
    ${Array.from({length: 17}, (_, i) =>
      `(func $f${i} (export "f${i}") (type $t${i}) ${i ? 'ref.func $f' + (i - 1) : 'i32.const 42'})`).join('\n')})`)
  const {f15, f16} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  const consumer = count => assemble(`(module ${chain(count)}
    (func (export "run") (param (ref $t${count - 1})) (result i32)
      local.get 0 ${Array.from({length: count}, (_, i) => 'call_ref $t' + (count - i - 1)).join(' ')}))`)
  const deep = consumer(16)
  const source = recover(deep, 'run')
  assert.ok(source.includes('(FnRef '.repeat(16) + 'i32/T' + ')'.repeat(16)), source)
  for (const bytes of [deep, compile(source)]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(f15), 42)
  }
  const beyond = consumer(17)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(beyond)).exports.run(f16), 42)
  assert.equal(recover(beyond, 'run'), 'depth 16')
  const type = '(FnRef '.repeat(17) + 'i32/T' + ')'.repeat(17)
  const identity = compile(`(fn keep [(f ${type})] ${type} f)`)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(identity)).exports.keep(f16), f16)

  // Eight references to a 511-parameter function cost 4096, even at different indices.
  const wide = extra => assemble(`(module
    (type $left (func (param ${'i32 '.repeat(511)})))
    (type $right (func (param ${'i32 '.repeat(511)})))
    (func (export "run") (param ${'(ref $left) (ref $right) '.repeat(4)}${extra ? '(ref $left)' : ''})))`)
  const full = wide(false)
  const tooWide = wide(true)
  assert.ok(WebAssembly.validate(full))
  assert.ok(WebAssembly.validate(tooWide))
  assert.equal(recover(full, 'run').match(/i32\/T/g)?.length, 4088)
  assert.equal(recover(tooWide, 'run'), 'size 4096')

  // A leaf costs one node and each fork costs three plus both expanded children.
  // Ten forks cost 4093 even though only eleven type indices appear in the module.
  const tree = Array.from({length: 10}, (_, i) =>
    `(type $b${i + 1} (func (param (ref $b${i}) (ref $b${i}))))`).join('\n')
  const branch = extra => assemble(`(module (type $b0 (func)) ${tree}
    (type $copy (func))
    (func (export "run") (param (ref $b10) (ref $copy)) (result ${'(ref null $b0) '.repeat(extra)})
      ${'ref.null $b0 '.repeat(extra)}))`)
  const exact = branch(2)
  assert.ok(WebAssembly.validate(exact))
  const expanded = recover(exact, 'run')
  assert.ok(expanded.includes('(FnRef '.repeat(11) + '[])'))
  assert.ok(WebAssembly.validate(compile(expanded)))
  const overflow = branch(3)
  assert.ok(WebAssembly.validate(overflow))
  assert.equal(recover(overflow, 'run'), 'size 4096')
}

function checkGroupLimits(assemble, recover) {
  const chain = Array.from({length: 17}, (_, i) =>
    `(rec (type $t${i} (func (result ${i ? '(ref $t' + (i - 1) + ')' : 'i32'}))) (type (func)))`)
  const nested = (count, reverse) => {
    const params = Array.from({length: count}, (_, i) => `(ref $t${i})`)
    if (reverse) params.reverse()
    return assemble(`(module ${chain.slice(0, count).join(' ')}
      (func (export "run") (param ${params.join(' ')})))`)
  }
  // Visit the innermost type first to warm the cache or the outermost to start cold.
  for (const reverse of [true, false]) {
    assert.equal(recover(nested(16, reverse), 'run').match(/\(wasm\/rec /g)?.length, 16)
    assert.equal(recover(nested(17, reverse), 'run'), 'depth 16')
  }
  // A back edge closes the current path without expanding its first member again.
  const ring = n => assemble(`(module (rec ${Array.from({length: n}, (_, i) =>
    `(type (func (result (ref ${(i + 1) % n}))))`).join(' ')})
    (func (export "run") (type 0) unreachable))`)
  assert.equal(recover(ring(16), 'run').match(/\(fn\/type /g)?.length, 16)
  assert.equal(recover(ring(17), 'run'), 'depth 16')
  // Each reference costs 510 parameters and two function declarations.
  const wide = count => assemble(`(module
    (rec (type $wide (func (param ${'i32 '.repeat(510)}))) (type (func)))
    (func (export "run") (param ${'(ref $wide) '.repeat(count)})))`)
  assert.equal(recover(wide(8), 'run').match(/\(wasm\/rec /g)?.length, 1)
  assert.equal(recover(wide(9), 'run'), 'size 4096')
  // Eight copies cost 4096 including three declarations, the array element and 508 fields.
  const mixed = count => assemble(`(module
    (rec (type $f (func)) (type (array i32)) (type (struct (field ${'i32 '.repeat(508)}))))
    (func (export "run") (param ${'(ref $f) '.repeat(count)})))`)
  assert.equal(recover(mixed(8), 'run').match(/\(wasm\/rec /g)?.length, 1)
  assert.equal(recover(mixed(9), 'run'), 'size 4096')
  // The array field and the initial declaration each expand the 254-parameter callback.
  const linked = count => assemble(`(module
    (rec (type $f (func (param ${'i32 '.repeat(254)}))) (type (array (ref null $f))))
    (func (export "run") (param ${'(ref $f) '.repeat(count)})))`)
  assert.equal(recover(linked(8), 'run').match(/\(wasm\/rec /g)?.length, 1)
  assert.equal(recover(linked(9), 'run'), 'size 4096')
  const field = count => assemble(`(module
    (rec (type $f (func))
      ${Array.from({length: count - 1}, (_, i) => `(type (func (param (ref ${i}))))`).join(' ')}
      (type (struct (field (ref ${count - 1})))))
    (func (export "run") (type $f)))`)
  assert.equal(recover(field(15), 'run').match(/\(fn\/type /g)?.length, 15)
  assert.equal(recover(field(16), 'run'), 'depth 16')
}

function checkSiblingBoundaries(compile, assemble, recover, recoverAll) {
  const types = `(rec (type $run (func (param (ref $read)) (result i32)))
    (type $read (func (result i32))) (type $other (func (result i32))))`
  const provider = assemble(`(module ${types}
    (func (export "run") (type $run) local.get 0 call_ref $read)
    (func (export "read") (type $read) i32.const 42)
    (func (export "other") (type $other) i32.const 17))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  const client = assemble(`(module ${types}
    (import "api" "run" (func $f (type $run)))
    (import "api" "read" (func $r (type $read)))
    (table 1 funcref) (elem (i32.const 0) func $f) (elem declare func $r)
    (func (export "direct") (result i32) ref.func $r call $f)
    (func (export "indirect") (result i32) ref.func $r i32.const 0 call_indirect (type $run))
    (func (export "tail") (result i32) ref.func $r i32.const 0 return_call_indirect (type $run)))`)
  for (const [bytes, whole] of [[client, true], [compile(recoverAll(client)), true], [compile(recover(client, 'indirect')), false]]) {
    const module = new WebAssembly.Module(bytes)
    const link = read => new WebAssembly.Instance(module, {api: {run: api.run, read}}).exports
    const exports = link(api.read)
    assert.equal(exports.indirect(), 42)
    if (whole) {
      assert.equal(exports.direct(), 42)
      assert.equal(exports.tail(), 42)
    }
    assert.throws(() => link(api.other), WebAssembly.LinkError)
  }

  // A nested nominal record still needs a package identity at either boundary.
  const privateTypes = `(type $record (struct (field i32)))
    (rec (type $run (func (param (ref null $read))))
      (type $read (func (result (ref $record)))))`
  const imported = assemble(`(module ${privateTypes}
    (import "api" "run" (func $f (type $run)))
    (func (export "run") ref.null $read call $f))`)
  const indirect = assemble(`(module ${privateTypes} (table 1 funcref)
    (func (export "run") ref.null $read i32.const 0 call_indirect (type $run)))`)
  assert.ok(WebAssembly.validate(imported))
  assert.ok(WebAssembly.validate(indirect))
  assert.equal(recover(imported, 'run'), 'signature')
  assert.equal(recover(indirect, 'run'), 'unsupported call')
}

function checkSiblingCallbacks(compile, assemble, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const forward of [true, false]) {
    const read = '(type $read (func (result i32)))'
    const run = `(type $run (func (param (ref ${forward ? '' : 'null '}$read)) (result i32)))`
    const group = `(rec ${forward ? run + read : read + run}
      (type $keep (func (param (ref null $read)) (result (ref null $read)))))`
    const provider = assemble(`(module ${group} ${group.replaceAll('$', '$copy')}
      (func (export "run") (type $run) local.get 0 ${forward ? 'call_ref' : 'return_call_ref'} $read)
      (func (export "read") (type $copyread) i32.const 42)
      (func (export "keep") (type $copykeep) local.get 0))`)
    const original = load(provider)
    const source = recoverAll(provider)
    assert.equal(source.match(/\(wasm\/rec /g)?.length, 1)
    const selected = {}
    for (const name of ['run', 'read', 'keep']) {
      const one = recover(provider, name)
      assert.equal(one.match(/\(fn\/type /g)?.length, 3)
      selected[name] = load(compile(one))[name]
    }
    for (const api of [load(compile(source)), selected]) {
      assert.equal(api.run(original.read), 42)
      assert.equal(original.run(api.read), 42)
      assert.equal(api.keep(original.read), original.read)
      assert.equal(api.keep(null), null)
      assert.throws(() => api.run(null), forward ? TypeError : WebAssembly.RuntimeError)
    }
  }
  const group = target => `(rec (type (func)) (type (func)) (type (func (param (ref ${target})))))`
  const distinct = assemble(`(module ${group(0)} ${group(4)} ${group('null 6')}
    (func (export "a") (type 2)) (func (export "b") (type 5)) (func (export "c") (type 8)))`)
  const source = recoverAll(distinct)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 3)
  assert.ok(WebAssembly.validate(compile(source)))
}

function checkFunctionGroups(compile, assemble, recover, recoverAll) {
  const types = `(rec (type $left (func (result i32))) (type $right (func (result i32))))
    (type $plain (func (result i32)))`
  const provider = assemble(`(module ${types}
    (func (export "left") (type $left) i32.const 10)
    (func (export "right") (type $right) i32.const 12)
    (func (export "plain") (type $plain) i32.const 20))`)
  const client = assemble(`(module ${types}
    (import "api" "left" (func $a (type $left)))
    (import "api" "right" (func $b (type $right)))
    (import "api" "plain" (func $c (type $plain)))
    (table 2 funcref)
    (elem (i32.const 0) func $a $b)
    (func (export "sum") (result i32)
      i32.const 0 call_indirect (type $left)
      i32.const 1 call_indirect (type $right) i32.add call $c i32.add)
    (func (export "wrong") (result i32) i32.const 0 call_indirect (type $right))
    (func (export "invoke") (param (ref $right)) (result i32) local.get 0 return_call_ref $right))`)
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const selected = {}
  for (const name of ['left', 'right', 'plain']) {
    const source = recover(provider, name)
    assert.equal(source.match(/\(fn\/type /g)?.length ?? 0, name === 'plain' ? 0 : 2)
    selected[name] = load(compile(source))[name]
  }
  const whole = recoverAll(provider)
  assert.equal(whole.match(/\(wasm\/rec /g).length, 1)
  const repeated = assemble(`(module ${types}
    (rec (type $a (func (result i32))) (type $b (func (result i32))))
    (func (export "left") (type $a) i32.const 10)
    (func (export "right") (type $right) i32.const 12)
    (func (export "plain") (type $plain) i32.const 20))`)
  const merged = recoverAll(repeated)
  assert.equal(merged.match(/\(wasm\/rec /g).length, 1)
  const providers = [load(provider), load(compile(whole)), selected, load(compile(merged))]
  // Selecting a supported member must still validate every sibling.
  for (const sibling of ['(sub (func (param (ref null 2))))', '(func (result (ref 2)))', '(struct)']) {
    const original = assemble(`(module (rec (type $first (func)) (type (func)) (type ${sibling}))
      (func (export "first") (type $first)))`)
    assert.ok(WebAssembly.validate(original))
    const selected = recover(original, 'first')
    assert.equal(selected.match(/\(fn\/type /g)?.length, sibling === '(struct)' ? 2 : 3)
    assert.ok(WebAssembly.validate(compile(selected)))
  }
  for (const [bytes, complete] of [[client, true], [compile(recoverAll(client)), true], [compile(recover(client, 'sum')), false]]) {
    const module = new WebAssembly.Module(bytes)
    for (const api of providers) {
      const link = imports => new WebAssembly.Instance(module, {api: imports}).exports
      const {sum, wrong, invoke} = link(api)
      assert.equal(sum(), 42)
      assert.throws(() => link({...api, left: api.right, right: api.left}), WebAssembly.LinkError)
      assert.throws(() => link({...api, left: api.plain}), WebAssembly.LinkError)
      if (complete) {
        assert.throws(wrong, WebAssembly.RuntimeError)
        assert.equal(invoke(api.right), 12)
        assert.throws(() => invoke(api.left), TypeError)
      }
    }
  }
}

function checkMixedFunctionGroups(compile, assemble, recover, recoverAll) {
  const group = `(rec
    (type $buf (sub (array (mut i16))))
    (type $read (sub (func (param i32) (result i32))))
    (type $base (sub (struct (field (mut i8)))))
    (type $entry (sub final $base (struct (field (mut i8)) (field i32))))
    (type $data (sub final $buf (array (mut i16))))
    (type $child (sub final $read (func (param i32) (result i32))))
    (type $other (func (param i32) (result i32))))`
  const provider = assemble(`(module ${group} ${group.replaceAll('$', '$copy')}
    ${group.replaceAll('$', '$wide').replaceAll('i8', 'i16')}
    (table 1 (ref null $entry))
    (func (export "read") (type $copychild) local.get 0 i32.const 2 i32.add)
    (func (export "other") (type $other) local.get 0)
    (func (export "wide") (type $widechild) local.get 0)
    (func (export "plain") (param i32) (result i32) local.get 0)
    (func (export "make") (result anyref) i32.const 0 i32.const 42 struct.new $entry)
    (func (export "data") (result anyref) i32.const 42 array.new_fixed $copydata 1))`)
  const client = assemble(`(module ${group}
    (import "api" "read" (func $f (type $read)))
    (table 1 funcref) (elem (i32.const 0) func $f)
    (func (export "run") (result i32) i32.const 40 i32.const 0 call_indirect (type $read))
    (func (export "wrong") (result i32) i32.const 40 i32.const 0 call_indirect (type $other))
    (func (export "field") (param anyref) (result i32) local.get 0 ref.cast (ref $entry) struct.get $entry 1)
    (func (export "item") (param anyref) (result i32) local.get 0 ref.cast (ref $data) i32.const 0 array.get_u $data))`)
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const one = recover(provider, 'read')
  assert.equal(one.match(/\(wasm\/rec /g)?.length, 1)
  assert.match(one, /:wasm\/type /)
  const whole = recoverAll(provider)
  assert.equal(whole.match(/\(wasm\/rec /g)?.length, 2)
  const rebuilt = compile(whole)
  const selected = load(compile(one))
  const run = compile(recover(client, 'run'))
  const wrong = compile(recover(client, 'wrong'))
  for (const bytes of [provider, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = load(bytes)
    for (const module of [client, run]) {
      const link = read => load(module, {api: {read}})
      assert.equal(link(api.read).run(), 42)
      assert.equal(link(selected.read).run(), 42)
      for (const wrong of [api.other, api.wide, api.plain]) {
        assert.throws(() => link(wrong), WebAssembly.LinkError)
      }
    }
    for (const module of [client, wrong]) assert.throws(load(module, {api}).wrong, WebAssembly.RuntimeError)
    const {field, item} = load(client, {api})
    assert.equal(field(api.make()), 42)
    assert.equal(item(api.data()), 42)
  }

  // A hidden sibling still contributes to the selected function's identity.
  for (const [siblings, valid] of [
    ['(type (array (ref null $next))) (type $next (func))', true],
    ['(type (struct (field (ref null $next)))) (type $next (func))', true],
    ['(type (func (param (ref $a)))) (type $a (array i32))', true],
    ['(type $a (array (ref null $a)))', true],
    ['(type $a (sub (array i32))) (type (sub final $a (array i64)))', false],
    ['(type $a (struct)) (type (sub final $a (struct)))', false],
  ]) {
    const bytes = assemble(`(module (rec (type $f (func)) ${siblings}) (func (export "f") (type $f)))`)
    assert.equal(WebAssembly.validate(bytes), valid)
    if (!valid) assert.equal(recover(bytes, 'f'), 'signature')
    else {
      const receiver = assemble(`(module (rec (type $f (func)) ${siblings})
        (import "api" "f" (func $f (type $f))) (func (export "run") call $f))`)
      for (const api of [load(compile(recover(bytes, 'f'))), load(compile(recoverAll(bytes)))]) {
        load(receiver, {api}).run()
      }
    }
  }
}

function checkRecursiveMembers(compile, assemble, recover, recoverAll) {
  const row = '(type $row (struct (field (mut (ref $visit))) (field i32)))'
  const rows = '(type $rows (array (mut (ref null $row))))'
  const callback = '(func (param (ref $row)) (result (ref $rows)))'
  const group = `(rec ${row} ${rows} (type $visit ${callback}) (type $other ${callback}))`
  const provider = assemble(`(module ${group} ${group.replaceAll('$', '$copy')}
    (func $visit (export "visit") (type $copyvisit) local.get 0 array.new_fixed $rows 1)
    (func (export "other") (type $other) local.get 0 array.new_fixed $rows 1)
    (func (export "make") (param i32) (result (ref $row))
      ref.func $visit local.get 0 struct.new $copyrow)
    (func (export "run") (param (ref $row)) (result i32)
      local.get 0 local.get 0 struct.get $copyrow 0 call_ref $visit
      i32.const 0 array.get $copyrows struct.get $row 1))`)
  const client = types => new WebAssembly.Module(assemble(`(module ${types}
    (import "api" "visit" (func (type $visit))))`))
  const accept = client(group)
  const swapped = client(group.replace(`${row} ${rows}`, `${rows} ${row}`))
  const changed = client(group.replace('(ref $visit)', '(ref $other)'))
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const original = load(provider)
  const source = recoverAll(provider)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 1)
  const rebuilt = compile(source)
  const selected = {}
  for (const name of Object.keys(original)) selected[name] = load(compile(recover(provider, name)))[name]
  for (const api of [original, selected, load(rebuilt), load(compile(recoverAll(rebuilt)))]) {
    assert.equal(api.run(original.make(42)), 42)
    assert.equal(original.run(api.make(43)), 43)
    new WebAssembly.Instance(accept, {api})
    assert.throws(() => new WebAssembly.Instance(accept, {api: {visit: api.other}}), WebAssembly.LinkError)
    for (const wrong of [swapped, changed]) {
      assert.throws(() => new WebAssembly.Instance(wrong, {api}), WebAssembly.LinkError)
    }
  }

  const bad = assemble(`(module ${group}
    (func (export "write") (param (ref $row) (ref $other))
      local.get 0 local.get 1 struct.set $row 0))`)
  assert.equal(WebAssembly.validate(bad), false)
  assert.equal(recover(bad, 'write'), 'invalid')
}

function checkEarlierMembers(compile, assemble, recover, recoverAll) {
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const group = `(rec
    (type $inc (func (param i32) (result i32)))
    (type $dec (func (param i32) (result i32)))
    (type $box (struct (field (ref $inc)) (field (ref $dec))))
    (type $other (struct (field (ref $inc)) (field (ref $dec))))
    (type $rows (array (mut (ref null $box))))
    (type $apply (func (param (ref $box) (ref null $rows)) (result i32)))
    (type $factory (func (result (ref $box))))
    (type $invoke (func (param (ref $apply)) (result i32))))`
  // Only one target position changes between groups of otherwise identical signatures and fields.
  const changedParam = group.replace('(param (ref $box)', '(param (ref $other)')
  const changedField = group.replace('(field (ref $inc))', '(field (ref $dec))')
  const provider = assemble(`(module ${group} ${group.replaceAll('$', '$copy')}
    ${changedParam.replaceAll('$', '$arg')} ${changedField.replaceAll('$', '$field')}
    (func $inc (export "inc") (type $copyinc) local.get 0 i32.const 1 i32.add)
    (func $dec (type $dec) local.get 0 i32.const 1 i32.sub)
    (elem declare func $dec)
    (func $make (export "make") (type $factory) ref.func $inc ref.func $dec struct.new $copybox)
    (func (export "apply") (type $copyapply) i32.const 41 local.get 0 struct.get $box 0 call_ref $inc)
    (func (export "invoke") (type $invoke) call $make ref.null $rows local.get 0 call_ref $copyapply)
    (func (export "arg") (type $arginc) local.get 0)
    (func (export "field") (type $fieldinc) local.get 0))`)
  const client = assemble(`(module ${group}
    (import "api" "inc" (func $inc (type $inc)))
    (func (export "run") (result i32) i32.const 41 call $inc))`)
  const original = load(provider)
  const source = recoverAll(provider)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 3)
  const whole = compile(source)
  const selected = {}
  for (const name of Object.keys(original)) selected[name] = load(compile(recover(provider, name)))[name]
  for (const api of [original, load(whole), load(compile(recoverAll(whole))), selected]) {
    const link = inc => load(client, {api: {inc}})
    assert.equal(link(api.inc).run(), 42)
    assert.throws(() => link(api.arg), WebAssembly.LinkError)
    assert.throws(() => link(api.field), WebAssembly.LinkError)
    assert.equal(api.apply(original.make(), null), 42)
    assert.equal(original.apply(api.make(), null), 42)
    assert.equal(api.invoke(original.apply), 42)
    assert.equal(original.invoke(api.apply), 42)
  }
  // A hidden sibling signature needs a nominal record identity even though the import itself takes an integer.
  assert.equal(recover(client, 'run'), 'signature')

  // Storing a callback in an array leaves its own signature suitable for importing.
  const storage = '(rec (type $inc (func (param i32) (result i32))) (type $array (array (ref null $inc))))'
  const callback = assemble(`(module ${storage}
    (func (export "inc") (type $inc) local.get 0 i32.const 1 i32.add))`)
  const use = assemble(`(module ${storage}
    (import "api" "inc" (func $inc (type $inc))) (elem declare func $inc)
    (func (export "run") (result i32)
      i32.const 41 ref.func $inc array.new_fixed $array 1 i32.const 0 array.get $array call_ref $inc))`)
  for (const bytes of [use, compile(recover(use, 'run'))]) {
    for (const api of [load(callback), load(compile(recover(callback, 'inc')))]) {
      assert.equal(load(bytes, {api}).run(), 42)
    }
    assert.throws(() => load(bytes, {api: original}), WebAssembly.LinkError)
  }

  const inherited = mutable => `(rec
    (type $base (sub (func (result i32))))
    (type $child (sub final $base (func (result i32))))
    (type $box (sub (struct (field ${mutable ? '(mut (ref null $base))' : '(ref null $base)'}))))
    (type $derived (sub final $box (struct (field ${mutable ? '(mut (ref $child))' : '(ref $child)'})))))`
  for (const mutable of [false, true]) {
    const bytes = assemble(`(module ${inherited(mutable)}
      (func $child (export "child") (type $child) i32.const 42)
      (func (export "make") (result (ref $derived)) ref.func $child struct.new $derived)
      (func (export "run") (param (ref $box)) (result i32) local.get 0 struct.get $box 0 call_ref $base))`)
    assert.equal(WebAssembly.validate(bytes), !mutable)
    if (mutable) assert.equal(recover(bytes, 'child'), 'signature')
    else {
      const api = load(compile(recoverAll(bytes)))
      assert.equal(api.run(load(bytes).make()), 42)
      assert.equal(load(bytes).run(api.make()), 42)
    }
  }
}

function checkEarlierStorage(compile, assemble, recover, recoverAll) {
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const outside = assemble(`(module (type $outside (sub (array i32)))
    (rec (type $f (func)) (type (array (ref null $outside))) (type (sub final $outside (array i32))))
    (func (export "f") (type $f)))`)
  assert.ok(WebAssembly.validate(outside))
  assert.equal(load(compile(recover(outside, 'f'))).f(), undefined)
  const roots = `(rec
    (type $first (func (result i32)))
    (type $a (sub (struct (field i32)))) (type $b (sub (struct (field i32))))
    (type $box (sub (struct (field (ref null $a)))))
    (type $array (sub (array i32))))`
  const group = `(rec
    (type $run (func (result i32)))
    (type $sibling (func (param (ref $a)) (result (ref null $array))))
    (type $child (sub final $a (struct (field i32))))
    (type $narrow (sub final $box (struct (field (ref $child)))))
    (type $entries (array (ref null $array)))
    (type $row (sub final $array (array i32))))`
  // Resolve the duplicate first so the narrowed field must find the canonical parent of the child.
  const source = `(module ${roots.replaceAll('$', '$other')}${roots}${group}
    (func (export "first") (type $otherfirst) i32.const 41)
    (func (export "run") (type $run) i32.const 42)
    (func (export "make") (param i32) (result (ref $narrow))
      local.get 0 struct.new $child struct.new $narrow)
    (func (export "read") (param (ref $box)) (result i32)
      local.get 0 struct.get $box 0 struct.get $a 0))`
  const bytes = assemble(source)
  const consumer = types => assemble(`(module ${roots}${types}
    (import "api" "run" (func (type $run))) (export "run" (func 0)))`)
  const right = consumer(group)
  const wrong = consumer(group.replace('(param (ref $a))', '(param (ref $b))'))
  const original = load(bytes)
  const whole = recoverAll(bytes)
  assert.equal(whole.match(/\(wasm\/rec /g)?.length, 2)
  const rebuilt = compile(whole)
  const copies = [original, load(rebuilt), load(compile(recoverAll(rebuilt)))]
  for (const api of copies) {
    assert.equal(api.read(original.make(41)), 41)
    assert.equal(original.read(api.make(42)), 42)
  }
  for (const api of [...copies, load(compile(recover(bytes, 'run')))]) {
    assert.equal(load(right, {api}).run(), 42)
    assert.throws(() => load(wrong, {api}), WebAssembly.LinkError)
  }
  assert.equal(recover(right, 'run'), 'signature')
  const invalid = assemble(source.replace('sub final $a ', 'sub final $b '))
  assert.equal(WebAssembly.validate(invalid), false)
  assert.equal(recover(invalid, 'run'), 'signature')
}

function checkGroupSubtypes(compile, assemble, recover, recoverAll) {
  // The parent's argument comes from a later sibling and the child widens it to any function.
  const group = (a, b, c, parent = a, final = 'final') => `(rec
    (type $${a} (sub (func (param (ref $${c})) (result anyref))))
    (type $${b} (sub ${final} $${parent} (func (param (ref func)) (result (ref i31)))))
    (type $${c} (func)))`
  const types = group('base', 'child', 'later') + group('again', 'copy', 'next')
  const provider = assemble(`(module ${types}
    ${group('other', 'derived', 'third', 'base')}
    ${group('open', 'extend', 'fourth', 'open', '')}
    (type $leaf (sub final $extend (func (param (ref func)) (result (ref i31)))))
    (func $leaf (export "leaf") (type $leaf) i32.const 17 ref.i31)
    (func $child (export "child") (type $child) i32.const 42 ref.i31)
    (func (export "base") (type $again) ref.null any)
    (func (export "other") (type $other) ref.null any)
    (func (export "open") (type $open) ref.null any)
    (global (export "deep") (ref $open) (ref.func $leaf))
    (global (export "wide") (ref $base) (ref.func $child)))`)
  const client = assemble(`(module ${types}
    (import "api" "base" (func $base (type $base)))
    (import "api" "child" (func $child (type $copy)))
    (func $later (type $later)) (elem declare func $later)
    (table 1 (ref null $child))
    (elem (i32.const 0) (ref $child) (ref.func $child))
    (func (export "indirect") (result anyref) ref.func $later i32.const 0 call_indirect (type $base))
    (func (export "run") (param (ref $child)) (result anyref) ref.func $later local.get 0 call_ref $base)
    (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0)
    (func (export "cast") (param funcref) (result (ref $base)) local.get 0 ref.cast (ref $base))
    (func (export "is") (param funcref) (result i32) local.get 0 ref.test (ref $again)))`)
  const source = recoverAll(provider)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 3)
  assert.equal(recover(provider, 'other').match(/\(wasm\/rec /g)?.length, 2)
  const rebuilt = compile(source)
  const clients = [
    [new WebAssembly.Module(client), true],
    [new WebAssembly.Module(compile(recoverAll(client))), true],
    [new WebAssembly.Module(compile(recover(client, 'indirect'))), false],
  ]
  for (const bytes of [provider, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.wide.value, api.child)
    assert.equal(api.deep.value, api.leaf)
    for (const [module, whole] of clients) {
      const link = imports => new WebAssembly.Instance(module, {api: imports}).exports
      const dx = link(api)
      assert.equal(dx.indirect(), 42)
      if (!whole) {
        assert.deepEqual(Object.keys(dx), ['indirect'])
        continue
      }
      assert.equal(dx.run(api.child), 42)
      assert.equal(dx.up(api.child), api.child)
      assert.equal(dx.cast(api.child), api.child)
      assert.equal(dx.is(api.child), 1)
      // Changing only a sibling's parent or finality must change every slot's identity.
      for (const base of [api.other, api.open]) {
        assert.equal(dx.is(base), 0)
        assert.throws(() => dx.cast(base), WebAssembly.RuntimeError)
        assert.throws(() => link({...api, base}), WebAssembly.LinkError)
      }
    }
  }

  for (const op of ['call_ref', 'return_call_ref']) {
    const bytes = assemble(`(module
      (rec (type $parent (sub (func (result i32))))
        (type $child (sub final $parent (func (result i32)))))
      (func (export "run") (result i32) ref.null $child ${op} $parent))`)
    for (const code of [bytes, compile(recover(bytes, 'run'))]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(code)).exports
      assert.throws(() => run(), WebAssembly.RuntimeError)
    }
  }

  // Identical candidate parents in different slots also give the group distinct identities.
  const siblings = parent => `(rec (type (sub (func))) (type (sub (func))) (type (sub final ${parent} (func))))`
  const slots = assemble(`(module ${siblings(0)} ${siblings(4)}
    (func $f (type 3)) (elem declare func $f)
    (func (export "is") (result i32) ref.func $f ref.test (ref 0)))`)
  for (const bytes of [slots, compile(recover(slots, 'is'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.is(), 0)
  }
}

function checkRecordGroupSubtypes(compile, assemble, recover, recoverAll) {
  // Duplicate parent groups give the same child two different raw parent indices.
  const pair = label => `(rec
    (type $p${label} (sub (func (result i32))))
    (type $r${label} (sub (struct (field (ref $p${label}))))))`
  const group = (label, field = '') => `(rec
    (type $g${label} (sub final $p${label} (func (result i32))))
    (type (sub final $r${label} (struct (field (ref $g${label})) ${field}))))`
  const types = pair('a') + pair('b') + group('a') + group('b')
  const provider = assemble(`(module ${types} ${pair('c')} ${group('c', '(field i32)')}
    (func $f (export "f") (type $gb) i32.const 42)
    (func (export "other") (type $gc) i32.const 7)
    (global (export "alias") (ref $ga) (ref.func $f)))`)
  const client = assemble(`(module ${types}
    (import "api" "f" (func $child (type $ga)))
    (import "api" "f" (func $parent (type $pb)))
    (func (export "run") (result i32) call $parent)
    (func (export "same") (param funcref) (result i32) local.get 0 ref.test (ref $gb)))`)
  const source = recoverAll(provider)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 3)
  const rebuilt = compile(source)
  const clients = [client, compile(recoverAll(client))].map(input => new WebAssembly.Module(input))
  for (const bytes of [provider, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.alias.value, api.f)
    for (const module of clients) {
      const {run, same} = new WebAssembly.Instance(module, {api}).exports
      assert.equal(run(), 42)
      assert.equal(same(api.f), 1)
      assert.equal(same(api.other), 0)
      assert.throws(() => new WebAssembly.Instance(module, {api: {f: api.other}}), WebAssembly.LinkError)
    }
  }
  // The companion record affects identity but the function signature controls what can cross a boundary.
  const probe = shape => assemble(`(module (rec (type $f (func ${shape})) (type $r (struct (field (ref $f)))))
    (func (export "is") (param funcref) (result i32) local.get 0 ref.test (ref $f)))`)
  const plain = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
    (rec (type $f (func)) (type (struct (field (ref $f)))))
    (func (export "member") (type $f)))`))).exports
  const target = probe('')
  for (const bytes of [target, compile(recover(target, 'is'))]) {
    const {is} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(is(plain.member), 1)
    assert.equal(is(null), 0)
  }
  const hidden = probe('(param (ref $r))')
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'is'), 'invalid')

  // A sibling cannot change a mutable field's type when it inherits from a record.
  const bad = assemble(`(module ${pair('a').replace('(field (ref $pa))', '(field (mut (ref $pa)))')}
    ${group('a').replace('(field (ref $ga))', '(field (mut (ref $ga)))')}
    (func (export "f") (type $ga) i32.const 42))`)
  assert.equal(WebAssembly.validate(bad), false)
  assert.equal(recover(bad, 'f'), 'signature')
}

function checkGroupVariance(compile, assemble, recover, recoverAll) {
  // The child widens the argument and narrows the result along a concrete parent chain.
  for (const [layout, make, setup = ''] of [
    ['(struct)', 'struct.new $b'],
    ['(array i32)', 'i32.const 0 array.new_default $b'],
    ['(func)', 'ref.func $make', '(func $make (type $b)) (elem declare func $make)'],
  ]) {
    // An earlier use can intern an equivalent parent with a different index.
    const aliases = `(type $a (sub ${layout})) (type $copy (sub ${layout})) (type $b (sub final $copy ${layout}))`
    const parent = '(type $parent (sub (func (param (ref $b)) (result (ref null $a)))))'
    const child = '(type $child (sub final $parent (func (param (ref null $a)) (result (ref $b)))))'
    const pair = `${parent} ${child}`
    const groups = [`${aliases} (rec ${pair})`]
    // The inherited field narrows to its own sibling even when the callback switches position.
    const root = '(type $owner (sub (struct (field (ref $parent)))))'
    const leaf = '(type (sub final $owner (struct (field (ref $child)))))'
    groups.push(`${aliases} (rec ${parent} ${root}) (rec ${leaf} ${child})`,
      `${aliases} (rec ${root} ${parent}) (rec ${child} ${leaf})`)
    // A later sibling must be checked without reentering the unfinished group.
    if (layout === '(func)') groups.push(`(rec ${pair} (type $a (sub (func))) (type $b (sub final $a (func))))`)
    for (const types of groups) {
      const original = assemble(`(module ${types} ${setup}
        (func (export "prime") (param (ref $a)))
        (func (export "produce") (type $child) ${make}))`)
      const client = new WebAssembly.Module(assemble(`(module ${types}
        (import "api" "produce" (func $produce (type $parent)))
        (import "api" "produce" (func $exact (type $child)))
        ${setup}
        (func (export "run") (result i32) ${make} call $produce ref.test (ref $b)))`))
      const rebuild = source => {
        assert.match(source, /:wasm\/parent /)
        return compile(source)
      }
      for (const bytes of [original, rebuild(recover(original, 'produce')), rebuild(recoverAll(original))]) {
        const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
        assert.equal(new WebAssembly.Instance(client, {api}).exports.run(), 1)
        assert.notEqual(api.produce(null), null)
      }
    }
  }
}

function checkGroupParents(compile, assemble, recover) {
  const typed = types => assemble(`(module (rec ${types}) (func (export "run") (type 0) unreachable))`)
  for (const types of [
    '(type (func)) (type (sub final 0 (func)))',
    '(type (sub (func))) (type (sub final 1 (func)))',
    '(type (sub (func))) (type (sub final 2 (func))) (type (sub (func)))',
    '(type (sub (func))) (type (sub final 0 (func))) ' +
      '(type (sub (func (param (ref 0))))) (type (sub final 2 (func (param (ref 1)))))',
    '(type (sub (func))) (type (sub final 0 (func))) ' +
      '(type (sub (func (result (ref 0))))) (type (sub final 2 (func (result (ref null 1)))))',
    '(type (sub (func))) (type (sub final 65535 (func)))',
    '(type (sub (func (param (ref null 0))))) (type (sub final 0 (func (param (ref null 1)))))',
    '(type (sub (func (param anyref)))) (type (sub final 0 (func (param eqref))))',
    '(type (sub (func (result eqref)))) (type (sub final 0 (func (result anyref))))',
  ]) {
    const bad = typed(types)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), 'signature')
  }
  const dataParent = assemble(`(module (type $data (sub (struct)))
    (rec (type $f (func)) (type (sub final $data (func)))) (func (export "run") (type $f)))`)
  assert.equal(WebAssembly.validate(dataParent), false)
  assert.equal(recover(dataParent, 'run'), 'signature')

  // A valid Wasm signature can close a cycle through its child's parent edge.
  const cycle = typed('(type (sub (func (param (ref 1))))) (type (sub final 0 (func (param funcref))))')
  assert.ok(WebAssembly.validate(cycle))
  assert.ok(WebAssembly.validate(compile(recover(cycle, 'run'))))

  // A child inherits identity requirements even from a sibling of its parent.
  const hidden = `(type $record (struct (field i32)))
    (rec (type $base (sub (func))) (type (func (param (ref $record)))))
    (type $child (sub final $base (func)))`
  for (const [body, error] of [
    ['(import "api" "run" (func $f (type $child))) (export "run" (func $f))', 'signature'],
    ['(table 1 funcref) (func (export "run") i32.const 0 call_indirect (type $base))', 'unsupported call'],
    ['(func (export "run") (param funcref) (result i32) local.get 0 ref.test (ref $base))', 'invalid'],
  ]) {
    const bytes = assemble(`(module ${hidden} ${body})`)
    assert.ok(WebAssembly.validate(bytes))
    assert.equal(recover(bytes, 'run'), error)
  }

  const chain = count => typed(Array.from({length: count}, (_, i) =>
    `(type (sub ${i ? i - 1 : ''} (func)))`).join(' '))
  assert.equal(recover(chain(16), 'run').match(/:wasm\/parent /g)?.length, 15)
  assert.equal(recover(chain(17), 'run'), 'depth 16')
  // Expanding three declarations and their ancestors costs six copies of one node and 681 parameters.
  const shape = `(func (param ${'i32 '.repeat(681)}))`
  const wide = n => typed(`(type (sub ${shape})) (type (sub 0 ${shape})) (type (sub final 1 ${shape}))
    (type (func (param ${'i32 '.repeat(n)})))`)
  assert.equal(recover(wide(3), 'run').match(/:wasm\/parent /g)?.length, 2)
  assert.equal(recover(wide(4), 'run'), 'size 4096')
}

function checkRecursiveSignatures(compile, assemble, recover, recoverAll) {
  const group = (name, slot) => `(rec
    (type $node_${name} (struct (field (ref $visit_${name}))))
    (type $visit_${name} (func (param (ref $node_${name}) ${slot}) (result ${slot}))))`
  const step = '(type $step (func (param i32) (result i32)))'
  const cases = [['required', '(ref $step)'], ['optional', '(ref null $step)'], ['wide', '(ref $wide)']]
  const original = assemble(`(module ${step} (type $wide (func (param i64) (result i32)))
    ${cases.map(args => group(...args)).join(' ')}
    ${cases.map(([name]) => `
      (func (export "keep_${name}") (type $visit_${name}) local.get 1)
      (func (export "dispatch_${name}") (type $visit_${name})
        local.get 0 local.get 1 local.get 0 struct.get $node_${name} 0 return_call_ref $visit_${name})`).join(' ')})`)
  const source = recoverAll(original)
  assert.equal(source.match(/\(struct /g)?.length, 3, source)
  const rebuilt = compile(source)
  const providers = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  for (const [name, slot] of cases.slice(0, 2)) {
    const client = new WebAssembly.Module(assemble(`(module ${step} ${group(name, slot)}
      (import "lib" "keep" (func $keep (type $visit_${name})))
      (import "lib" "dispatch" (func $dispatch (type $visit_${name})))
      (elem declare func $keep)
      (func (export "inc") (type $step) local.get 0 i32.const 1 i32.add)
      (func (export "run") (param ${slot}) (result ${slot})
        ref.func $keep struct.new $node_${name} local.get 0 call $dispatch))`))
    const selected = compile(recover(original, 'keep_' + name))
    const keep = new WebAssembly.Instance(new WebAssembly.Module(selected)).exports['keep_' + name]
    for (const provider of providers) {
      const dispatch = provider['dispatch_' + name]
      const api = new WebAssembly.Instance(client, {lib: {keep, dispatch}}).exports
      assert.equal(api.run(api.inc), api.inc)
      assert.equal(api.run(api.inc)(41), 42)
      if (name === 'optional') assert.equal(api.run(null), null)
      else assert.throws(() => api.run(null), TypeError)
      for (const [other] of cases) {
        if (other === name) continue
        const lib = {keep: provider['keep_' + other], dispatch}
        assert.throws(() => new WebAssembly.Instance(client, {lib}), WebAssembly.LinkError)
      }
    }
  }

  // The field contributes one level and all nested uses share its expansion allowance.
  const record = (prefix, extra) => assemble(`(module ${prefix}
    (rec (type $node (struct (field (ref $cb))))
         (type $cb (func (param (ref $node) ${extra}))))
    (func (export "run") (param (ref $node)) (result i32) i32.const 1))`)
  const chain = Array.from({length: 16}, (_, i) =>
    `(type $t${i} (func (result ${i ? '(ref $t' + (i - 1) + ')' : 'i32'})))`).join(' ')
  const boundary = recover(record(chain, '(ref $t14)'), 'run')
  assert.ok(boundary.includes('(FnRef '.repeat(15) + 'i32/T' + ')'.repeat(15)), boundary)
  assert.ok(WebAssembly.validate(compile(boundary)))
  assert.equal(recover(record(chain, '(ref $t15)'), 'run'), 'depth 16')
  // Eleven units for the field plus five expansions of 817 units each.
  const wide = '(type $wide (func (param ' + 'i32 '.repeat(816) + ')))'
  const inputs = '(ref $wide) '.repeat(5) + 'i32 '.repeat(4)
  assert.equal(recover(record(wide, inputs), 'run').match(/i32\/T/g)?.length, 4085)
  assert.equal(recover(record(wide, inputs + 'i32'), 'run'), 'size 4096')

  // Each visitor uses 512 units even when several positions share its canonical group.
  const visitors = extra => assemble(`(module
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param (ref $node) ${'i32 '.repeat(510)}))))
    (type $empty (func))
    (func (export "run") (param ${'(ref $visit) '.repeat(8)} ${extra}) i32.const 0 drop))`)
  assert.equal(recover(visitors(''), 'run').match(/i32\/T/g)?.length, 9 * 510)
  assert.equal(recover(visitors('(ref $empty)'), 'run'), 'size 4096')

  // The factory and the visitor each consume one level before the inner chain.
  const factory = inner => assemble(`(module ${chain}
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param (ref $node) (ref ${inner})))))
    (type $make (func (result (ref $visit))))
    (func (export "run") (param (ref $make)) (result i32) i32.const 1))`)
  assert.ok(WebAssembly.validate(compile(recover(factory('$t13'), 'run'))))
  assert.equal(recover(factory('$t14'), 'run'), 'depth 16')
}

function checkSubtypeTables(compile, assemble, recover, recoverAll) {
  const types = `(type $base (sub (func (param eqref) (result anyref))))
    (type $child (sub final $base (func (param anyref) (result (ref i31)))))`
  // The indirect call alone must resolve the child and its ancestors.
  const empty = assemble(`(module ${types}
    (table 1 funcref)
    (func (export "run") (result (ref i31)) ref.null any i32.const 0 call_indirect (type $child)))`)
  const source = recover(empty, 'run')
  assert.match(source, /:wasm\/parent /)
  for (const bytes of [empty, compile(source)]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.throws(() => run(), WebAssembly.RuntimeError)
  }
  const provider = assemble(`(module ${types}
    (func $answer (type $child) i32.const 42 ref.i31)
    (func $base (type $base) ref.null any)
    (table $t (export "t") 3 (ref null $base))
    (elem (table $t) (i32.const 0) (ref $child) (ref.func $answer))
    (elem (table $t) (i32.const 1) (ref $base) (ref.func $base))
    (func (export "run") (param i32) (result anyref)
      ref.null eq local.get 0 call_indirect $t (type $base))
    (func (export "narrow") (param i32) (result (ref i31))
      ref.null any local.get 0 return_call_indirect $t (type $child)))`)
  const client = assemble(`(module ${types}
    (import "api" "t" (table $t 3 (ref null $base)))
    (func $other (type $child) i32.const 17 ref.i31)
    (elem declare func $other)
    (func (export "read") (param i32) (result anyref)
      ref.null eq local.get 0 table.get $t call_ref $base)
    (func (export "set") (param i32) local.get 0 ref.func $other table.set $t))`)
  const wrong = new WebAssembly.Module(assemble(`(module ${types}
    (import "api" "t" (table 3 (ref null $child))))`))
  const clients = [client, compile(recoverAll(client))].map(bytes => new WebAssembly.Module(bytes))
  const rebuilt = compile(recoverAll(provider))
  for (const bytes of [provider, rebuilt, compile(recoverAll(rebuilt))]) {
    const input = execFileSync('wasm-tools', ['strip', '--all'], {input: bytes})
    const wat = execFileSync('wasm-tools', ['print'], {input, encoding: 'utf8'})
    assert.match(wat, /\(elem .*\(ref 1\) \(ref.func /)
    assert.match(wat, /\bcall_indirect \(type 0\)/)
    assert.match(wat, /\breturn_call_indirect \(type 1\)/)
    const module = new WebAssembly.Module(bytes)
    for (const consumer of clients) {
      const api = new WebAssembly.Instance(module).exports
      assert.throws(() => new WebAssembly.Instance(wrong, {api}), WebAssembly.LinkError)
      const {read, set} = new WebAssembly.Instance(consumer, {api}).exports
      assert.equal(read(0), 42)
      assert.equal(api.run(1), null)
      assert.equal(api.narrow(0), 42)
      assert.throws(() => api.narrow(1), WebAssembly.RuntimeError)
      for (const index of [2, 3]) {
        for (const f of [read, api.run, api.narrow]) assert.throws(() => f(index), WebAssembly.RuntimeError)
      }
      set(1)
      assert.equal(api.narrow(1), 17)
      assert.equal(api.run(1), 17)
      assert.throws(() => set(3), WebAssembly.RuntimeError)
    }
  }
  const selected = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(provider, 'run')))).exports
  assert.deepEqual(Object.keys(selected), ['run'])
  assert.equal(selected.run(0), 42)
  const initialized = assemble(`(module ${types}
    (func $first (type $child) i32.const 1 ref.i31)
    (func $next (type $child) i32.const 2 ref.i31)
    (global $seed (ref $child) (ref.func $next))
    (table $t (export "t") 3 (ref null $base) (ref.func $first))
    (elem (table $t) (i32.const 0) (ref $base) (ref.func $next) (global.get $seed))
    (elem $p (ref $child) (ref.func $next))
    (func (export "load") i32.const 2 i32.const 0 i32.const 1 table.init $t $p))`)
  for (const bytes of [initialized, compile(recoverAll(initialized))]) {
    const {t, load} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const values = () => [0, 1, 2].map(i => t.get(i)(null))
    assert.deepEqual(values(), [2, 2, 1])
    load()
    assert.deepEqual(values(), [2, 2, 2])
  }
  for (const [slot, segment] of [['$child', '$base'], ['$base', '$child']]) {
    const bad = assemble(`(module ${types}
      (func $f (type $base) ref.null any)
      (table $t (export "t") 1 (ref null ${slot}))
      (elem (table $t) (i32.const 0) (ref ${segment}) (ref.func $f)))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 't'), 'unsupported table 0')
  }
}

function checkSubtypeGlobals(compile, assemble, recover, recoverAll) {
  const types = `(type $base (sub (func (param eqref) (result anyref))))
    (type $child (sub final $base (func (param anyref) (result (ref i31)))))`
  const definitions = `${types}
    (func $child (type $child) i32.const 42 ref.i31)
    (func $base (type $base) ref.null any)
    (elem declare func $base $child)`
  const original = assemble(`(module ${definitions}
    (global $saved (export "saved") (ref $base) (ref.func $child))
    (global $seed (ref $child) (ref.func $child))
    (global (export "erased") funcref (ref.func $child))
    (global $slot (export "slot") (mut (ref null $base)) (global.get $seed))
    (func (export "run") (result anyref) ref.null eq global.get $saved call_ref $base)
    (func (export "call") (result anyref) ref.null eq global.get $slot return_call_ref $base)
    (func (export "clear") ref.null $child global.set $slot))`)
  const consumer = assemble(`(module ${types}
    (import "api" "saved" (global $saved (ref $base)))
    (import "api" "slot" (global $slot (mut (ref null $base))))
    (func (export "invoke") (result anyref) ref.null eq global.get $saved call_ref $base)
    (func (export "set") (param (ref $child)) local.get 0 global.set $slot)
    (func (export "reset") global.get $saved global.set $slot))`)
  const narrow = new WebAssembly.Module(assemble(`(module ${types}
    (import "api" "saved" (global (ref $child))))`))
  const alternate = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${types}
    (func (export "other") (type $child) i32.const 17 ref.i31))`))).exports.other
  const clients = [consumer, compile(recoverAll(consumer))].map(bytes => new WebAssembly.Module(bytes))
  const rebuilt = compile(recoverAll(original))
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const module = new WebAssembly.Module(bytes)
    for (const client of clients) {
      const api = new WebAssembly.Instance(module).exports
      assert.throws(() => new WebAssembly.Instance(narrow, {api}), WebAssembly.LinkError)
      const {invoke, set, reset} = new WebAssembly.Instance(client, {api}).exports
      assert.equal(invoke(), 42)
      assert.equal(api.erased.value, api.saved.value)
      assert.equal(api.run(), 42)
      assert.equal(api.call(), 42)
      api.clear()
      assert.throws(() => api.call(), WebAssembly.RuntimeError)
      set(alternate)
      assert.equal(api.call(), 17)
      reset()
      assert.equal(api.call(), 42)
    }
  }
  for (const name of ['run', 'saved', 'slot']) {
    const selected = compile(recover(original, name))
    const api = new WebAssembly.Instance(new WebAssembly.Module(selected)).exports
    assert.deepEqual(Object.keys(api), [name])
    if (name === 'run') assert.equal(api.run(), 42)
    else assert.equal(api[name].value(null), 42)
  }
  const wrongStore = assemble(`(module ${definitions}
    (global $slot (mut (ref $child)) (ref.func $child))
    (func (export "run") ref.func $base global.set $slot))`)
  assert.equal(WebAssembly.validate(wrongStore), false)
  assert.equal(recover(wrongStore, 'run'), 'invalid')
  const wrong = assemble(`(module ${definitions}
    (global $saved (ref $base) (ref.func $child))
    (func (export "run") (result anyref) ref.null eq global.get $saved call_ref $child))`)
  assert.equal(WebAssembly.validate(wrong), false)
  assert.equal(recover(wrong, 'run'), 'invalid')
  for (const body of [
    '(global (export "bad") (ref $child) (ref.func $base))',
    '(global (export "bad") (ref null $child) (ref.null $base))',
    '(global (ref $base) (ref.func $child)) (global (export "bad") (ref $child) (global.get 0))',
  ]) {
    const bad = assemble(`(module ${definitions} ${body})`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'unsupported global type')
    assert.equal(recoverAll(bad), 'unsupported global type')
  }
}

// Selecting a global checks the entire initializer chain even when no function reads it.
function checkGlobalChain(compile, assemble, recover, recoverAll) {
  const count = 4096
  const copies = Array.from({length: count}, (_, i) => `(global (ref $t) global.get ${i})`)
  const original = assemble(`(module
    (type $t (func (result i32)))
    (func $answer (type $t) i32.const 42)
    (global (ref $t) ref.func $answer)
    ${copies.join('\n')}
    (export "last" (global ${count}))
    (export "first" (global 0)))`)
  for (const whole of [false, true]) {
    const source = whole ? recoverAll(original) : recover(original, 'last')
    const {last, first} = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
    assert.equal(last.value(), 42)
    if (whole) assert.equal(first.value, last.value)
    else assert.equal(first, undefined)
  }
}

function checkCallbackGlobals(compile, assemble, recover, recoverAll) {
  const types = `
    (type $point (struct (field i32)))
    (type $step (func (param (ref $point)) (result i32)))
    (type $copy (func (param (ref $point)) (result i32)))`
  const client = assemble(`(module ${types}
    (import "host" "slot" (global $slot (mut (ref null $step))))
    (func $inc (type $copy) local.get 0 struct.get $point 0 i32.const 1 i32.add)
    (elem declare func $inc)
    (func (export "set") ref.func $inc global.set $slot)
    (func (export "run") (result i32)
      i32.const 41 struct.new $point global.get $slot call_ref $step))`)
  const clients = [client, compile(recoverAll(client))].map(bytes => new WebAssembly.Module(bytes))
  const wrong = new WebAssembly.Module(assemble(`(module
    (type $point (struct (field i64)))
    (type $step (func (param (ref $point)) (result i32)))
    (import "host" "slot" (global (mut (ref null $step)))))`))
  for (const init of ['ref.null $copy', 'ref.func $read']) {
    const provider = assemble(`(module ${types}
      (func $read (type $copy) local.get 0 struct.get $point 0)
      (global $seed (ref null $step) (${init}))
      (global (export "slot") (mut (ref null $copy)) (global.get $seed))
      (func (export "other") (result i32) i32.const 0))`)
    const selected = recover(provider, 'slot')
    assert.doesNotMatch(selected, /"other"/)
    for (const bytes of [provider, compile(selected), compile(recoverAll(provider))]) {
      const module = new WebAssembly.Module(bytes)
      for (const consumer of clients) {
        const host = new WebAssembly.Instance(module).exports
        assert.throws(() => new WebAssembly.Instance(wrong, {host}), WebAssembly.LinkError)
        const api = new WebAssembly.Instance(consumer, {host}).exports
        if (init === 'ref.null $copy') assert.throws(() => api.run(), WebAssembly.RuntimeError)
        else assert.equal(api.run(), 41)
        api.set()
        assert.equal(api.run(), 42)
      }
    }
  }
  for (const decl of [
    '(global (export "bad") (ref $step) (ref.null $copy))',
    '(global (export "bad") (ref null $step) (ref.null $wide))',
    '(global (export "bad") (ref null $step) (ref.func $wrong))',
    '(global (ref null $wide) (ref.null $wide)) (global (export "bad") (ref null $step) (global.get 0))',
    '(global (mut (ref null $step)) (ref.null $step)) (global (export "bad") (ref null $step) (global.get 0))',
  ]) {
    const invalid = assemble(`(module ${types}
      (type $other (struct (field i64)))
      (type $wide (func (param (ref $other)) (result i32)))
      (func $wrong (type $wide) i32.const 1) ${decl})`)
    assert.equal(WebAssembly.validate(invalid), false, decl)
    assert.equal(recover(invalid, 'bad'), 'unsupported global type', decl)
    assert.equal(recoverAll(invalid), 'unsupported global type', decl)
  }
}

function checkSubtypeFields(compile, assemble, recover, recoverAll, array) {
  const types = `(type $base (sub (func (param eqref) (result anyref))))
    (type $child (sub final $base (func (param anyref) (result (ref i31)))))`
  const layout = field => array ? `(array ${field})` : `(struct (field ${field}))`
  const create = array ? 'array.new_fixed $box 1' : 'struct.new $box'
  const read = array ? 'i32.const 0 array.get $box' : 'struct.get $box 0'
  const write = array ? 'array.set $box' : 'struct.set $box 0'
  const index = array ? 'i32.const 0' : ''
  const mutable = `${types} (type $box ${layout('(mut (ref null $base))')})`
  const original = assemble(`(module ${mutable}
    (func $answer (type $child) i32.const 42 ref.i31)
    (elem declare func $answer)
    (func (export "make") (result (ref $box)) ref.func $answer ${create})
    (func (export "read") (param (ref $box)) (result anyref)
      ref.null eq local.get 0 ${read} call_ref $base)
    (func (export "reset") (param (ref $box))
      local.get 0 ${index} ref.func $answer ${write}))`)
  const client = new WebAssembly.Module(assemble(`(module ${mutable}
    (func (export "clear") (param (ref $box))
      local.get 0 ${index} ref.null $base ${write}))`))
  const {clear} = new WebAssembly.Instance(client).exports
  const rebuilt = compile(recoverAll(original))
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const host = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const box = host.make()
    assert.equal(host.read(box), 42)
    clear(box)
    assert.throws(() => host.read(box), WebAssembly.RuntimeError)
    host.reset(box)
    assert.equal(host.read(box), 42)
  }

  for (const [writable, downcast] of [[false, false], [true, false], [false, true]]) {
    const field = name => layout(writable ? `(mut (ref $${name}))` : `(ref $${name})`)
    const hierarchy = `${types}
      (type $box (sub ${field(downcast ? 'child' : 'base')}))
      (type $derived (sub final $box ${field(downcast ? 'base' : 'child')}))`
    const raw = assemble(`(module ${hierarchy}
      (func (export "run") (param (ref $derived)) (result (ref $box)) local.get 0))`)
    const valid = !writable && !downcast
    assert.equal(WebAssembly.validate(raw), valid)
    const source = recover(raw, 'run')
    if (!valid) {
      assert.equal(source, 'signature')
      continue
    }
    const invoke = new WebAssembly.Module(assemble(`(module ${hierarchy}
      (import "host" "run" (func $run (param (ref $derived)) (result (ref $box))))
      (func $answer (type $child) i32.const 42 ref.i31)
      (elem declare func $answer)
      (func (export "invoke") (result anyref)
        ref.null eq ref.func $answer ${create.replace('$box', '$derived')}
        call $run ${read} call_ref $base))`))
    for (const bytes of [raw, compile(source)]) {
      const host = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(invoke, {host}).exports.invoke(), 42)
    }
  }
}

function checkCallbackFields(compile, assemble, recover, recoverAll) {
  for (const array of [false, true]) {
    const types = `
      (type $point (struct (field i32)))
      (type $step (func (param (ref $point)) (result i32)))
      (type $holder (${array ? 'array (mut (ref $step))' : 'struct (field (ref $step))'}))`
    const create = array ? 'array.new_fixed $holder 1' : 'struct.new $holder'
    const read = array ? 'i32.const 0 array.get $holder' : 'struct.get $holder 0'
    const original = assemble(`(module ${types}
      (func $read (type $step) local.get 0 struct.get $point 0)
      (elem declare func $read)
      (func (export "id") (param (ref $holder)) (result (ref $holder)) local.get 0)
      (func (export "run") (result i32)
        i32.const 42 struct.new $point ref.func $read ${create} ${read} call_ref $step))`)
    const selected = recover(original, 'id')
    assert.match(selected, /\(struct point /)
    assert.match(selected, /\(FnRef point i32\/T\)/)
    assert.doesNotMatch(selected, /"run"/)
    const client = new WebAssembly.Module(assemble(`(module ${types}
      (import "host" "id" (func $id (param (ref $holder)) (result (ref $holder))))
      (func $inc (type $step) local.get 0 struct.get $point 0 i32.const 1 i32.add)
      (elem declare func $inc)
      (func (export "invoke") (result i32)
        i32.const 41 struct.new $point ref.func $inc ${create} call $id ${read} call_ref $step))`))
    for (const bytes of [original, compile(selected), compile(recoverAll(original))]) {
      const host = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(client, {host}).exports.invoke(), 42)
      if (host.run) assert.equal(host.run(), 42)
    }
    const imported = assemble(`(module ${types}
      (import "host" "make" (func $make (result (ref $holder))))
      (func (export "run") call $make drop))`)
    assert.equal(recover(imported, 'run'), 'signature')
  }

  // A record boundary ends inline expansion, even when every field is another callback.
  const links = Array.from({length: 128}, (_, i) => `
    (type $f${i} (func (result (ref $r${i}))))
    (type $r${i + 1} (struct (field (ref $f${i}))))`).join('')
  const chain = assemble(`(module (type $r0 (struct)) ${links}
    (func (export "run") (param (ref $r128)) (result i32) i32.const 0))`)
  assert.ok(WebAssembly.validate(chain))
  const source = recover(chain, 'run')
  assert.equal(source.match(/\(struct /g)?.length, 129)
  assert.ok(WebAssembly.validate(compile(source)))

  const nested = Array.from({length: 17}, (_, i) =>
    `(type $f${i} (func (result (ref $${i ? 'f' + (i - 1) : 'point'}))))`).join('')
  const field = i => assemble(`(module (type $point (struct)) ${nested}
    (type $holder (struct (field (ref $f${i}))))
    (func (export "run") (param (ref $holder)) (result i32) i32.const 0))`)
  assert.ok(WebAssembly.validate(compile(recover(field(15), 'run'))))
  assert.equal(recover(field(16), 'run'), 'depth 16')

  // Count each occurrence of the same nested signature when expanding a field.
  const wide = extra => assemble(`(module
    (type $point (struct))
    (type $leaf (func (param ${'i32 '.repeat(509)}) (result (ref $point))))
    (type $callback (func (param ${'(ref $leaf) '.repeat(7)}${'i32 '.repeat(511 + extra)})))
    (type $holder (struct (field (ref $callback))))
    (func (export "run") (param (ref $holder)) (result i32) i32.const 0))`)
  const limit = wide(0)
  const overflow = wide(1)
  assert.ok(WebAssembly.validate(limit) && WebAssembly.validate(overflow))
  assert.equal(recover(limit, 'run').match(/\(FnRef /g)?.length, 8)
  assert.equal(recover(overflow, 'run'), 'size 4096')
}
