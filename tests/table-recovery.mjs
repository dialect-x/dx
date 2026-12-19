import assert from 'node:assert/strict'

export function checkTypedTables(compile, {assemble, recover, recoverAll}) {
  const placed = assemble(`(module
    (import "env" "unused" (global i32))
    (import "env" "at" (global $at i32))
    (import "env" "stride" (global $stride i32))
    (global $next i32 (i32.add (global.get $at) (i32.const 1)))
    (table (export "hooks") 5 funcref)
    (func $first (result i32) i32.const 11)
    (func $last (result i32) i32.const 22)
    (elem (global.get $at) func $first)
    (elem (offset (i32.sub (i32.mul (global.get $next) (global.get $stride)) (i32.const 1))) func $last))`)
  assert.ok(WebAssembly.validate(placed))
  const hooks = recover(placed, 'hooks')
  assert.doesNotMatch(hooks, /unused/)
  for (const bytes of [placed, compile(hooks), compile(recoverAll(placed))]) {
    const module = new WebAssembly.Module(bytes)
    const instantiate = (at, stride) =>
      new WebAssembly.Instance(module, {env: {unused: 0, at, stride}}).exports.hooks
    for (const [at, stride, expected] of [
      [0, 2, [11, 22, null, null, null]],
      [1, 2, [null, 11, null, 22, null]],
      [4, 1, [null, null, null, null, 22]],
    ]) {
      const table = instantiate(at, stride)
      assert.deepEqual(Array.from({length: table.length}, (_, i) => table.get(i)?.() ?? null), expected)
    }
    assert.throws(() => instantiate(2, 2), WebAssembly.RuntimeError)
    assert.throws(() => instantiate(-1, 1), WebAssembly.RuntimeError)
  }
  for (const type of ['(mut i32)', 'i64']) {
    const bad = assemble(`(module
      (import "env" "at" (global $at ${type}))
      (table (export "hooks") 2 funcref)
      (elem (global.get $at) func))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'hooks'), 'unsupported table 0')
  }

  const provider = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (type $same (func (param i32) (result i32)))
    (func $inc (type $step) local.get 0 i32.const 1 i32.add)
    (func $neg (type $same) i32.const 0 local.get 0 i32.sub)
    (table $hooks (export "hooks") 4 6 (ref null $step) (ref.null $step))
    (table $full (export "full") 2 (ref $same) (ref.func $inc))
    (elem (table $hooks) (i32.const 0) (ref null $same) (ref.func $neg) (ref.null $step))
    (elem (table $hooks) (i32.const 2) (ref $step) (ref.func $inc))
    (elem $entries (ref $same) (ref.func $inc) (ref.func $neg))
    (func (export "call") (param i32 i32) (result i32)
      local.get 1 local.get 0 table.get $hooks call_ref $step)
    (func (export "install")
      i32.const 1 i32.const 0 i32.const 2 table.init $hooks $entries)
    (func (export "drop") elem.drop $entries)
    (func (export "direct") (param i32) (result i32)
      local.get 0 i32.const 0 call_indirect $full (type $step)))`)
  const consumer = assemble(`(module
    (type $padding (struct))
    (type $step (func (param i32) (result i32)))
    (import "p" "hooks" (table $hooks 4 6 (ref null $step)))
    (import "p" "full" (table $full 2 (ref $step)))
    (export "alias" (table $hooks))
    (table $any 4 funcref)
    (func (export "save") (param i32) (result (ref null $step))
      local.get 0 table.get $hooks
      local.get 0 ref.null $step table.set $hooks)
    (func (export "restore") (param i32 (ref null $step))
      local.get 0 local.get 1 table.set $hooks)
    (func (export "fill") (param i32 i32)
      local.get 0 i32.const 0 table.get $full local.get 1 table.fill $hooks)
    (func (export "grow") (param i32) (result i32)
      i32.const 1 table.get $full local.get 0 table.grow $hooks)
    (func (export "copy")
      i32.const 0 i32.const 0 i32.const 2 table.copy $hooks $full)
    (func (export "move")
      i32.const 1 i32.const 0 i32.const 3 table.copy $hooks $hooks)
    (func (export "erase") (result funcref)
      i32.const 0 i32.const 1 i32.const 1 table.copy $any $hooks
      i32.const 0 table.get $any))`)
  assert.ok(WebAssembly.validate(provider))
  assert.ok(WebAssembly.validate(consumer))
  const providerSource = recoverAll(provider)
  const consumerSource = recoverAll(consumer)
  assert.match(providerSource, /\(table \w+ \(Nullable \(FnRef i32\/T i32\/T\)\) 4 6/)
  assert.match(consumerSource, /\(import\/table \w+ "p" "full" \(FnRef i32\/T i32\/T\) 2/)
  const rebuiltProvider = compile(providerSource)
  const rebuiltConsumer = compile(consumerSource)
  const selected = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(provider, 'call')))).exports
  assert.equal(selected.call(0, 17), -17)
  for (const original of [provider, rebuiltProvider]) {
    for (const client of [consumer, rebuiltConsumer]) {
      const p = new WebAssembly.Instance(new WebAssembly.Module(original)).exports
      const api = new WebAssembly.Instance(new WebAssembly.Module(client), {p}).exports
      assert.equal(api.alias, p.hooks)
      assert.equal(p.direct(41), 42)
      assert.equal(p.call(0, 17), -17)
      assert.throws(() => p.call(1, 17), WebAssembly.RuntimeError)
      assert.throws(() => p.call(4, 17), WebAssembly.RuntimeError)
      p.install()
      assert.equal(p.call(1, 17), 18)
      assert.equal(p.call(2, 17), -17)
      p.drop()
      assert.throws(p.install, WebAssembly.RuntimeError)
      const saved = api.save(2)
      assert.equal(saved(9), -9)
      assert.throws(() => p.call(2, 9), WebAssembly.RuntimeError)
      api.restore(2, saved)
      assert.equal(p.call(2, 9), -9)
      api.move()
      assert.equal(api.erase(), saved)
      assert.deepEqual([0, 1, 2, 3].map(i => p.call(i, 3)), [-3, -3, 4, -3])
      assert.throws(() => api.fill(3, 2), WebAssembly.RuntimeError)
      assert.equal(p.call(3, 9), -9)
      api.fill(2, 2)
      api.copy()
      assert.deepEqual([0, 1, 2, 3].map(i => p.call(i, 3)), [4, 4, 4, 4])
      assert.equal(api.grow(2), 4)
      assert.equal(p.call(5, 8), 9)
      assert.equal(api.grow(1), -1)
    }
  }

  // A different call_indirect signature is valid Wasm.
  // The instruction traps after its inputs have run, even when the table has a known non-null type.
  const mismatch = assemble(`(module
    (type $a (func (param i32) (result i32)))
    (type $b (func (param i32) (result i64)))
    (import "env" "tick" (func $tick (type $a)))
    (table 1 (ref $a) (ref.func $tick))
    (func (export "mismatch") (param i32) (result i64)
      i32.const 5 call $tick local.get 0 call $tick call_indirect (type $b)))`)
  assert.ok(WebAssembly.validate(mismatch))
  const source = recover(mismatch, 'mismatch')
  assert.match(source, /:wasm\/type \(FnRef i32\/T i64\/T\)/)
  const messages = []
  for (const bytes of [mismatch, compile(source), compile(recoverAll(mismatch))]) {
    const trace = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      env: {tick(x) { trace.push(x); return x }},
    }).exports
    for (const i of [0, 1]) {
      assert.throws(() => api.mismatch(i), error => {
        assert.ok(error instanceof WebAssembly.RuntimeError)
        if (bytes === mismatch) messages.push(error.message)
        else assert.equal(error.message, messages[i])
        return true
      })
      assert.deepEqual(trace.splice(0), [5, i])
    }
  }

  for (const signature of ['(param i64) (result i32)', '(param i32) (result i64)']) {
    const types = `(type $step (func (param i32) (result i32))) (type $other (func ${signature}))`
    const wrong = assemble(`(module ${types} (table (export "hooks") 4 6 (ref null $other)))`)
    const {hooks} = new WebAssembly.Instance(new WebAssembly.Module(wrong)).exports
    for (const client of [consumer, rebuiltConsumer]) {
      const {full} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
      assert.throws(() => new WebAssembly.Instance(new WebAssembly.Module(client), {p: {hooks, full}}), WebAssembly.LinkError)
    }
    const slots = '(table 1 (ref null $step))'
    for (const [tables, body, expected = 'unsupported table 0'] of [
      [slots, 'i32.const 0 ref.null $other table.set 0', 'invalid'],
      [slots, 'ref.null $other i32.const 0 table.grow 0 drop', 'invalid'],
      [slots, 'i32.const 0 ref.null $other i32.const 0 table.fill 0', 'invalid'],
      [slots + ' (table 1 (ref null $other))', 'i32.const 0 i32.const 0 i32.const 0 table.copy 0 1'],
      [slots + ' (elem (ref null $other))', 'i32.const 0 i32.const 0 i32.const 0 table.init 0 0'],
      [slots + ' (elem (i32.const 0) (ref null $other) (ref.null $other))', 'table.size 0 drop'],
      ['(table 1 (ref null $step) (ref.func $wrong))', 'table.size 0 drop'],
      ['(table 1 (ref null $step) (ref.null $other))', 'table.size 0 drop'],
      ['(table 1 (ref $step) (ref.null $step))', 'table.size 0 drop'],
      ['(table 1 (ref $step))', 'table.size 0 drop'],
    ]) {
      const bad = assemble(`(module ${types} (func $wrong (type $other) unreachable) ${tables}
        (func (export "bad") ${body}))`)
      assert.equal(WebAssembly.validate(bad), false, tables + body)
      assert.equal(recover(bad, 'bad'), expected, tables + body)
    }
  }

  const seeded = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (import "env" "unused" (global i32))
    (import "env" "seed" (global (ref $step)))
    (table $slots 2 (ref null $step) (global.get 1))
    (func (export "read") (param i32) (result i32)
      i32.const 12 local.get 0 table.get $slots call_ref $step))`)
  assert.ok(WebAssembly.validate(seeded))
  const selectedSeed = recover(seeded, 'read')
  assert.doesNotMatch(selectedSeed, /unused/)
  assert.match(selectedSeed, /:init \(global\/get /)
  const seed = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports.full.get(0)
  for (const bytes of [seeded, compile(selectedSeed), compile(recoverAll(seeded))]) {
    const {read} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {unused: 0, seed}}).exports
    assert.equal(read(0), 13)
    assert.equal(read(1), 13)
  }
  const fromGlobals = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (import "env" "seed" (global $seed funcref))
    (func $double (type $step) local.get 0 i32.const 2 i32.mul)
    (global $typed (ref $step) (ref.func $double))
    (global $local funcref (global.get $typed))
    (table $slots (export "slots") 3 funcref)
    (elem (table $slots) (i32.const 0) funcref (global.get $seed) (global.get $local))
    (elem $passive (ref $step) (global.get $typed))
    (func (export "install") i32.const 2 i32.const 0 i32.const 1 table.init $slots $passive))`)
  const selectedTable = compile(recover(fromGlobals, 'slots'))
  for (const bytes of [fromGlobals, compile(recoverAll(fromGlobals)), selectedTable]) {
    const {slots, install} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {seed}}).exports
    assert.equal(typeof install, bytes === selectedTable ? 'undefined' : 'function')
    assert.equal(slots.get(0), seed)
    assert.equal(slots.get(1)(21), 42)
    assert.equal(slots.get(2), null)
    if (install) {
      install()
      assert.equal(slots.get(2), slots.get(1))
    }
  }
  const erased = assemble(`(module
    (import "env" "seed" (global funcref))
    (table (export "slots") 1 funcref (global.get 0)))`)
  for (const bytes of [erased, compile(recover(erased, 'slots'))]) {
    for (const value of [seed, null]) {
      const {slots} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {seed: value}}).exports
      assert.equal(slots.get(0), value)
    }
  }
}
