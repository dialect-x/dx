import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

function assemble(wat) {
  return execFileSync('wasm-tools', ['parse'], {input: wat})
}

function checkFunctionGlobals(compile, recover, recoverAll) {
  const provider = assemble(`(module
    (func $inc (export "inc") (param i32) (result i32) local.get 0 i32.const 1 i32.add)
    (global (export "seed") funcref (ref.func $inc)))`)
  const env = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  for (const [source, initial] of [
    ['(global $slot (mut funcref) (ref.null func))', null],
    ['(import "env" "seed" (global $seed funcref)) (global $slot (mut funcref) (global.get $seed))', env.inc],
    ['(import "env" "inc" (func $inc (param i32) (result i32))) (global $slot (mut funcref) (ref.func $inc))', env.inc],
  ]) {
    const raw = assemble(`(module ${source}
      (export "slot" (global $slot)) (export "alias" (global $slot))
      (func (export "swap") (param funcref) (result funcref)
        global.get $slot local.get 0 global.set $slot))`)
    const selected = compile(recover(raw, 'slot'))
    for (const bytes of [raw, selected, compile(recoverAll(raw))]) {
      const module = new WebAssembly.Module(bytes)
      assert.deepEqual(WebAssembly.Module.exports(module).map(item => item.name),
        bytes === selected ? ['slot'] : ['slot', 'alias', 'swap'])
      const fresh = () => new WebAssembly.Instance(module, {env}).exports
      const {slot, alias, swap} = fresh()
      assert.equal(slot.value, initial)
      slot.value = env.inc
      assert.equal(slot.value(41), 42)
      if (alias) {
        assert.equal(alias.value, env.inc)
        assert.equal(swap(null), env.inc)
        assert.equal(slot.value, null)
        alias.value = env.inc
        assert.equal(slot.value, env.inc)
      }
      assert.equal(fresh().slot.value, initial)
      assert.equal(env.seed.value, env.inc)
    }
  }
  for (const [result, expected] of [['', undefined], ['(result i32 i32) i32.const 20 i32.const 22', [20, 22]]]) {
    const raw = assemble(`(module (func $f ${result})
      (global (export "slot") (ref func) (ref.func $f)))`)
    for (const bytes of [raw, compile(recover(raw, 'slot')), compile(recoverAll(raw))]) {
      const {slot} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.deepEqual(slot.value(), expected)
    }
  }
  for (const decl of [
    '(global (export "slot") (ref func) (ref.null func))',
    '(global (export "slot") funcref (ref.null extern))',
    '(global $seed (mut funcref) (ref.null func)) (global (export "slot") funcref (global.get $seed))',
    '(global $seed funcref (ref.null func)) (global (export "slot") (ref func) (global.get $seed))',
  ]) {
    const raw = assemble(`(module ${decl})`)
    assert.equal(WebAssembly.validate(raw), false)
    assert.equal(recover(raw, 'slot'), 'unsupported global type')
  }
}

function checkGlobalExports(compile, recover, recoverAll) {
  const consumer = (type, body) => new WebAssembly.Module(assemble(`(module
    (import "m" "slot" (global $slot ${type}))
    ${body})`))
  const read = '(func (export "read") (result eqref) global.get $slot)'
  const nullable = consumer('eqref', read)
  const nonNull = consumer('(ref eq)', read)
  const narrow = consumer('i31ref', read)
  const mutable = consumer('(mut eqref)', `(func (export "swap") (param eqref) (result eqref)
    global.get $slot local.get 0 global.set $slot)`)
  const link = (module, m) => new WebAssembly.Instance(module, {m}).exports
  for (const [declarations, expected] of [
    ['(global $slot eqref (ref.null eq))', null],
    ['(global $seed i31ref (ref.null none)) (global $slot eqref (global.get $seed))', null],
    ['(global $seed (ref i31) (ref.i31 (i32.const -7))) (global $slot eqref (global.get $seed))', -7],
  ]) {
    const raw = assemble(`(module ${declarations} (export "slot" (global $slot)))`)
    for (const bytes of [raw, compile(recover(raw, 'slot')), compile(recoverAll(raw))]) {
      const {exports} = new WebAssembly.Instance(new WebAssembly.Module(bytes))
      assert.equal(link(nullable, exports).read(), expected)
      // A non-null value cannot strengthen the declared global type.
      for (const incompatible of [nonNull, narrow, mutable]) {
        assert.throws(() => link(incompatible, exports), WebAssembly.LinkError)
      }
    }
  }
  // Mutable imports require the exact heap type.
  // Test even exception references entirely inside Wasm so no value crosses the JS boundary.
  for (const heap of ['eq', 'i31', 'struct', 'array', 'exn']) {
    const type = `(mut (ref null ${heap}))`
    const raw = assemble(`(module (global (export "slot") ${type} (ref.null ${heap})))`)
    const check = consumer(type, '(func (export "empty") (result i32) global.get $slot ref.is_null)')
    for (const bytes of [raw, compile(recover(raw, 'slot'))]) {
      const host = new WebAssembly.Instance(new WebAssembly.Module(bytes))
      assert.equal(link(check, host.exports).empty(), 1)
    }
  }
  const provider = assemble(`(module
    (import "env" "seed" (global $seed i32))
    (global $packed (ref i31) (ref.i31 (i32.add (global.get $seed) (i32.const 1))))
    (global (export "slot") (mut eqref) (global.get $packed)))`)
  const relay = assemble(`(module (import "m" "slot" (global $slot (mut eqref)))
    (export "slot" (global $slot)))`)
  for (const raw of [provider, compile(recover(provider, 'slot'))]) {
    const module = new WebAssembly.Module(raw)
    const fresh = () => new WebAssembly.Instance(module, {env: {seed: 41}}).exports
    const host = fresh()
    const forwarded = link(new WebAssembly.Module(compile(recover(relay, 'slot'))), host)
    assert.equal(link(mutable, forwarded).swap(null), 42)
    assert.equal(link(mutable, host).swap(11), null)
    assert.equal(forwarded.slot.value, 11)
    assert.equal(fresh().slot.value, 42)
  }
  for (const declaration of [
    '(global (export "slot") (ref eq) (ref.null eq))',
    '(global (export "slot") eqref (ref.null func))',
    '(global (export "slot") structref (ref.i31 (i32.const 1)))',
    '(global $src eqref (ref.null eq)) (global (export "slot") i31ref (global.get $src))',
  ]) {
    const raw = assemble(`(module ${declaration})`)
    assert.equal(WebAssembly.validate(raw), false)
    assert.equal(recover(raw, 'slot'), 'unsupported global type')
  }
}

function checkSegmentNames(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $read (func (result i32)))
    (memory $heap 1)
    (table $slots 2 funcref)
    (func $value (result i32) i32.const 2)
    (data $prefix (i32.const 0) "A")
    (data $payload "B")
    (data $value "C")
    (elem $initial (i32.const 0) func $value)
    (elem $entries func $value)
    (elem $payload func $value)
    (func (export "run") (result i32)
      i32.const 1 i32.const 0 i32.const 1 memory.init $payload
      i32.const 1 i32.const 0 i32.const 1 table.init $entries
      data.drop $payload elem.drop $entries data.drop $value elem.drop $payload
      i32.const 0 i32.load16_u i32.const 1 call_indirect (type $read) i32.add)
    (func (export "retry") i32.const 1 i32.const 0 i32.const 1 table.init $entries))`)
  const source = recoverAll(raw)
  for (const fragment of ['(data prefix heap ', '(passive-data payload ', '(passive-data d2 ',
    '(passive-elements entries ', '(passive-elements e2 ', '(table/init slots entries ',
    '(memory/init heap payload ', '(data/drop payload)', '(elements/drop entries)',
    '(data/drop d2)', '(elements/drop e2)']) {
    assert.ok(source.includes(fragment), source)
  }
  const selected = recover(raw, 'run')
  assert.ok(selected.includes('(table/init slots entries '), selected)
  assert.ok(selected.includes('(memory/init heap payload '), selected)
  // An incomplete map invalidates that kind alone, including its earlier entries.
  const broken = id => recoverAll(Buffer.concat([raw,
    Buffer.from([0, 12, 4, 110, 97, 109, 101, id, 5, 2, 1, 1, 65, 2])]))
  const badData = broken(9)
  const badElements = broken(8)
  assert.ok(badData.includes('(memory/init heap d1 ') && badData.includes('(elements/drop entries)'), badData)
  assert.ok(badElements.includes('(table/init slots e1 ') && badElements.includes('(data/drop payload)'), badElements)
  for (const bytes of [raw, compile(source), compile(selected), compile(badData), compile(badElements)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.run(), 0x4241 + 2)
    assert.throws(() => api.run(), WebAssembly.RuntimeError)
    if (api.retry) assert.throws(() => api.retry(), WebAssembly.RuntimeError)
  }
}

function checkInvalidTables(recover, cases) {
  for (const [tables, body, error = 'unsupported table 0'] of cases) {
    const bad = assemble(`(module (type (func)) ${tables} (func (export "bad") ${body}))`)
    assert.equal(WebAssembly.validate(bad), false, tables + body)
    assert.equal(recover(bad, 'bad'), error, tables + body)
  }
}

function checkRecordInitializers(compile, recover, recoverAll) {
  const raw = compile(`
    (struct Cell [(mut value i32/T) (step i32/T)])
    (struct Box [(cell Cell)])
    (import/global seed "env" "seed" i32/T)
    (global root Cell (new Cell {step 2 value (+ (global/get seed) 1)}))
    (global box Box (new Box (global/get root)))
    (global alias Cell (global/get root))
    (fn run [] i32/T
      (let cell (get (global/get box) cell)
        (do
          (set cell value (+ (get cell value) (get cell step)))
          (get (global/get alias) value))))`)
  for (const bytes of [raw, compile(recover(raw, 'run')), compile(recoverAll(raw))]) {
    const module = new WebAssembly.Module(bytes)
    const make = seed => new WebAssembly.Instance(module, {env: {seed}}).exports
    const first = make(39)
    const second = make(39)
    assert.equal(first.run(), 42)
    assert.equal(first.run(), 44)
    assert.equal(second.run(), 42)
    assert.equal(make(7).run(), 10)
  }
  const nested = assemble(`(module
    (type $inner (struct (field i32) (field f32) (field f64)))
    (type $outer (struct (field (ref $inner)) (field (ref $inner))))
    (global $pair (export "pair") (ref $outer)
      i32.const 42 f32.const -0 f64.const nan:0x8123456789abc struct.new $inner
      struct.new_default $inner struct.new $outer)
    (func (export "run") (result i32)
      global.get $pair struct.get $outer 0 struct.get $inner 0
      global.get $pair struct.get $outer 1 struct.get $inner 0 i32.add)
    (func (export "bits") (result i64)
      global.get $pair struct.get $outer 0 struct.get $inner 2 i64.reinterpret_f64))`)
  for (const bytes of [nested, compile(recoverAll(nested)), compile(recover(nested, 'run'))]) {
    const {run, bits} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(), 42)
    if (bits) assert.equal(bits(), 0x7ff8123456789abcn)
  }
  for (const heap of ['structref', 'eqref', 'anyref']) {
    const erased = assemble(`(module (type $row (struct (field i32)))
      (global (export "row") ${heap} (struct.new_default $row)))`)
    const source = recover(erased, 'row')
    const module = new WebAssembly.Module(compile(source))
    assert.notEqual(new WebAssembly.Instance(module).exports.row.value, null)
  }
  const skipped = assemble(`(module
    (type $box (struct (field funcref)))
    (func $callback)
    (global (ref $box) (struct.new $box (ref.func $callback)))
    (global (export "answer") i32 (i32.const 42)))`)
  const selected = recover(skipped, 'answer')
  assert.doesNotMatch(selected, /ref\/func|fn\/private/)
  const answer = compile(selected)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(answer)).exports.answer.value, 42)
  for (const input of ['i64.const 1', 'i32.const 1 i32.const 2', '', 'global.get 0', 'global.get 1']) {
    const invalid = assemble(`(module (type $s (struct (field i32)))
      (global (mut i32) (i32.const 1))
      (global (export "bad") (ref $s) ${input} struct.new $s))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'bad'), 'unsupported global type')
  }
}

function checkArrayInitializers(compile, recover, recoverAll) {
  // A nonuniform byte literal must remain a constant expression even when pooling would save space.
  const fixed = compile(`(global items byte-array/T (byte-array/literal 64 65 66 67 68 69 70))
    (fn last [] i32/T (byte-array/get (global/get items) 6))`)
  for (const bytes of [fixed, compile(recover(fixed, 'last'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.last(), 70)
  }
  for (const [type, literal, length] of [
    ['(array/T i32/T)', 'array/literal i32/T', 'array/length'],
    ['byte-array/T', 'byte-array/literal', 'byte-array/length'],
  ]) {
    const source = n => `(global items ${type} (${literal} ${'1 '.repeat(n)}))
      (fn size [] i32/T (${length} (global/get items)))`
    assert.throws(() => compile(source(10001)), /initializer array literal exceeds 10000 elements/)
    const full = compile(source(10000))
    for (const bytes of [full, compile(recover(full, 'size'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.size(), 10000)
    }
  }
  const raw = compile(`
    (struct Cell [(mut value i32/T)])
    (import/global seed "env" "seed" i32/T)
    (global empty (array/T i32/T) (array/literal i32/T))
    (global root Cell (new Cell (global/get seed)))
    (global cells (array/T Cell) (array/literal Cell (global/get root) (global/get root) (new Cell 1)))
    (global rows (array/T (array/T Cell)) (array/repeat (global/get cells) 2))
    (global steps (immutable-array/T i32/T) (immutable-array/literal i32/T 1 2))
    (fn run [] i32/T
      (let/* [
        (first (array/get (global/get rows) 0))
        (last (array/get (global/get rows) 1))
        (cell (array/get first (array/length (global/get empty))))]
        (do
          (set cell value (+ (get cell value) (array/get (global/get steps) 1)))
          (array/set first 2 cell)
          (+ (get (array/get last 1) value) (get (array/get last 2) value)))))`)
  for (const bytes of [raw, compile(recover(raw, 'run')), compile(recoverAll(raw))]) {
    const module = new WebAssembly.Module(bytes)
    const make = seed => new WebAssembly.Instance(module, {env: {seed}}).exports
    const a = make(19)
    const b = make(19)
    assert.equal(a.run(), 42)
    assert.equal(a.run(), 46)
    assert.equal(b.run(), 42)
    assert.equal(make(7).run(), 18)
  }
  const packed = assemble(`(module
    (type $bytes (array (mut i8)))
    (type $words (array i16))
    (type $floats (array (mut f64)))
    (global $zeros (ref $bytes) i32.const 3 array.new_default $bytes)
    (global $items (ref $words) i32.const 65578 i32.const 99 array.new_fixed $words 2)
    (global $bits (export "bits") arrayref f64.const -0 i32.const 2 array.new $floats)
    (func (export "read") (result i32)
      global.get $zeros i32.const 2 array.get_u $bytes
      global.get $items i32.const 0 array.get_u $words i32.add))`)
  for (const bytes of [packed, compile(recoverAll(packed)), compile(recover(packed, 'read'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.read(), 42)
  }
  for (const init of ['i32.const 1 array.new_fixed $a 2', 'i64.const 1 array.new_fixed $a 1',
    'i32.const 1 array.new_fixed $a 0', 'i64.const 1 array.new_default $a',
    'i32.const 0 global.get 0 array.new $a']) {
    const invalid = assemble(`(module (type $a (array i32)) (global (mut i32) (i32.const 1))
      (global (export "bad") (ref $a) ${init}))`)
    assert.equal(WebAssembly.validate(invalid), false, init)
    assert.equal(recover(invalid, 'bad'), 'unsupported global type', init)
  }
}

function checkInitializerCallbacks(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (type $list (array (ref $step)))
    (type $box (struct (field (ref $step))))
    (import "env" "bump" (func $bump (type $step)))
    (global $boxCell (ref $box) ref.func $bump struct.new $box)
    (global $hooks (ref $list) ref.func $inc ref.func $inc array.new_fixed $list 2)
    (global $alias (export "alias") (ref $list) global.get $hooks)
    (global $unused (ref $list) ref.func $other i32.const 1 array.new $list)
    (func $other (type $step) i32.const -1)
    (func $inc (type $step)
      local.get 0 global.get $alias array.len i32.add
      global.get $boxCell struct.get $box 0 call_ref $step)
    (func (export "run") (result i32)
      i32.const 39 global.get $alias i32.const 1 array.get $list call_ref $step))`)
  for (const name of ['run', 'alias']) {
    const source = recover(raw, name)
    assert.doesNotMatch(source, /other|unused/)
    assert.equal(source.match(/\(fn\/private inc /g)?.length, 1, source)
    const exports = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {env: {bump: n => n + 1}}).exports
    if (name === 'run') assert.equal(exports.run(), 42)
    else assert.notEqual(exports.alias.value, null)
  }
  for (const bytes of [raw, compile(recoverAll(raw))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {bump: n => n + 1}}).exports.run(), 42)
  }
  const bad = assemble(`(module (type $f (func (result i32))) (type $a (array (ref $f)))
    (func $wrong (result i64) i64.const 0)
    (global (export "bad") (ref $a) ref.func $wrong array.new_fixed $a 1))`)
  assert.equal(WebAssembly.validate(bad), false)
  assert.equal(recover(bad, 'bad'), 'unsupported global type')
}

function checkConvertedAllocations(compile, recover, recoverAll) {
  for (const [shape, make] of [
    ['(struct (field i32))', '(struct.new $box (i32.const 42))'],
    ['(array i32)', '(array.new_fixed $box 1 (i32.const 42))'],
  ]) {
    const outside = `(extern.convert_any ${make})`
    const inside = `(any.convert_extern ${outside})`
    const original = assemble(`(module
      (type $box ${shape})
      (global $g (export "object") (ref extern) ${outside})
      (global (export "another") anyref ${inside})
      (table $t (export "slots") 5 externref ${outside})
      (elem (table $t) (i32.const 2) (ref extern) ${outside} (global.get $g))
      (elem $passive (ref extern) (extern.convert_any ${inside}))
      (func (export "reset") (result externref)
        i32.const 4 i32.const 0 i32.const 1 table.init $t $passive
        i32.const 4 table.get $t))`)
    const consume = assemble(`(module
      (type $box ${shape})
      (func (export "read") (param externref) (result i32)
        local.get 0 any.convert_extern ref.cast (ref $box)
        ${shape.startsWith('(array') ? 'i32.const 0 array.get $box' : 'struct.get $box 0'}))`)
    const {read} = new WebAssembly.Instance(new WebAssembly.Module(consume)).exports
    for (const bytes of [original, compile(recoverAll(original))]) {
      const module = new WebAssembly.Module(bytes)
      const load = () => new WebAssembly.Instance(module).exports
      const {object, another, slots, reset} = load()
      const saved = reset()
      assert.equal(reset(), saved)
      assert.equal(slots.get(0), slots.get(1))
      assert.equal(slots.get(3), object.value)
      const distinct = [object.value, another.value, slots.get(0), slots.get(2), saved, load().object.value]
      assert.equal(new Set(distinct).size, distinct.length)
      for (const value of distinct) assert.equal(read(value), 42)
    }
    for (const name of ['object', 'slots', 'reset']) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(original, name)))).exports
      assert.equal(read(name === 'object' ? api.object.value : name === 'slots' ? api.slots.get(3) : api.reset()), 42)
    }
  }
  const nested = assemble(`(module
    (type $box (array anyref))
    (import "env" "seed" (global $seed externref))
    (global $g (ref extern) (extern.convert_any
      (array.new_fixed $box 1 (any.convert_extern (global.get $seed)))))
    (func (export "get") (result externref)
      global.get $g any.convert_extern ref.cast (ref $box)
      i32.const 0 array.get $box extern.convert_any))`)
  for (const bytes of [nested, compile(recover(nested, 'get')), compile(recoverAll(nested))]) {
    for (const seed of [null, {}]) {
      const {get} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {seed}}).exports
      assert.equal(get(), seed)
    }
  }
  for (const init of [
    'anyref (any.convert_extern (struct.new $s))',
    'externref (extern.convert_any (extern.convert_any (struct.new $s)))',
    'anyref (extern.convert_any (struct.new $s))',
  ]) {
    const bad = assemble(`(module (type $s (struct)) (global (export "bad") ${init}))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'unsupported global type', init)
  }
  const types = '(type $s (struct))'
  checkInvalidTables(recover, [
    [types + ' (table 1 anyref (any.convert_extern (struct.new $s)))', 'table.size 0 drop'],
    [types + ' (table 1 externref (extern.convert_any (extern.convert_any (struct.new $s))))', 'table.size 0 drop'],
    [types + ' (table 1 anyref (extern.convert_any (struct.new $s)))', 'table.size 0 drop'],
  ])
}

function checkAggregateGlobals(compile, recover, recoverAll) {
  checkConvertedAllocations(compile, recover, recoverAll)
  checkInitializerCallbacks(compile, recover, recoverAll)
  checkArrayInitializers(compile, recover, recoverAll)
  checkRecordInitializers(compile, recover, recoverAll)
  for (const [layout, make, read, write] of [
    ['(struct (field (mut i32)))', 'struct.new $box', 'struct.get $box 0', 'i32.const 42 struct.set $box 0'],
    ['(array (mut i32))', 'i32.const 1 array.new $box', 'i32.const 0 array.get $box', 'i32.const 0 i32.const 42 array.set $box'],
  ]) {
    const producer = assemble(`(module
      (type $box ${layout})
      (global $seed (export "seed") (ref $box) i32.const 7 ${make})
      (func (export "read") (result i32) global.get $seed ${read}))`)
    const heap = layout.startsWith('(array') ? 'array' : 'struct'
    const client = assemble(`(module
      (type $box ${layout})
      (type $same ${layout})
      (import "env" "seed" (global $seed (ref $box)))
      (table $rows 1 (ref null $same) (global.get $seed))
      (table $wide 1 ${heap}ref (global.get $seed))
      (global $alias (ref $same) (global.get $seed))
      (global (export "wide") ${heap}ref (global.get $alias))
      (global $cell (export "cell") (mut (ref null $box)) (global.get $alias))
      (global $saved (export "saved") (mut (ref null $box)) (ref.null none))
      (func (export "run") (result i32)
        global.get $cell
        i32.const 5 ${make} global.set $cell
        global.set $saved
        i32.const 0 table.get $rows ${write}
        global.get $saved ${read}
        global.get $cell ${read} i32.add))`)
    const providers = [producer, compile(recoverAll(producer))]
    for (const bytes of [client, compile(recover(client, 'run')), compile(recoverAll(client))]) {
      for (const source of providers) {
        const env = new WebAssembly.Instance(new WebAssembly.Module(source)).exports
        const {cell, saved, wide, run} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env}).exports
        assert.equal(env.read(), 7)
        if (saved) assert.equal(saved.value, null)
        assert.equal(run(), 47)
        assert.equal(env.read(), 42)
        if (cell) {
          assert.equal(wide.value, env.seed.value)
          assert.equal(saved.value, env.seed.value)
          assert.notEqual(cell.value, env.seed.value)
        }
      }
    }
    const local = assemble(`(module (type $box ${layout})
      (global $root (export "root") (mut (ref null $box)) (ref.null $box))
      (func (export "run") (result i32)
        i32.const 7 ${make} global.set $root
        global.get $root ${write}
        global.get $root ${read}))`)
    for (const bytes of [local, compile(recover(local, 'run')), compile(recoverAll(local))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(), 42)
    }
    const selected = compile(recover(local, 'root'))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(selected)).exports.root.value, null)
  }
  for (const init of [
    '(global (export "bad") (ref $a) (ref.null $a))',
    '(global (export "bad") (ref null $a) (ref.null $b))',
    '(global (mut (ref null $a)) (ref.null $a)) (global (export "bad") (ref null $a) (global.get 0))',
    '(global (ref null $a) (ref.null $a)) (global (export "bad") (ref $a) (global.get 0))',
    '(global (ref null $b) (ref.null $b)) (global (export "bad") (ref null $a) (global.get 0))',
  ]) {
    const raw = assemble(`(module (type $a (struct (field i32))) (type $b (struct (field (mut i32)))) ${init})`)
    assert.equal(WebAssembly.validate(raw), false, init)
    assert.equal(recover(raw, 'bad'), 'unsupported global type', init)
  }
}

function checkAggregateTables(compile, recover, recoverAll) {
  for (const [kind, shape, create, read, write] of [
    ['struct', '(struct (field (mut i32)))', 'struct.new $box', 'struct.get $box 0', 'struct.set $box 0'],
    ['array', '(array (mut i32))', 'i32.const 1 array.new $box', 'i32.const 0 array.get $box', 'array.set $box'],
  ]) {
    const initialized = assemble(`(module
      (type $box ${shape})
      (import "env" "seed" (global $seed i32))
      (table $t 5 (ref $box) (${kind}.new $box (global.get $seed) ${kind === 'array' ? '(i32.const 1)' : ''}))
      (global $n i32 (i32.const 7))
      (elem (table $t) (i32.const 2) (ref $box)
        (item global.get $n ${create}) (item global.get $n ${create}))
      (elem $saved (ref $box) (item global.get $n ${create}))
      (func (export "run") (param i32) (result i32)
        i32.const 4 i32.const 0 i32.const 1 table.init $t $saved
        i32.const 1 table.get $t ${kind === 'array' ? 'i32.const 0' : ''} i32.const 42 ${write}
        i32.const 2 table.get $t ${kind === 'array' ? 'i32.const 0' : ''} i32.const 21 ${write}
        local.get 0 table.get $t ${read})
      (func (export "first") (result i32) i32.const 0 table.get $t ${read}))`)
    for (const bytes of [initialized, compile(recover(initialized, 'run')), compile(recoverAll(initialized))]) {
      const module = new WebAssembly.Module(bytes)
      const instance = () => new WebAssembly.Instance(module, {env: {seed: 13}}).exports
      const {run} = instance()
      assert.deepEqual([0, 1, 2, 3, 4].map(i => run(i)), [42, 42, 21, 7, 7])
      const fresh = instance()
      if (fresh.first) assert.equal(fresh.first(), 13)
    }
    const provider = assemble(`(module
      (type $box ${shape})
      (table $boxes (export "boxes") 2 4 (ref null $box) (ref.null $box))
      (elem (table $boxes) (i32.const 0) (ref null $box) (ref.null none))
      (func (export "run") (result i32)
        i32.const 0 i32.const 7 ${create} table.set $boxes
        i32.const 1 i32.const 0 i32.const 1 table.copy $boxes $boxes
        i32.const 1 table.get $boxes ${kind === 'array' ? 'i32.const 0' : ''} i32.const 42 ${write}
        i32.const 0 table.get $boxes ${read}))`)
    const consumer = assemble(`(module
      (type $box ${shape})
      (type $copy ${shape})
      (import "env" "boxes" (table $boxes 2 4 (ref null $box)))
      (table $saved 2 (ref null $copy))
      (table $wide 2 ${kind}ref)
      (elem $empty (ref null $box) (ref.null $box))
      (func (export "take") (result i32)
        i32.const 0 i32.const 0 i32.const 2 table.copy $saved $boxes
        i32.const 0 i32.const 0 i32.const 2 table.copy $wide $saved
        i32.const 0 i32.const 0 i32.const 1 table.init $boxes $empty
        i32.const 0 table.get $saved ${read}))`)
    const versions = (raw, name) => [raw, compile(recover(raw, name)), compile(recoverAll(raw))]
    const providers = [provider, compile(recoverAll(provider))]
    const consumers = versions(consumer, 'take')
    for (const bytes of providers) {
      const env = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (const client of consumers) {
        const {take} = new WebAssembly.Instance(new WebAssembly.Module(client), {env}).exports
        assert.equal(env.run(), 42)
        assert.equal(take(), 42)
        assert.throws(take, WebAssembly.RuntimeError)
      }
    }
    const selected = compile(recover(provider, 'run'))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(selected)).exports.run(), 42)
  }
  const nested = assemble(`(module
    (type $sig (func (result i32)))
    (type $hooks (array (ref $sig)))
    (type $box (struct (field (ref $hooks))))
    (table $t 2 (ref $box) (struct.new $box (array.new_fixed $hooks 1 (ref.func $read))))
    (elem (table $t) (i32.const 1) (ref $box)
      (struct.new $box (array.new_fixed $hooks 1 (ref.func $read))))
    (func $read (type $sig) table.size $t i32.const 40 i32.add)
    (func (export "run") (param i32) (result i32)
      local.get 0 table.get $t struct.get $box 0
      i32.const 0 array.get $hooks call_ref $sig))`)
  for (const bytes of [nested, compile(recover(nested, 'run')), compile(recoverAll(nested))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(0), 42)
    assert.equal(run(1), 42)
  }
  const erased = assemble(`(module
    (type $a (array i32))
    (table $t 3 eqref (array.new_default $a (i32.const 1)))
    (elem (table $t) (i32.const 2) (ref $a) (array.new_fixed $a 1 (i32.const 0)))
    (func (export "run") (param i32) (result i32)
      i32.const 0 table.get $t local.get 0 table.get $t ref.eq))`)
  for (const bytes of [erased, compile(recover(erased, 'run')), compile(recoverAll(erased))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(run(1), 1)
    assert.equal(run(2), 0)
  }
  const converted = assemble(`(module
    (type $box (struct (field anyref)))
    (import "env" "object" (global $object externref))
    (table $t 1 (ref $box) (struct.new $box (any.convert_extern (global.get $object))))
    (func (export "run") (result externref)
      i32.const 0 table.get $t struct.get $box 0 extern.convert_any))`)
  for (const bytes of [converted, compile(recover(converted, 'run')), compile(recoverAll(converted))]) {
    const object = {}
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {object}}).exports
    assert.equal(run(), object)
  }
  const types = '(type $a (struct (field i32))) (type $b (struct (field (mut i32))))'
  checkInvalidTables(recover, [
    [types + ' (table 1 (ref $a) (struct.new_default $b))', 'table.size 0 drop'],
    [types + ' (global $n i32 (i32.const 1)) (table 1 (ref $a) (struct.new $a (global.get $n)))', 'table.size 0 drop'],
    [types + ' (table 1 eqref) (elem (i32.const 0) (ref $b) (struct.new_default $a))', 'table.size 0 drop'],
    [types + ' (table 1 (ref null $a) (ref.null $b))', 'table.size 0 drop'],
    [types + ' (table 1 (ref null $a)) (table 1 (ref null $b))',
      'i32.const 0 i32.const 0 i32.const 1 table.copy 0 1'],
  ])
}

function checkExceptionTables(compile, recover, recoverAll) {
  const provider = assemble(`(module
    (import "m" "event" (tag $event (param i32)))
    (table $slots (export "slots") 2 3 exnref (ref.null noexn))
    (elem (table $slots) (i32.const 1) exnref (ref.null exn))
    (func (export "save") (param i32)
      i32.const 0
      (block $caught (result exnref)
        (try_table (catch_all_ref $caught) local.get 0 throw $event)
        unreachable)
      table.set $slots))`)
  const consumer = assemble(`(module
    (import "m" "event" (tag $event (param i32)))
    (import "m" "slots" (table $slots 2 3 exnref))
    (type $entries (array (mut exnref)))
    (elem $empty exnref (ref.null noexn))
    (func (export "empty") (result i32)
      i32.const 0 i32.const 1 array.new_elem $entries $empty
      i32.const 0 array.get $entries ref.is_null)
    (func (export "copy") i32.const 1 i32.const 0 i32.const 1 table.copy $slots $slots)
    (func (export "clear") i32.const 0 i32.const 0 i32.const 1 table.init $slots $empty)
    (func (export "grow") (result i32) i32.const 1 table.get $slots i32.const 1 table.grow $slots)
    (func (export "read") (param i32) (result i32)
      (block $found (result i32)
        (block $other
          (try_table (catch $event $found) (catch_all $other)
            local.get 0 table.get $slots throw_ref)
          unreachable)
        i32.const -1)))`)
  const load = (bytes, m) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {m}).exports
  const tag = () => new WebAssembly.Tag({parameters: ['i32']})
  const event = tag()
  const clients = [consumer, compile(recoverAll(consumer))]
  // Only the tag and table cross the module boundary.
  // Both the saved exception and the throw_ref operand stay inside Wasm.
  for (const bytes of [provider, compile(recoverAll(provider))]) {
    for (const client of clients) {
      const {save, slots} = load(bytes, {event})
      const api = load(client, {event, slots})
      assert.throws(() => api.read(0), WebAssembly.RuntimeError)
      save(42)
      assert.equal(api.read(0), 42)
      assert.equal(load(client, {event: tag(), slots}).read(0), -1)
      api.copy()
      assert.equal(api.empty(), 1)
      api.clear()
      assert.throws(() => api.read(0), WebAssembly.RuntimeError)
      assert.equal(api.grow(), 2)
      assert.equal(api.grow(), -1)
      save(-7)
      assert.equal(api.read(0), -7)
      assert.equal(api.read(1), 42)
      assert.equal(api.read(2), 42)
    }
  }
  const wrong = assemble('(module (table (export "slots") 2 3 eqref))')
  for (const client of clients) {
    assert.throws(() => load(client, {event, slots: load(wrong, {}).slots}), WebAssembly.LinkError)
  }
  const strict = assemble(`(module
    (import "m" "slots" (table $slots 2 3 (ref exn)))
    (func (export "read") i32.const 0 table.get $slots throw_ref))`)
  const {slots} = load(provider, {event})
  for (const bytes of [strict, compile(recover(strict, 'read'))]) {
    assert.throws(() => load(bytes, {slots}), WebAssembly.LinkError)
  }
  const seeded = assemble(`(module
    (import "m" "seed" (global $seed (ref exn)))
    (table (export "saved") 1 (ref exn) (global.get $seed)))`)
  const source = recover(seeded, 'saved')
  assert.match(source, /\(table \S+ exception 1 :init \(global\/get /)
  assert.equal(WebAssembly.validate(compile(source)), true)
  checkInvalidTables(recover, [
    ['(table 1 exnref)', 'i32.const 0 call_indirect (type 0)', 'unsupported call'],
    ['(table 1 exnref)', 'i32.const 0 ref.null none table.set 0', 'invalid'],
    ['(table 1 exnref) (table 1 eqref)', 'i32.const 0 i32.const 0 i32.const 1 table.copy 0 1'],
    ['(table 1 exnref (ref.null none))', 'table.size 0 drop'],
    ['(table 1 (ref exn) (ref.null noexn))', 'table.size 0 drop'],
  ])
}

function checkEqualityTables(compile, recover, recoverAll, make) {
  const provider = assemble(`(module
    (type $box (struct (field i32)))
    (import "m" "seed" (global $seed (ref struct)))
    (table $cells (export "cells") 4 5 eqref (global.get $seed))
    (global $n (ref i31) (ref.i31 (i32.const -7)))
    (elem (table $cells) (i32.const 1) (ref i31) (global.get $n))
    (elem (table $cells) (i32.const 2) structref (ref.null $box))
    (elem (table $cells) (i32.const 3) eqref (ref.i31 (i32.const 0))))`)
  const client = assemble(`(module
    (import "m" "cells" (table $cells 4 5 eqref))
    (table $fixed 1 (ref eq) (ref.i31 (i32.const 42)))
    (table $records 1 structref)
    (table $arrays 1 arrayref)
    (elem $values eqref (ref.null none) (ref.i31 (i32.const -1)))
    (func (export "read") (param i32) (result eqref) local.get 0 table.get $cells)
    (func (export "save") (param (ref struct) (ref array))
      i32.const 0 local.get 0 table.set $records
      i32.const 0 local.get 1 table.set $arrays
      i32.const 0 i32.const 0 i32.const 1 table.copy $cells $records
      i32.const 1 i32.const 0 i32.const 1 table.copy $cells $arrays
      i32.const 2 i32.const 0 i32.const 1 table.copy $cells $fixed)
    (func (export "grow") (param (ref array)) (result i32)
      local.get 0 i32.const 1 table.grow $cells)
    (func (export "fill") (param (ref struct))
      i32.const 0 local.get 0 i32.const 2 table.fill $cells)
    (func (export "reset") i32.const 0 i32.const 0 i32.const 2 table.init $cells $values))`)
  const seed = make.record()
  const record = make.record()
  const array = make.array(1)
  const load = (bytes, m) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {m}).exports
  const providers = [provider, compile(recover(provider, 'cells'))]
  for (const code of [client, compile(recoverAll(client))]) {
    for (const bytes of providers) {
      const {cells} = load(bytes, {seed})
      const api = load(code, {cells})
      assert.equal(api.read(0), seed)
      assert.equal(api.read(1), -7)
      assert.equal(api.read(2), null)
      assert.equal(api.read(3), 0)
      api.save(record, array)
      assert.equal(cells.get(0), record)
      assert.equal(cells.get(1), array)
      assert.equal(cells.get(2), 42)
      assert.equal(api.grow(array), 4)
      assert.equal(api.read(4), array)
      api.fill(seed)
      assert.equal(api.read(1), seed)
      api.reset()
      assert.equal(api.read(0), null)
      assert.equal(api.read(1), -1)
      assert.equal(api.read(4), array)
    }
    // A shared mutable table must have the exact element type.
    for (const type of ['structref', 'arrayref', 'i31ref', '(ref eq) (ref.i31 (i32.const 0))']) {
      const other = assemble(`(module (table (export "cells") 4 5 ${type}))`)
      assert.throws(() => load(code, load(other, {})), WebAssembly.LinkError)
    }
  }
  const segment = assemble(`(module
    (type $rows (array (mut eqref)))
    (import "m" "seed" (global $seed (ref array)))
    (table 1 eqref)
    (elem $refs (ref array) (global.get $seed))
    (func (export "array") (result eqref)
      i32.const 0 i32.const 1 array.new_elem $rows $refs i32.const 0 array.get $rows)
    (func (export "slot") (result eqref)
      i32.const 0 i32.const 0 i32.const 1 table.init 0 $refs i32.const 0 table.get 0))`)
  for (const code of [segment, compile(recoverAll(segment))]) {
    const api = load(code, {seed: array})
    assert.equal(api.array(), array)
    assert.equal(api.slot(), array)
  }
  checkInvalidTables(recover, [
    ['(table 1 eqref)', 'i32.const 0 call_indirect (type 0)', 'unsupported call'],
    ['(table 1 eqref)', 'i32.const 0 ref.null extern table.set 0', 'invalid'],
    ['(table 1 i31ref) (table 1 eqref)', 'i32.const 0 i32.const 0 i32.const 1 table.copy 0 1'],
    // The destination accepts arrays, but the declared segment does not.
    ['(table 1 eqref) (elem (i32.const 0) structref (ref.null array))', 'table.size 0 drop'],
    ['(table 1 eqref) (elem (i32.const 0) arrayref (ref.i31 (i32.const 1)))', 'table.size 0 drop'],
    ['(table 1 arrayref (ref.null struct))', 'table.size 0 drop'],
    ['(table 1 structref (ref.i31 (i32.const 1)))', 'table.size 0 drop'],
    ['(table 1 eqref (ref.null 0))', 'table.size 0 drop'],
    ['(table 1 (ref eq) (ref.null none))', 'table.size 0 drop'],
  ])
}

function checkI31Tables(compile, recover, recoverAll) {
  const provider = assemble(`(module (table (export "slots") 2 3 i31ref (ref.null none)))`)
  const client = assemble(`(module
    (import "m" "slots" (table $slots 2 3 i31ref))
    (import "m" "seed" (global $seed i32))
    (table $fixed 1 (ref i31) (ref.i31 (i32.sub (global.get $seed) (i32.const 1))))
    (global $packed (ref i31) (ref.i31 (i32.const -7)))
    (elem (table $slots) (i32.const 1) (ref i31) (ref.i31 (i32.const 0)))
    (elem $reset i31ref (global.get $packed) (ref.null none))
    (func (export "read") (param i32) (result i31ref) local.get 0 table.get $slots)
    (func (export "write") (param i32) i32.const 0 local.get 0 ref.i31 table.set $slots)
    (func (export "grow") (param i32) (result i32) local.get 0 ref.i31 i32.const 1 table.grow $slots)
    (func (export "copy") i32.const 1 i32.const 0 i32.const 1 table.copy $slots $fixed)
    (func (export "fill") i32.const 0 ref.null i31 i32.const 2 table.fill $slots)
    (func (export "reset") i32.const 0 i32.const 0 i32.const 2 table.init $slots $reset)
    (func (export "drop") elem.drop $reset))`)
  const link = (bytes, slots) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {slots, seed: -41}}).exports
  for (const bytes of [provider, compile(recover(provider, 'slots'))]) {
    const module = new WebAssembly.Module(bytes)
    const fresh = () => new WebAssembly.Instance(module).exports.slots
    for (const code of [client, compile(recoverAll(client))]) {
      const slots = fresh()
      const api = link(code, slots)
      assert.equal(api.read(0), null)
      assert.equal(api.read(1), 0)
      assert.throws(() => api.read(2), WebAssembly.RuntimeError)
      api.write(0x40000000)
      assert.equal(slots.get(0), -1073741824)
      assert.equal(api.grow(-1), 2)
      assert.equal(api.grow(0), -1)
      assert.equal(api.read(2), -1)
      api.copy()
      assert.equal(api.read(1), -42)
      api.fill()
      assert.equal(api.read(0), null)
      api.reset()
      assert.equal(api.read(0), -7)
      assert.equal(api.read(1), null)
      api.drop()
      assert.throws(api.reset, WebAssembly.RuntimeError)
      const wrong = new WebAssembly.Table({element: 'externref', initial: 2, maximum: 3})
      assert.throws(() => link(code, wrong), WebAssembly.LinkError)
    }
    assert.equal(link(compile(recover(client, 'read')), fresh()).read(1), 0)
  }
  // The same passive entries can initialize a table or a wider array.
  const transfer = assemble(`(module
    (type $rows (array (mut eqref)))
    (table 1 i31ref)
    (elem $entries (ref i31) (ref.i31 (i32.const -9)))
    (func (export "read") (result eqref)
      i32.const 0 i32.const 1 array.new_elem $rows $entries
      i32.const 0 array.get $rows)
    (func (export "init") (result eqref) (local (ref $rows))
      i32.const 1 array.new_default $rows local.tee 0
      i32.const 0 i32.const 0 i32.const 1 array.init_elem $rows $entries
      local.get 0 i32.const 0 array.get $rows)
    (func (export "slot") (result i31ref)
      i32.const 0 i32.const 0 i32.const 1 table.init 0 $entries
      i32.const 0 table.get 0))`)
  for (const bytes of [transfer, compile(recoverAll(transfer))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.read(), -9)
    assert.equal(api.init(), -9)
    assert.equal(api.slot(), -9)
  }
  checkInvalidTables(recover, [
    ['(table 1 i31ref)', 'i32.const 0 call_indirect (type 0)', 'unsupported call'],
    ['(table 1 i31ref)', 'i32.const 0 ref.null extern table.set 0', 'invalid'],
    ['(table 1 i31ref) (table 1 externref)', 'i32.const 0 i32.const 0 i32.const 1 table.copy 0 1'],
    ['(table 1 i31ref (ref.null extern))', 'table.size 0 drop'],
    ['(table 1 (ref i31) (ref.null i31))', 'table.size 0 drop'],
  ])
}

function checkExternTables(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (import "host" "seed" (global $seed (ref extern)))
    (import "host" "slots" (table $slots 2 4 externref))
    (export "shared" (table $slots))
    (table $local (export "local") 3 externref (ref.null noextern))
    (table $fixed 2 (ref extern) (global.get $seed))
    (elem (table $slots) (i32.const 1) (ref extern) (global.get $seed))
    (elem $reset externref (ref.null extern) (global.get $seed))
    (func (export "read") (param i32) (result externref) local.get 0 table.get $slots)
    (func (export "write") (param i32 externref) local.get 0 local.get 1 table.set $slots)
    (func (export "size") (result i32) table.size $slots)
    (func (export "grow") (param (ref extern)) (result i32)
      local.get 0 i32.const 1 table.grow $slots)
    (func (export "copy") i32.const 0 i32.const 0 i32.const 2 table.copy $local $fixed)
    (func (export "fill") (param externref)
      i32.const 1 local.get 0 i32.const 2 table.fill $local)
    (func (export "reset") i32.const 0 i32.const 0 i32.const 2 table.init $local $reset)
    (func (export "drop") elem.drop $reset))`)
  const seed = {}
  const token = {}
  const load = bytes => {
    const slots = new WebAssembly.Table({element: 'externref', initial: 2, maximum: 4}, null)
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {seed, slots}}).exports
    return {slots, api}
  }
  for (const bytes of [raw, compile(recover(raw, 'read'))]) {
    const {slots, api} = load(bytes)
    assert.equal(api.read(1), seed)
    slots.set(0, token)
    assert.equal(api.read(0), token)
    assert.throws(() => api.read(2), WebAssembly.RuntimeError)
  }
  const source = recoverAll(raw)
  assert.match(source, /\(table \S+ extern\/T 2 :init \(global\/get /)
  for (const bytes of [raw, compile(source)]) {
    const {slots, api} = load(bytes)
    assert.equal(api.shared, slots)
    assert.equal(api.local.get(0), null)
    api.write(0, token)
    assert.equal(slots.get(0), token)
    api.write(0, null)
    assert.equal(slots.get(0), null)
    assert.throws(() => api.write(2, token), WebAssembly.RuntimeError)
    assert.equal(api.grow(token), 2)
    assert.equal(api.read(2), token)
    assert.equal(api.size(), 3)
    api.copy()
    assert.equal(api.local.get(0), seed)
    api.fill(token)
    assert.equal(api.local.get(1), token)
    assert.equal(api.local.get(2), token)
    api.reset()
    assert.equal(api.local.get(0), null)
    assert.equal(api.local.get(1), seed)
    api.drop()
    assert.throws(api.reset, WebAssembly.RuntimeError)
  }
  checkInvalidTables(recover, [
    ['(table 1 externref)', 'i32.const 0 call_indirect (type 0)', 'unsupported call'],
    ['(table 1 externref)', 'i32.const 0 return_call_indirect (type 0)', 'unsupported call'],
    ['(table 1 externref)', 'i32.const 0 ref.null func table.set 0', 'invalid'],
  ])
}

function checkExternRecovery(compile, recover, recoverAll) {
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const token = Object.freeze({})
  for (const [type, name] of [['(ref extern)', 'extern/T'], ['externref', '(Nullable extern/T)']]) {
    const provider = assemble(`(module
      (func (export "echo") (param ${type}) (result ${type}) local.get 0))`)
    const client = assemble(`(module
      (import "host" "echo" (func $echo (param ${type}) (result ${type})))
      (func (export "relay") (param ${type}) (result ${type}) local.get 0 call $echo))`)
    const echo = recover(provider, 'echo')
    assert.ok(echo.includes(`] ${name}`), echo)
    const relay = recoverAll(client)
    assert.ok(relay.includes(`"echo" [${name}] ${name}`), relay)
    for (const [a, b] of [[provider, compile(relay)], [compile(echo), client]]) {
      const {relay} = load(b, {host: load(a)})
      assert.equal(relay(token), token)
      if (type === 'externref') assert.equal(relay(null), null)
      else assert.throws(() => relay(null), TypeError)
    }
  }

  for (const [result, body] of [
    ['eqref', 'local.get 0'],
    ['externref', 'ref.null none'],
    ['(ref extern)', 'local.get 0'],
    ['i32', 'local.get 0 local.get 0 ref.eq'],
  ]) {
    const invalid = assemble(`(module
      (func (export "bad") (param externref) (result ${result}) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }

  const storage = assemble(`(module
    (type $items (array (mut externref)))
    (type $box (struct (field (ref extern))))
    (global $saved (export "saved") (mut externref) (ref.null noextern))
    (func (export "optional") (param externref i32) (result externref)
      (local $value externref)
      local.get 1 if local.get 0 local.set $value end local.get $value)
    (func (export "save") (param (ref extern))
      local.get 0 struct.new $box struct.get $box 0
      array.new_fixed $items 1 i32.const 0 array.get $items global.set $saved)
    (func (export "read") (result (ref extern)) global.get $saved ref.as_non_null))`)
  for (const binary of [storage, compile(recoverAll(storage))]) {
    const {saved, save, read, optional} = load(binary)
    assert.equal(optional(token, 0), null)
    assert.equal(optional(token, 1), token)
    assert.equal(saved.value, null)
    assert.throws(read, WebAssembly.RuntimeError)
    save(token)
    assert.equal(saved.value, token)
    assert.equal(read(), token)
  }
}

function checkOpenRecords(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $open (sub (struct (field i32))))
    (type $fixed (struct (field i32)))
    (type $again (sub (struct (field i32))))
    (func (export "make") (param i32) (result (ref $open)) local.get 0 struct.new $open)
    (func (export "read") (param (ref $again)) (result i32) local.get 0 struct.get $again 0)
    (func (export "fixed") (param i32) (result (ref $fixed)) local.get 0 struct.new $fixed)
    (func (export "get") (param (ref $fixed)) (result i32) local.get 0 struct.get $fixed 0))`)
  const source = recoverAll(raw)
  assert.equal(source.match(/:wasm\/open/g)?.length, 1)
  assert.equal(source.match(/\(struct /g)?.length, 2)
  const rebuilt = compile(source)
  execFileSync('wasm-tools', ['validate'], {input: rebuilt})
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const original = load(raw)
  const roundTrip = load(rebuilt)
  const child = load(assemble(`(module
    (type $base (sub (struct (field i32))))
    (type $child (sub final $base (struct (field i32) (field i64))))
    (func (export "make") (result (ref $child)) i32.const 37 i64.const 0 struct.new $child))`)).make()
  for (const [make, use] of [[original, roundTrip], [roundTrip, original]]) {
    assert.equal(use.read(child), 37)
    assert.throws(() => use.get(child), TypeError)
    assert.equal(use.read(make.make(42)), 42)
    assert.equal(use.get(make.fixed(-5)), -5)
    assert.throws(() => use.read(make.fixed(42)), TypeError)
    assert.throws(() => use.get(make.make(42)), TypeError)
  }
  assert.equal(load(compile(recover(raw, 'read'))).read(original.make(7)), 7)
  assert.equal(original.read(load(compile(recover(raw, 'make'))).make(8)), 8)
  for (const field of ['exnref', '(ref null $node)', '(mut i8)']) {
    const bytes = assemble(`(module (type $node (sub (struct (field ${field}))))
      (func (export "make") (result (ref $node)) struct.new_default $node)
      (func (export "pass") (param (ref $node)) (result (ref $node)) local.get 0))`)
    const before = load(bytes)
    const after = load(compile(recoverAll(bytes)))
    const node = before.make()
    assert.equal(before.pass(after.pass(node)), node)
    assert.doesNotThrow(() => before.pass(after.make()))
  }
}

function checkRecordParents(compile, recover, recoverAll) {
  // The children have identical fields and differ only in the declared parent.
  const raw = assemble(`(module
    (type $base (sub (struct (field $value i32))))
    (type $child (sub final $base (struct (field $renamed i32) (field i64))))
    (type $other (sub (struct (field i32) (field i64))))
    (type $unrelated (sub final $other (struct (field i32) (field i64))))
    (func (export "make") (param i32 i64) (result (ref $child))
      local.get 0 local.get 1 struct.new $child)
    (func (export "unrelated") (result (ref $unrelated)) struct.new_default $unrelated)
    (func (export "read") (param (ref $base)) (result i32) local.get 0 struct.get $base 0)
    (func (export "viaParent") (param (ref $child)) (result i32) local.get 0 struct.get $base 0)
    (func (export "widen") (param (ref null $child)) (result (ref null $base)) local.get 0)
    (func (export "extra") (param (ref $child)) (result i64) local.get 0 struct.get $child 1))`)
  const constructor = `
    (struct Child [(value i32/T) (extra i64/T)] :wasm/parent Base)
    (struct Base [(value i32/T)] :wasm/open)
    (fn make [(x i32/T) (y i64/T)] Child (new Child x y))`
  const direct = compile(`${constructor}
    (fn read [(b Base)] i32/T (get b value))
    (fn viaParent [(c Child)] i32/T (get (as Base c) value))
    (fn widen [(c (Nullable Child))] (Nullable Base) (as (Nullable Base) c))
    (fn extra [(c Child)] i64/T (get c extra))`)
  const load = bytes => {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  }
  const source = recoverAll(raw)
  assert.equal(source.match(/:wasm\/parent /g)?.length, 2, source)
  const rebuilt = compile(source)
  const original = load(raw)
  const restored = load(rebuilt)
  const distinct = [original.unrelated(), restored.unrelated()]
  const modules = [original, restored, load(direct), load(compile(recoverAll(rebuilt)))]
  // Neither the handwritten constructor nor the selected export mentions the base in its signature.
  const selected = recover(raw, 'make')
  assert.equal(selected.match(/:wasm\/open/g)?.length, 1, selected)
  assert.equal(selected.match(/:wasm\/parent /g)?.length, 1, selected)
  const children = [...modules, load(compile(constructor)), load(compile(selected))]
    .map(api => api.make(42, 9007199254740993n))
  for (const api of modules) {
    assert.equal(api.widen(null), null)
    for (const child of children) {
      assert.equal(api.widen(child), child)
      assert.equal(api.viaParent(child), 42)
      assert.equal(api.read(child), 42)
      assert.equal(api.extra(child), 9007199254740993n)
    }
    for (const other of distinct) {
      assert.throws(() => api.read(other), TypeError)
      assert.throws(() => api.extra(other), TypeError)
    }
  }
}

function checkRecordAncestors(compile, recover, recoverAll) {
  const depth = n => assemble(`(module
    (type (sub (struct)))
    ${Array.from({length: n}, (_, i) => `(type (sub ${i} (struct)))`).join(' ')}
    (func (export "up") (param (ref ${n})) (result (ref 0)) local.get 0))`)
  const limit = depth(63)
  const deep = recover(limit, 'up')
  assert.equal(deep.match(/:wasm\/parent /g)?.length, 63, deep)
  execFileSync('wasm-tools', ['validate'], {input: compile(deep)})
  assert.equal(recover(depth(64), 'up'), 'signature')

  // The result type uses an equivalent root outside the leaf's declared chain.
  const duplicates = assemble(`(module
    (type $root (sub (struct)))
    (type $copy (sub (struct)))
    (type $mid (sub $copy (struct (field i32))))
    (type $leaf (sub final $mid (struct (field i32))))
    (func (export "keep") (param (ref $root)) (result (ref $root)) local.get 0)
    (func (export "up") (param (ref $leaf)) (result (ref $root)) local.get 0)
    (func (export "make") (result (ref $leaf)) struct.new_default $leaf))`)
  const merged = recoverAll(duplicates)
  assert.equal(merged.match(/\(struct /g)?.length, 3, merged)
  for (const bytes of [duplicates, compile(merged)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const leaf = api.make()
    assert.equal(api.keep(api.up(leaf)), leaf)
  }

  // Only the grandparent differs between these two chains.
  const raw = assemble(`(module
    (type $base (sub (struct (field (mut i32)))))
    (type $mid (sub $base (struct (field (mut i32)) (field i64))))
    (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
    (type $empty (sub (struct)))
    (type $other (sub $empty (struct (field (mut i32)) (field i64))))
    (type $unrelated (sub final $other (struct (field (mut i32)) (field i64) (field i32))))
    (func (export "make") (param i32 i64 i32) (result (ref $leaf))
      local.get 0 local.get 1 local.get 2 struct.new $leaf)
    (func (export "unrelated") (result (ref $unrelated)) struct.new_default $unrelated)
    (func (export "root") (param (ref null $leaf)) (result (ref null $base)) local.get 0)
    (func (export "middle") (param (ref $leaf)) (result (ref $mid)) local.get 0)
    (func (export "read") (param (ref $base)) (result i32) local.get 0 struct.get $base 0)
    (func (export "write") (param (ref $leaf) i32) local.get 0 local.get 1 struct.set $base 0)
    (func (export "wide") (param (ref $mid)) (result i64) local.get 0 struct.get $mid 1)
    (func (export "last") (param (ref $leaf)) (result i32) local.get 0 struct.get $leaf 2))`)
  const constructor = `
    (struct Leaf [(mut x i32/T) (y i64/T) (z i32/T)] :wasm/parent Middle)
    (struct Middle [(mut x i32/T) (y i64/T)] :wasm/open :wasm/parent Base)
    (struct Base [(mut x i32/T)] :wasm/open)
    (fn make [(x i32/T) (y i64/T) (z i32/T)] Leaf (new Leaf x y z))`
  const direct = compile(`${constructor}
    (fn root [(x (Nullable Leaf))] (Nullable Base) (as (Nullable Base) x))
    (fn middle [(x Leaf)] Middle (as Middle x))`)
  const load = bytes => {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  }
  const source = recoverAll(raw)
  assert.equal(source.match(/:wasm\/open :wasm\/parent /g)?.length, 2, source)
  const rebuilt = compile(source)
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(load)
  const selected = recover(raw, 'make')
  assert.equal(selected.match(/:wasm\/open/g)?.length, 2, selected)
  assert.equal(selected.match(/:wasm\/parent /g)?.length, 2, selected)
  const handwritten = load(direct)
  const makers = [...modules, handwritten, load(compile(constructor)), load(compile(selected))]
  for (const api of modules) {
    assert.equal(api.root(null), null)
    for (const maker of makers) {
      const leaf = maker.make(37, 9007199254740993n, 5)
      assert.equal(api.root(leaf), leaf)
      assert.equal(api.middle(leaf), leaf)
      assert.equal(api.read(leaf), 37)
      assert.equal(api.wide(handwritten.middle(leaf)), 9007199254740993n)
      api.write(leaf, 42)
      assert.equal(modules[0].read(handwritten.root(leaf)), 42)
      assert.equal(api.last(leaf), 5)
    }
    for (const other of modules) {
      const unrelated = other.unrelated()
      assert.throws(() => api.read(unrelated), TypeError)
      assert.throws(() => api.wide(unrelated), TypeError)
      assert.throws(() => api.last(unrelated), TypeError)
    }
  }
}

function checkReadOnlyRefinement(compile, recoverAll) {
  const raw = assemble(`(module
    (type $item (sub (struct (field i32))))
    (type $detail (sub final $item (struct (field i32) (field i64))))
    (type $base (sub (struct (field (ref null $item)))))
    (type $leaf (sub final $base (struct (field (ref $detail)))))
    (func (export "make") (param i32 i64) (result (ref $leaf))
      local.get 0 local.get 1 struct.new $detail struct.new $leaf)
    (func (export "first") (param (ref $base)) (result (ref null $item))
      local.get 0 struct.get $base 0)
    (func (export "wide") (param (ref $leaf)) (result (ref null $item))
      local.get 0 struct.get $leaf 0)
    (func (export "detail") (param (ref $leaf)) (result (ref $detail))
      local.get 0 struct.get $leaf 0))`)
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(bytes => {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  })
  for (const maker of modules) {
    const leaf = maker.make(42, 17n)
    for (const reader of modules) {
      assert.equal(reader.first(leaf), maker.detail(leaf))
      assert.equal(reader.wide(leaf), maker.detail(leaf))
    }
  }
}

function checkRecursiveParents(compile, recover, recoverAll) {
  // The only edge back to the root is the parent declaration.
  const group = `(rec
    (type $root (sub (struct (field (mut (ref null $leaf))))))
    (type $leaf (sub final $root (struct (field (mut (ref null $leaf))) (field i32)))))`
  const copy = group.replaceAll('$root', '$base').replaceAll('$leaf', '$copy')
  const raw = assemble(`(module ${group} ${copy}
    (func (export "make") (param i32) (result (ref $leaf))
      ref.null $leaf local.get 0 struct.new $leaf)
    (func (export "link") (param (ref $base) (ref $copy))
      local.get 0 local.get 1 struct.set $base 0)
    (func (export "next") (param (ref $leaf)) (result (ref null $leaf))
      local.get 0 struct.get $leaf 0))`)
  // Name order would put A before its parent without the explicit dependency.
  const direct = compile(`
    (struct A [(mut item (Nullable A)) (n i32/T)] :wasm/parent Parent)
    (struct Parent [(mut next (Nullable A))] :wasm/open)
    (fn make [(n i32/T)] A (new A (ref/null A) n))
    (fn link [(p Parent) (x A)] unit/T (set p next (ref/nullable x)))
    (fn next [(a A)] (Nullable A) (get a item))`)
  const source = recoverAll(raw)
  assert.equal(source.match(/\(struct /g)?.length, 2, source)
  const rebuilt = compile(source)
  const modules = [raw, direct, rebuilt, compile(recoverAll(rebuilt))].map(bytes => {
    execFileSync('wasm-tools', ['validate'], {input: bytes})
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  })
  for (const writer of modules) {
    for (const reader of modules) {
      const leaf = reader.make(42)
      assert.equal(writer.next(leaf), null)
      writer.link(leaf, leaf)
      assert.equal(reader.next(leaf), leaf)
    }
  }
}

function loadInherited(bytes) {
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

function checkRecordGlobalAliases(compile, recover, recoverAll) {
  const types = `
    (type $base (sub (struct (field (mut i32)))))
    (type $mid (sub $base (struct (field (mut i32)) (field i64))))
    (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))`
  const item = '(struct.new $leaf (i32.const 7) (i64.const 0) (i32.const 1))'
  const raw = assemble(`(module ${types}
    (global $seed (export "seed") (ref $leaf) ${item})
    (global $midpoint (ref $mid) (global.get $seed))
    (global $alias (export "alias") (ref null $base) (global.get $midpoint))
    (global (export "fresh") (ref $base) ${item})
    (global (export "missing") (ref null $base) (ref.null $leaf))
    (global (export "slot") (mut (ref null $base)) (global.get $seed))
    (global (export "exact") (mut (ref null $leaf)) (global.get $seed))
    (func (export "write") (param i32) global.get $alias local.get 0 struct.set $base 0)
    (func (export "read") (result i32) global.get $seed struct.get $leaf 0))`)
  const direct = compile(`
    (struct Base [(mut n i32/T)] :wasm/open)
    (struct Mid [(mut n i32/T) (m i64/T)] :wasm/open :wasm/parent Base)
    (struct Leaf [(mut n i32/T) (m i64/T) (tag i32/T)] :wasm/parent Mid)
    (global seed Leaf (new Leaf 7 (i64/literal "0") 1))
    (global midpoint Mid (as Mid (global/get seed)))
    (global alias (Nullable Base) (as (Nullable Base) (global/get midpoint)))
    (global fresh Base (as Base (new Leaf 7 (i64/literal "0") 1)))
    (global missing (Nullable Base) (ref/null Base))
    (global (mut slot) (Nullable Base) (as (Nullable Base) (global/get seed)))
    (global (mut exact) (Nullable Leaf) (ref/nullable (global/get seed)))
    (export "seed" (global seed))
    (export "alias" (global alias))
    (export "fresh" (global fresh))
    (export "missing" (global missing))
    (export "slot" (global slot))
    (export "exact" (global exact))
    (fn write [(n i32/T)] unit/T (set (ref/require-non-null (global/get alias)) n n))
    (fn read [] i32/T (get (global/get seed) n))`)
  const client = assemble(`(module ${types}
    (import "env" "seed" (global $seed (ref $leaf)))
    (import "env" "slot" (global $slot (mut (ref null $base))))
    (global (export "view") (ref $base) (global.get $seed))
    (func (export "clear") ref.null $base global.set $slot))`)
  const clients = [client, compile(recoverAll(client))].map(bytes => new WebAssembly.Module(bytes))
  const rebuilt = compile(recoverAll(raw))
  for (const bytes of [raw, direct, rebuilt, compile(recoverAll(rebuilt))]) {
    for (const consumer of clients) {
      const env = loadInherited(bytes)
      const {seed, alias, fresh, missing, slot, exact} = env
      assert.equal(alias.value, seed.value)
      assert.equal(slot.value, seed.value)
      assert.notEqual(fresh.value, seed.value)
      assert.equal(missing.value, null)
      const api = new WebAssembly.Instance(consumer, {env}).exports
      assert.equal(api.view.value, seed.value)
      assert.throws(() => new WebAssembly.Instance(consumer, {env: {seed, slot: exact}}), WebAssembly.LinkError)
      api.clear()
      assert.equal(slot.value, null)
      env.write(42)
      assert.equal(env.read(), 42)
    }
  }
  const selected = loadInherited(compile(recover(raw, 'alias')))
  assert.deepEqual(Object.keys(selected), ['alias'])
  assert.notEqual(selected.alias.value, null)

  for (const [source, init] of [
    ['(global $g (ref $base) (struct.new_default $base))', '(ref $leaf) (global.get $g)'],
    ['(global $g (ref null $leaf) (ref.null $leaf))', '(ref $base) (global.get $g)'],
    ['(global $g (mut (ref $leaf)) ' + item + ')', '(ref $base) (global.get $g)'],
    ['', '(ref null $leaf) (ref.null $base)'],
  ]) {
    const bad = assemble(`(module ${types} ${source} (global (export "bad") ${init}))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'unsupported global type')
  }
}

function checkRecordTransfers(compile, recover, recoverAll) {
  const types = `
    (type $base (sub (struct (field (mut i32)))))
    (type $mid (sub $base (struct (field (mut i32)))))
    (type $leaf (sub final $mid (struct (field (mut i32)) (field i32))))`
  const active = assemble(`(module ${types}
    (table $slots 3 (ref null $base))
    (global $seed (ref $leaf) (struct.new $leaf (i32.const 42) (i32.const 0)))
    (elem (table $slots) (i32.const 0) (ref null $mid)
      (global.get $seed) (struct.new $leaf (i32.const 19) (i32.const 0)) (ref.null $leaf))
    (func (export "seed") (result (ref $leaf)) global.get $seed)
    (func (export "read") (param i32) (result (ref null $base)) local.get 0 table.get $slots)
    (func (export "value") (result i32) i32.const 1 table.get $slots struct.get $base 0))`)
  const initialized = compile(recoverAll(active))
  for (const api of [active, initialized, compile(recoverAll(initialized))].map(loadInherited)) {
    assert.equal(api.read(0), api.seed())
    assert.equal(api.value(), 19)
    assert.equal(api.read(2), null)
  }
  const imported = assemble(`(module ${types}
    (import "env" "slots" (table $slots 1 (ref null $base)))
    (func (export "size") (result i32) table.size $slots))`)
  const consumers = [imported, compile(recoverAll(imported))].map(bytes => new WebAssembly.Module(bytes))
  for (const [operation, expected] of [
    ['i32.const 0 i32.const 0 i32.const 0 table.copy $dst $src', 'unsupported table 0'],
    ['i32.const 0 i32.const 0 i32.const 0 table.init $dst $items', 'unsupported table 0'],
    ['i32.const 0 array.new_default $into i32.const 0 i32.const 0 array.new_default $from i32.const 0 i32.const 0 array.copy $into $from', 'invalid'],
    ['i32.const 0 i32.const 0 array.new_elem $into $items drop', 'invalid'],
    ['i32.const 0 array.new_default $into i32.const 0 i32.const 0 i32.const 0 array.init_elem $into $items', 'invalid'],
  ]) {
    const bad = assemble(`(module ${types}
      (type $from (array (ref null $base)))
      (type $into (array (mut (ref null $leaf))))
      (table $dst 1 (ref null $leaf)) (table $src 1 (ref null $base))
      (elem $items (ref null $base))
      (func (export "run") ${operation}))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'run'), expected)
  }
  for (const [name, optional] of [['mid', true], ['leaf', false], ['leaf', true]]) {
    const source = optional ? `(ref null $${name})` : `(ref $${name})`
    const item = `(struct.new $${name} (i32.const 42) ${name === 'leaf' ? '(i32.const 7)' : ''})`
    const raw = assemble(`(module ${types}
      (type $from (array ${source}))
      (type $into (array (mut (ref null $base))))
      (table $src (export "src") 1 ${source} ${optional ? '' : item})
      (table $dst (export "dst") 1 (ref null $base))
      (elem $items ${source} ${item} ${optional ? '(ref.null $' + name + ')' : ''})
      (func (export "make") (result (ref $${name})) ${item})
      (func (export "write") (param (ref $base) i32) local.get 0 local.get 1 struct.set $base 0)
      (func (export "read") (param (ref $${name})) (result i32) local.get 0 struct.get $${name} 0)
      (func (export "tables") (param ${source}) (result (ref null $base))
        i32.const 0 local.get 0 table.set $src
        i32.const 0 i32.const 0 i32.const 1 table.copy $dst $src
        i32.const 0 table.get $dst)
      (func (export "arrays") (param ${source}) (result (ref null $base)) (local $a (ref $into))
        i32.const 1 array.new_default $into local.tee $a i32.const 0
        local.get 0 i32.const 1 array.new $from i32.const 0 i32.const 1 array.copy $into $from
        local.get $a i32.const 0 array.get $into)
      (func (export "init") (param i32) (result (ref null $base))
        i32.const 0 local.get 0 i32.const 1 table.init $dst $items i32.const 0 table.get $dst)
      (func (export "create") (param i32) (result (ref null $base))
        local.get 0 i32.const 1 array.new_elem $into $items i32.const 0 array.get $into)
      (func (export "fill") (param i32) (result (ref null $base)) (local $a (ref $into))
        i32.const 1 array.new_default $into local.tee $a i32.const 0
        local.get 0 i32.const 1 array.init_elem $into $items local.get $a i32.const 0 array.get $into))`)
    const rebuilt = compile(recoverAll(raw))
    const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
    if (optional && name === 'leaf') {
      modules.push(loadInherited(compile(`
        (struct Base [(mut n i32/T)] :wasm/open)
        (struct Mid [(mut n i32/T)] :wasm/open :wasm/parent Base)
        (struct Leaf [(mut n i32/T) (tag i32/T)] :wasm/parent Mid)
        (table src (Nullable Leaf) 1)
        (table dst (Nullable Base) 1)
        (export "src" (table src))
        (export "dst" (table dst))
        (passive-elements items (Nullable Leaf) [(ref/nullable (new Leaf 42 7)) (ref/null Leaf)])
        (fn make [] Leaf (new Leaf 42 7))
        (fn write [(x Base) (n i32/T)] unit/T (set x n n))
        (fn read [(x Leaf)] i32/T (get x n))
        (fn tables [(x (Nullable Leaf))] (Nullable Base)
          (do
            (table/set src 0 x)
            (table/copy dst src 0 0 1)
            (table/get dst 0)))
        (fn arrays [(x (Nullable Leaf))] (Nullable Base)
          (let a (array/new-default (Nullable Base) 1)
            (do
              (array/copy a 0 (immutable-array/repeat x 1) 0 1)
              (array/get a 0))))
        (fn init [(i i32/T)] (Nullable Base)
          (do (table/init dst items 0 i 1) (table/get dst 0)))
        (fn create [(i i32/T)] (Nullable Base)
          (array/get (array/from-elements (Nullable Base) items i 1) 0))
        (fn fill [(i i32/T)] (Nullable Base)
          (let a (array/new-default (Nullable Base) 1)
            (do (array/init-elements items a 0 i 1) (array/get a 0))))`)))
    }
    for (const api of modules) {
      for (const consumer of consumers) {
        const link = slots => new WebAssembly.Instance(consumer, {env: {slots}}).exports
        assert.equal(link(api.dst).size(), 1)
        assert.throws(() => link(api.src), WebAssembly.LinkError)
      }
      const entry = api.init(0)
      assert.equal(api.read(entry), 42)
      assert.equal(api.create(0), entry)
      assert.equal(api.fill(0), entry)
      for (const init of [api.init, api.create, api.fill]) {
        if (optional) assert.equal(init(1), null)
        assert.throws(() => init(2), WebAssembly.RuntimeError)
      }
      for (const other of modules) {
        const child = other.make()
        for (const copy of [api.tables, api.arrays]) {
          assert.equal(copy(child), child)
          if (optional) assert.equal(copy(null), null)
          else assert.throws(() => copy(null), TypeError)
        }
        api.write(api.tables(child), 19)
        assert.equal(other.read(child), 19)
      }
    }
  }
}

function checkInheritedReferences(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $cell (struct (field i32)))
    (type $root (sub (struct (field (ref $cell)) (field (mut (ref null $cell))))))
    (type $leaf (sub final $root (struct (field (ref $cell)) (field (mut (ref null $cell))) (field i32))))
    (func (export "make") (param (ref $cell)) (result (ref $leaf))
      local.get 0 ref.null $cell i32.const 7 struct.new $leaf)
    (func (export "cell") (param i32) (result (ref $cell)) local.get 0 struct.new $cell)
    (func (export "keep") (param (ref $leaf)) (result (ref $leaf)) local.get 0)
    (func (export "first") (param (ref $root)) (result (ref $cell)) local.get 0 struct.get $root 0)
    (func (export "write") (param (ref $root) (ref null $cell)) local.get 0 local.get 1 struct.set $root 1)
    (func (export "read") (param (ref $leaf)) (result (ref null $cell)) local.get 0 struct.get $leaf 1))`)
  const direct = compile(`
    (struct Leaf [(original Cell) (mut current (Nullable Cell)) (tag i32/T)] :wasm/parent Root)
    (struct Root [(initial Cell) (mut slot (Nullable Cell))] :wasm/open)
    (struct Cell [(value i32/T)])
    (fn make [(x Cell)] Leaf (new Leaf x (ref/null Cell) 7))
    (fn cell [(x i32/T)] Cell (new Cell x))
    (fn first [(r Root)] Cell (get r initial))
    (fn write [(r Root) (v (Nullable Cell))] unit/T (set r slot v))
    (fn read [(x Leaf)] (Nullable Cell) (get x current))`)
  // Only the inherited fields refer to the cell in this selected export.
  const selected = recover(raw, 'keep')
  assert.equal(selected.match(/\(struct /g)?.length, 3, selected)
  const {keep} = loadInherited(compile(selected))
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, direct, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  for (const writer of modules) {
    for (const reader of modules) {
      const initial = reader.cell(11)
      const replacement = writer.cell(42)
      const leaf = keep(reader.make(initial))
      assert.equal(writer.first(leaf), initial)
      assert.equal(reader.read(leaf), null)
      writer.write(leaf, replacement)
      assert.equal(reader.read(leaf), replacement)
      assert.equal(reader.first(leaf), initial)
      writer.write(leaf, null)
      assert.equal(reader.read(leaf), null)
    }
  }
  // Narrowing the mutable slot would allow a root writer to store null in a required field.
  const invalid = assemble(`(module
    (type $cell (struct (field i32)))
    (type $root (sub (struct (field (mut (ref null $cell))))))
    (type $leaf (sub final $root (struct (field (mut (ref $cell))))))
    (func (export "keep") (param (ref $leaf)) (result (ref $leaf)) local.get 0))`)
  assert.equal(WebAssembly.validate(invalid), false)
  assert.equal(recover(invalid, 'keep'), 'signature')
}

function checkInheritedCallbacks(compile, recover, recoverAll) {
  for (const [parent, child] of [
    ['(mut funcref)', '(mut (ref null $f))'],
    ['(mut (ref null $f))', '(mut (ref $f))'],
    ['(ref $f)', '(ref null $f)'],
    ['(ref $f)', '(ref $g)'],
    ['(ref func)', 'funcref'],
    ['funcref', 'externref'],
  ]) {
    const invalid = assemble(`(module
      (type $f (func (result i32)))
      (type $g (func (result i64)))
      (type $root (sub (struct (field ${parent}))))
      (type $leaf (sub final $root (struct (field ${child}))))
      (func (export "run") (param (ref $leaf))))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), 'signature')
  }

  const raw = assemble(`(module
    (type $f (func (param i32) (result i32)))
    (type $root (sub (struct (field (mut (ref null $f))) (field (mut funcref)) (field funcref) (field funcref))))
    (type $leaf (sub final $root (struct (field (mut (ref null $f))) (field (mut funcref))
      (field (ref $f)) (field nullfuncref))))
    (func (export "inc") (type $f) local.get 0 i32.const 1 i32.add)
    (func (export "make") (param (ref $f)) (result (ref $leaf))
      ref.null $f ref.null func local.get 0 ref.null nofunc struct.new $leaf)
    (func (export "write") (param (ref $root) (ref null $f))
      local.get 0 local.get 1 struct.set $root 0)
    (func (export "erase") (param (ref $root) funcref)
      local.get 0 local.get 1 struct.set $root 1)
    (func (export "read") (param (ref $leaf)) (result funcref) local.get 0 struct.get $leaf 1)
    (func (export "first") (param (ref $root)) (result funcref) local.get 0 struct.get $root 2)
    (func (export "run") (param (ref $leaf)) (result i32)
      i32.const 40 local.get 0 struct.get $leaf 0 call_ref $f local.get 0 struct.get $leaf 2 call_ref $f))`)
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  const selected = loadInherited(compile(recover(raw, 'run')))
  for (const writer of modules) {
    for (const reader of modules) {
      const leaf = reader.make(writer.inc)
      assert.equal(reader.first(leaf), writer.inc)
      assert.throws(() => writer.run(leaf), WebAssembly.RuntimeError)
      writer.write(leaf, reader.inc)
      assert.equal(reader.run(leaf), 42)
      assert.equal(selected.run(leaf), 42)
      assert.throws(() => writer.write(leaf, writer.make), TypeError)
      writer.erase(leaf, writer.make)
      assert.equal(reader.read(leaf), writer.make)
      writer.erase(leaf, null)
      assert.equal(reader.read(leaf), null)
      writer.write(leaf, null)
      assert.throws(() => reader.run(leaf), WebAssembly.RuntimeError)
    }
  }

  const chainSource = `(module
    (type $base (sub (struct (field i32))))
    (rec (type $mid (sub $base (struct (field i32) (field (ref $visit)))))
         (type $child (sub final $mid (struct (field i32) (field (ref $visit)) (field i32))))
         (type $visit (func (param (ref $mid) (ref $child)) (result i32))))
    (func (export "sum") (type $visit)
      local.get 0 struct.get $mid 0 local.get 1 struct.get $child 2 i32.add)
    (func (export "make") (param (ref $visit)) (result (ref $child))
      i32.const 40 local.get 0 i32.const 2 struct.new $child)
    (func (export "call") (type $visit)
      local.get 0 local.get 1 local.get 0 struct.get $mid 1 call_ref $visit))`
  const chain = assemble(chainSource)
  // A separate singleton with matching parameters would lose its distinct identity on recovery.
  const separate = assemble(chainSource.replace('(export "call") (type $visit)',
    '(export "call") (param (ref $mid) (ref $child)) (result i32)'))
  assert.ok(WebAssembly.validate(separate))
  assert.equal(recover(separate, 'call'), 'signature')
  const source = loadInherited(chain)
  const target = loadInherited(compile(recoverAll(chain)))
  const child = source.make(target.sum)
  assert.equal(target.call(child, target.make(source.sum)), 42)

  const recursive = assemble(`(module
    (rec (type $root (sub (struct (field (mut (ref null $visit))))))
         (type $leaf (sub final $root (struct (field (mut (ref null $visit))) (field i32))))
         (type $visit (func (param (ref $leaf)) (result i32))))
    (func (export "make") (result (ref $leaf)) ref.null $visit i32.const 42 struct.new $leaf)
    (func (export "read") (type $visit) local.get 0 struct.get $leaf 1)
    (func (export "write") (param (ref $root) (ref null $visit))
      local.get 0 local.get 1 struct.set $root 0)
    (func (export "run") (type $visit)
      local.get 0 local.get 0 struct.get $leaf 0 call_ref $visit))`)
  const direct = compile(`
    (struct Root [(mut f (Nullable (FnRef Leaf i32/T)))] :wasm/open)
    (struct Leaf [(mut f (Nullable (FnRef Leaf i32/T))) (n i32/T)] :wasm/parent Root)
    (fn make [] Leaf (new Leaf (ref/null (FnRef Leaf i32/T)) 42))
    (fn read [(l Leaf)] i32/T (get l n))
    (fn write [(r Root) (f (Nullable (FnRef Leaf i32/T)))] unit/T (set r f f))
    (fn run [(l Leaf)] i32/T (apply (ref/require-non-null (get l f)) l))`)
  const linked = compile(recoverAll(recursive))
  const visitors = [recursive, direct, linked, compile(recoverAll(linked))].map(loadInherited)
  for (const writer of visitors) {
    for (const reader of visitors) {
      const leaf = reader.make()
      writer.write(leaf, reader.read)
      assert.equal(writer.run(leaf), 42)
      writer.write(leaf, null)
      assert.throws(() => reader.run(leaf), WebAssembly.RuntimeError)
    }
  }
}

function checkInheritedHandles(compile, recover, recoverAll) {
  for (const [base, child] of [
    ['(mut externref)', '(mut (ref extern))'],
    ['(mut exnref)', '(mut (ref null noexn))'],
    ['(ref extern)', 'externref'],
    ['externref', 'exnref'],
    ['anyref', 'externref'],
    ['eqref', 'exnref'],
  ]) {
    const invalid = assemble(`(module
      (type $root (sub (struct (field ${base}))))
      (type $leaf (sub final $root (struct (field ${child}))))
      (func (export "run") (param (ref $leaf))))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), 'signature')
  }

  const callback = assemble(`(module
    (type $root (sub (struct)))
    (type $data (sub final $root (struct (field exnref))))
    (type $mid (func (param (ref $data))))
    (type $outer (func (param (ref $mid))))
    (func (export "supply") (type $outer))
    (func (export "run") (param (ref $outer)) (result i32) i32.const 42))`)
  const client = loadInherited(compile(recover(callback, 'run')))
  assert.equal(client.run(loadInherited(callback).supply), 42)
  assert.throws(() => client.run(null), TypeError)

  const raw = assemble(`(module
    (type $root (sub (struct (field externref) (field (mut externref)) (field externref))))
    (type $leaf (sub final $root (struct (field (ref extern)) (field (mut externref)) (field nullexternref))))
    (func (export "make") (param (ref extern)) (result (ref $leaf))
      local.get 0 ref.null extern ref.null noextern struct.new $leaf)
    (func (export "first") (param (ref $root)) (result externref) local.get 0 struct.get $root 0)
    (func (export "write") (param (ref $root) externref) local.get 0 local.get 1 struct.set $root 1)
    (func (export "read") (param (ref $leaf)) (result externref) local.get 0 struct.get $leaf 1)
    (func (export "empty") (param (ref $leaf)) (result i32) local.get 0 struct.get $leaf 2 ref.is_null))`)
  const direct = compile(`
    (struct Root [(first (Nullable extern/T)) (mut slot (Nullable extern/T)) (empty (Nullable extern/T))] :wasm/open)
    (struct Leaf [(first extern/T) (mut slot (Nullable extern/T)) (empty (Nullable noextern/T))] :wasm/parent Root)
    (fn make [(h extern/T)] Leaf (new Leaf h (ref/null extern/T) (ref/null noextern/T)))
    (fn first [(r Root)] (Nullable extern/T) (get r first))
    (fn write [(r Root) (h (Nullable extern/T))] unit/T (set r slot h))
    (fn read [(l Leaf)] (Nullable extern/T) (get l slot))
    (fn empty [(l Leaf)] bool/T (ref/is-null (get l empty)))`)
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, direct, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  const selected = loadInherited(compile(recover(raw, 'read')))
  for (const writer of modules) {
    assert.throws(() => writer.make(null), TypeError)
    for (const reader of modules) {
      const original = {}
      const leaf = reader.make(original)
      assert.equal(writer.empty(leaf), 1)
      assert.equal(writer.read(leaf), null)
      for (const value of [{}, undefined, false, 0, 'text', null]) {
        writer.write(leaf, value)
        assert.equal(reader.read(leaf), value)
        assert.equal(selected.read(leaf), value)
        assert.equal(writer.first(leaf), original)
      }
    }
  }

  const caught = assemble(`(module
    (import "m" "event" (tag $event (param i32)))
    (rec (type $root (sub (struct (field (ref null $leaf)) (field (mut exnref)))))
         (type $leaf (sub final $root (struct (field (ref null $leaf)) (field (mut exnref)) (field exnref)))))
    (func (export "make") (result (ref $leaf)) struct.new_default $leaf)
    (func (export "save") (param (ref $root) i32)
      local.get 0
      (block $caught (result exnref)
        (try_table (catch_all_ref $caught) local.get 1 throw $event)
        unreachable)
      struct.set $root 1)
    (func (export "rethrow") (param (ref $leaf)) local.get 0 struct.get $leaf 1 throw_ref))`)
  const event = new WebAssembly.Tag({parameters: ['i32']})
  const saved = compile(recoverAll(caught))
  const handlers = [caught, saved, compile(recoverAll(saved))].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {event}}).exports)
  for (const writer of handlers) {
    for (const reader of handlers) {
      const leaf = reader.make()
      assert.throws(() => writer.rethrow(leaf), WebAssembly.RuntimeError)
      writer.save(leaf, 42)
      assert.throws(() => reader.rethrow(leaf), error => error.is(event) && error.getArg(event, 0) === 42)
    }
  }
}

function checkInheritedArrays(compile, recover, recoverAll) {
  const roots = []
  for (const element of ['(mut i32)', 'i32', '(mut i8)', 'i16', '(mut (ref null $items))']) {
    // The first field narrows to non-null and the second field stays writable for every element type.
    const raw = assemble(`(module
      (type $items (array ${element}))
      (type $root (sub (struct (field (ref null $items)) (field (mut (ref null $items))))))
      (type $leaf (sub final $root (struct (field (ref $items)) (field (mut (ref null $items))))))
      (func (export "items") (result (ref $items)) i32.const 1 array.new_default $items)
      (func (export "make") (param (ref $items)) (result (ref $leaf))
        local.get 0 ref.null $items struct.new $leaf)
      (func (export "first") (param (ref $root)) (result (ref null $items)) local.get 0 struct.get $root 0)
      (func (export "write") (param (ref $root) (ref null $items)) local.get 0 local.get 1 struct.set $root 1)
      (func (export "read") (param (ref $leaf)) (result (ref null $items)) local.get 0 struct.get $leaf 1)
      ${element === '(mut i32)' ? `
        (func (export "put") (param (ref $leaf)) local.get 0 struct.get $leaf 0
          i32.const 0 i32.const 42 array.set $items)
        (func (export "head") (param (ref $items)) (result i32) local.get 0 i32.const 0 array.get $items)` : ''})`)
    const rebuilt = compile(recoverAll(raw))
    const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
    const {read} = loadInherited(compile(recover(raw, 'read')))
    for (const writer of modules) {
      for (const reader of modules) {
        const first = writer.items()
        const next = reader.items()
        const leaf = reader.make(first)
        assert.equal(writer.first(leaf), first)
        assert.equal(read(leaf), null)
        writer.write(leaf, next)
        assert.equal(reader.read(leaf), next)
        assert.equal(read(leaf), next)
        if (element === '(mut i32)') {
          writer.put(leaf)
          assert.equal(reader.head(first), 42)
          assert.equal(reader.head(next), 0)
        }
        writer.write(leaf, null)
        assert.equal(reader.read(leaf), null)
      }
      for (const other of roots) assert.throws(() => writer.first(other), TypeError)
    }
    roots.push(modules[0].make(modules[0].items()))
  }

  const refined = assemble(`(module
    (type $items (array (mut i32)))
    (type $root (sub (struct (field anyref))))
    (type $mid (sub $root (struct (field eqref))))
    (type $view (sub $mid (struct (field arrayref))))
    (type $leaf (sub final $view (struct (field (ref $items)))))
    (func (export "make") (result (ref $leaf)) i32.const 1 array.new_default $items struct.new $leaf)
    (func (export "root") (param (ref $root)) (result anyref) local.get 0 struct.get $root 0)
    (func (export "view") (param (ref $view)) (result arrayref) local.get 0 struct.get $view 0)
    (func (export "read") (param (ref $leaf)) (result (ref $items)) local.get 0 struct.get $leaf 0))`)
  const recovered = compile(recoverAll(refined))
  const views = [refined, recovered, compile(recoverAll(recovered))].map(loadInherited)
  for (const maker of views) {
    const leaf = maker.make()
    for (const reader of views) {
      assert.equal(reader.view(leaf), maker.read(leaf))
      assert.equal(reader.root(leaf), maker.read(leaf))
    }
  }

  const invalid = assemble(`(module
    (type $items (array (mut i32)))
    (type $root (sub (struct (field (mut arrayref)))))
    (type $leaf (sub final $root (struct (field (mut (ref $items))))))
    (func (export "run") (param (ref $leaf))))`)
  assert.equal(WebAssembly.validate(invalid), false)
  assert.equal(recover(invalid, 'run'), 'signature')

  // The array itself points back to the child, so all three types must share one group.
  const graph = assemble(`(module
    (rec (type $root (sub (struct (field (mut (ref null $links))))))
         (type $child (sub final $root (struct (field (mut (ref null $links))) (field i32))))
         (type $links (array (mut (ref $child)))))
    (func (export "make") (result (ref $child)) struct.new_default $child)
    (func (export "link") (param (ref $root) (ref $child))
      local.get 0 local.get 1 i32.const 1 array.new $links struct.set $root 0)
    (func (export "head") (param (ref $child)) (result (ref $child))
      local.get 0 struct.get $child 0 i32.const 0 array.get $links))`)
  const direct = compile(`
    (struct Leaf [(mut children (Nullable (array/T Leaf))) (value i32/T)] :wasm/parent Parent)
    (struct Parent [(mut links (Nullable (array/T Leaf)))] :wasm/open)
    (fn make [] Leaf (new Leaf (ref/null (array/T Leaf)) 0))
    (fn link [(p Parent) (x Leaf)] unit/T (set p links (ref/nullable (array/repeat x 1))))
    (fn head [(x Leaf)] Leaf (array/get (ref/require-non-null (get x children)) 0))`)
  const rebuilt = compile(recoverAll(graph))
  const modules = [graph, direct, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  for (const writer of modules) {
    for (const reader of modules) {
      const leaf = reader.make()
      const child = writer.make()
      writer.link(leaf, child)
      assert.equal(reader.head(leaf), child)
    }
  }
}

export function checkGcRecovery(compile, recover, recoverAll) {
  checkOpenRecords(compile, recover, recoverAll)
  checkRecordParents(compile, recover, recoverAll)
  checkRecordAncestors(compile, recover, recoverAll)
  checkRecordGlobalAliases(compile, recover, recoverAll)
  checkRecordTransfers(compile, recover, recoverAll)
  checkInheritedReferences(compile, recover, recoverAll)
  checkInheritedCallbacks(compile, recover, recoverAll)
  checkInheritedHandles(compile, recover, recoverAll)
  checkInheritedArrays(compile, recover, recoverAll)
  checkRecursiveParents(compile, recover, recoverAll)
  checkReadOnlyRefinement(compile, recoverAll)
  checkCallbackReferences(compile, recover, recoverAll)
  checkCallbackPositions(compile, recover, recoverAll)
  checkCallbackDependencies(compile, recover, recoverAll)
  checkCallbackArity(compile, recover, recoverAll)
  for (const body of ['local.get 0 local.get 0 ref.eq', 'ref.null any ref.null any ref.eq',
    'local.get 0 i31.get_s', 'local.get 0 array.len']) {
    const invalid = assemble(`(module (func (export "bad") (param anyref) (result i32) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }
  {
    checkAggregateTables(compile, recover, recoverAll)
    checkAggregateGlobals(compile, recover, recoverAll)
  }
  checkExceptionTables(compile, recover, recoverAll)
  checkI31Tables(compile, recover, recoverAll)
  checkExternTables(compile, recover, recoverAll)
  checkExternRecovery(compile, recover, recoverAll)
  checkGlobalExports(compile, recover, recoverAll)
  checkFunctionGlobals(compile, recover, recoverAll)
  checkSegmentNames(compile, recover, recoverAll)
  const globals = compile(`(import/global seed "m" "seed" i32/T)
(global packed i31/T (i31/from-i32 (+ (global/get seed) 1)))
(global (mut current) (Nullable i31/T) (ref/nullable (global/get packed)))
(global empty (Nullable i31/T) (ref/null i31/T))
(fn load-current [] (Nullable i31/T) (global/get current))
(fn clear [] unit/T (global/set current (global/get empty)))
(fn store [(v i31/T)] unit/T (global/set current (ref/nullable v)))`)
  for (const seed of [-1, 1073741823, 2147483647]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(globals), {m: {seed}}).exports
    assert.equal(api["load-current"](), Number(BigInt.asIntN(31, BigInt(seed) + 1n)))
    api.clear()
    assert.equal(api["load-current"](), null)
    api.store(-7)
    assert.equal(api["load-current"](), -7)
  }
  const factory = assemble(`(module
    (type $s (struct)) (type $a (array i32))
    (func (export "record") (result eqref) struct.new $s)
    (func (export "array") (param i32) (result eqref) local.get 0 array.new_default $a))`)
  const make = new WebAssembly.Instance(new WebAssembly.Module(factory)).exports
  checkEqualityTables(compile, recover, recoverAll, make)
  for (const [type, value] of [['eqref', make.record()], ['i31ref', -7],
    ['structref', make.record()], ['arrayref', make.array(3)]]) {
    const original = assemble(`(module
      (func (export "choose") (param ${type} i32) (result ${type})
        (local $saved ${type})
        local.get 1 if local.get 0 local.set $saved end
        local.get $saved
        ref.null none local.set $saved)
      (func (export "pick") (param ${type} i32) (result ${type})
        local.get 0 ref.null none local.get 1 select (result ${type}))
      (func (export "tee") (param ${type}) (result ${type})
        (local $saved ${type})
        local.get 0 local.tee $saved
        local.get $saved local.get 0 ref.eq i32.eqz if unreachable end
        ref.null none local.set $saved))`)
    for (const name of ['choose', 'tee', 'pick']) {
      for (const bytes of [original, compile(recover(original, name))]) {
        const f = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
        if (name !== 'tee') {
          assert.equal(f(value, 0), null)
          assert.equal(f(value, 1), value)
        } else assert.equal(f(value), value)
      }
    }
  }
  const channels = assemble(`(module
    (import "m" "output" (global $out (ref eq)))
    (import "m" "input" (global $in (ref eq)))
    (func (export "channel") (param i32) (result (ref eq))
      global.get $out global.get $in local.get 0 select (result (ref eq))))`)
  const names = {output: make.array(4), input: make.array(3)}
  for (const bytes of [channels, compile(recover(channels, 'channel'))]) {
    const {channel} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: names}).exports
    assert.equal(channel(0), names.input)
    assert.equal(channel(-1), names.output)
  }
  const select = assemble(`(module
    (import "m" "left" (func $left (result (ref struct))))
    (import "m" "right" (func $right (result arrayref)))
    (import "m" "flag" (func $flag (result i32)))
    (func (export "choose") (result (ref eq))
      call $left call $right ref.as_non_null call $flag select (result (ref eq)))
    (func (export "maybe") (result eqref)
      call $left call $right call $flag select (result eqref)))`)
  for (const name of ['choose', 'maybe']) {
    for (const bytes of [select, compile(recover(select, name))]) {
      const left = make.record(), right = make.array(0), visits = []
      let second = right, flag = 1
      const m = {
        left() { visits.push('left'); return left },
        right() { visits.push('right'); return second },
        flag() { visits.push('flag'); return flag },
      }
      const run = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m}).exports[name]
      for (flag of [1, 0, -1]) {
        assert.equal(run(), flag ? left : right)
        assert.deepEqual(visits.splice(0), ['left', 'right', 'flag'])
      }
      second = null
      flag = 1
      if (name === 'choose') {
        assert.throws(run, WebAssembly.RuntimeError)
        assert.deepEqual(visits, ['left', 'right'])
      } else {
        flag = 0
        assert.equal(run(), null)
        assert.deepEqual(visits, ['left', 'right', 'flag'])
      }
    }
  }
  const swap = assemble(`(module
    (global $saved (mut (ref eq)) (ref.i31 (i32.const 0)))
    (func $get (result (ref eq)) global.get $saved)
    (func $set (param (ref eq)) local.get 0 global.set $saved)
    (func (export "swap") (param (ref eq)) (result (ref eq))
      call $get local.get 0 call $set))`)
  const roundTrip = recover(swap, 'swap')
  assert.match(roundTrip, /\(global \(mut saved\) eq\/T \(eq\/of-ref \(i31\/from-i32 0\)\)\)/)
  for (const bytes of [swap, compile(roundTrip)]) {
    const {swap: exchange} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const record = make.record()
    assert.equal(exchange(record), 0)
    assert.equal(exchange(-7), record)
    assert.equal(exchange(42), -7)
  }
  for (const heap of ['eq', 'i31']) {
    for (const nullable of [false, true]) {
      const type = `(ref ${nullable ? 'null ' : ''}${heap})`
      const original = assemble(`(module
        (import "m" "seed" (global $seed i32))
        (global $cell (mut ${type}) (ref.i31 (i32.add (global.get $seed) (i32.const 1))))
        (func (export "exchange") (param ${type}) (result ${type})
          global.get $cell local.get 0 global.set $cell))`)
      for (const bytes of [original, compile(recover(original, 'exchange'))]) {
        const {exchange} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {seed: 1073741823}}).exports
        assert.equal(exchange(13), -1073741824)
        if (nullable) {
          assert.equal(exchange(null), 13)
          assert.equal(exchange(-1), null)
        } else assert.equal(exchange(-1), 13)
      }
    }
  }
  const textGlobals = compile(`(global message eq/T (eq/of-ref "A🙂"))
(global optional (Nullable eq/T) (eq/of-ref (ref/nullable "β")))
(fn chars [] i32/T (array/length (ref/cast arrayref (global/get message))))
(fn message-value [] eq/T (global/get message))
(fn optional-value [] (Nullable eq/T) (global/get optional))`)
  const textApi = new WebAssembly.Instance(new WebAssembly.Module(textGlobals)).exports
  assert.equal(textApi.chars(), 3)
  const units = assemble(`(module (type $text (array (mut i16)))
    (func (export "unit") (param (ref $text) i32) (result i32)
      local.get 0 local.get 1 array.get_u $text))`)
  const {unit} = new WebAssembly.Instance(new WebAssembly.Module(units)).exports
  assert.deepEqual([0, 1, 2].map(i => unit(textApi['message-value'](), i)), [65, 0xd83d, 0xde42])
  assert.equal(unit(textApi['optional-value'](), 0), 0x3b2)
  const seeds = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
    (type $record (struct))
    (global (export "record") (ref struct) (struct.new $record))
    (global (export "empty") structref (ref.null struct))
    (global (export "live") (mut structref) (ref.null struct)))`))).exports
  for (const [field, type] of [['record', '(ref struct)'], ['empty', 'structref']]) {
    const aliases = assemble(`(module
      (import "m" "seed" (global $seed ${type}))
      (global $alias ${type} (global.get $seed))
      (global $slot (mut eqref) (global.get $alias))
      (func (export "swap") (param eqref) (result eqref)
        global.get $slot local.get 0 global.set $slot))`)
    const source = recover(aliases, 'swap')
    for (const bytes of [aliases, compile(source)]) {
      const {swap} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {seed: seeds[field]}}).exports
      assert.equal(swap(17), seeds[field].value)
      assert.equal(swap(null), 17)
      assert.equal(swap(make.array(0)), null)
    }
  }
  for (const initial of ['(ref.i31 (i32.const -5))', '(ref.null i31)']) {
    const aliases = assemble(`(module
      (global $packed i31ref ${initial})
      (global $alias eqref (global.get $packed))
      (func (export "value") (result eqref) global.get $alias))`)
    for (const bytes of [aliases, compile(recover(aliases, 'value'))]) {
      const {value} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(value(), initial.startsWith('(ref.i31') ? -5 : null)
    }
  }
  // The initializer carries a concrete heap index, while the global exposes the abstract nullable type.
  // The alias must retain that declared type.
  for (const [shape, heap] of [['(struct)', 'struct'], ['(array i32)', 'array']]) {
    const indexedNull = assemble(`(module (type $concrete ${shape})
      (global $seed (ref null ${heap}) (ref.null $concrete))
      (global $alias eqref (global.get $seed))
      (func (export "value") (result eqref) global.get $alias))`)
    for (const bytes of [indexedNull, compile(recover(indexedNull, 'value'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.value(), null)
    }
  }
  const live = assemble(`(module
    (import "m" "slot" (global $slot (mut structref)))
    (func (export "swap") (param structref) (result structref)
      global.get $slot local.get 0 global.set $slot))`)
  for (const bytes of [live, compile(recover(live, 'swap'))]) {
    seeds.live.value = null
    const {swap} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {slot: seeds.live}}).exports
    const record = make.record()
    assert.equal(swap(record), null)
    assert.equal(seeds.live.value, record)
    assert.equal(swap(null), record)
  }
  for (const [declaration, message] of [
    ['(global $src (mut eqref) (ref.null eq))', 'mutable global'],
    ['(import "m" "seed" (global $src (mut eqref)))', 'mutable global'],
    ['(global $src eqref (ref.null eq))', 'unsupported global type'],
  ]) {
    const malformed = assemble(`(module ${declaration}
      (global $alias (export "alias") (ref eq) (global.get $src))
      (func (export "value") (result (ref eq)) global.get $alias))`)
    assert.equal(WebAssembly.validate(malformed), false)
    assert.equal(recover(malformed, 'value'), message)
    assert.equal(recover(malformed, 'alias'), message)
  }
  const values = [[null, 'null'], [0, 'i31'], [-1073741824, 'i31'],
    [make.record(), 'struct'], [make.array(3), 'array']]

  for (const heap of ['eq', 'i31', 'struct', 'array']) {
    for (const nullable of [false, true]) {
      const target = `(ref ${nullable ? 'null ' : ''}${heap})`
      const original = assemble(`(module
        (import "m" "read" (func $read (param eqref) (result eqref)))
        (import "m" "done" (func $done (result i32)))
        (func (export "test") (param eqref) (result i32)
          local.get 0 call $read ref.test ${target})
        (func (export "cast") (param eqref) (result eqref)
          local.get 0 call $read ref.cast ${target})
        (func (export "discard") (param eqref) (result i32)
          local.get 0 call $read ref.cast ${target} drop call $done)
        (func (export "branch") (param eqref) (result i32)
          (block (result ${target})
            local.get 0 call $read br_on_cast 0 (ref null eq) ${target}
            drop i32.const 0 return)
          drop i32.const 1))`)
      for (const name of ['test', 'cast', 'discard', 'branch']) {
        const rebuilt = compile(recover(original, name))
        for (const bytes of [original, rebuilt]) {
          const calls = []
          const fn = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {
            read(value) { calls.push(value); return value },
            done() { calls.push('done'); return 42 },
          }}).exports[name]
          for (const [value, kind] of values) {
            const hit = kind === 'null' ? nullable : heap === 'eq' || heap === kind
            if (name === 'test' || name === 'branch') assert.equal(fn(value), Number(hit))
            else if (!hit) assert.throws(() => fn(value), WebAssembly.RuntimeError)
            else assert.equal(fn(value), name === 'discard' ? 42 : value)
            assert.equal(calls.length, name === 'discard' && hit ? 2 : 1)
            assert.equal(calls[0], value)
            if (calls.length === 2) assert.equal(calls[1], 'done')
            calls.length = 0
          }
        }
      }
    }
  }

  const lengths = assemble(`(module
    (func (export "length") (param eqref) (result i32)
      local.get 0 ref.cast (ref null array) array.len)
    (func (export "dropLength") (param arrayref) (result i32)
      local.get 0 array.len drop i32.const 42))`)
  for (const name of ['length', 'dropLength']) {
    for (const bytes of [lengths, compile(recover(lengths, name))]) {
      const fn = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
      for (const n of [0, 3, 257]) assert.equal(fn(make.array(n)), name === 'length' ? n : 42)
      assert.throws(() => fn(null), WebAssembly.RuntimeError)
      if (name === 'length') assert.throws(() => fn(make.record()), WebAssembly.RuntimeError)
    }
  }

  const comparison = assemble(`(module
    (import "m" "left" (func $left (result structref)))
    (import "m" "right" (func $right (result eqref)))
    (func (export "same") (result i32) call $left call $right ref.eq))`)
  for (const bytes of [comparison, compile(recover(comparison, 'same'))]) {
    const calls = []
    const record = make.record()
    let a, b
    const {same} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {
      left() { calls.push('left'); return a },
      right() { calls.push('right'); return b },
    }}).exports
    for ([a, b] of [[record, record], [record, make.record()], [null, null], [null, 0]]) {
      assert.equal(same(), Number(a === b))
      assert.deepEqual(calls.splice(0), ['left', 'right'])
    }
  }
}

function checkArrayNames(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $Values (array (mut i32)))
    (type $Alias (array (mut i32)))
    (type $Rows (array (ref null $Values)))
    (type $Other (@name "Values") (array (mut i8)))
    (type $Nullable (array (mut i16)))
    (type $Taken (array i64))
    (func $Taken (export "make") (result (ref $Values)) i32.const 42 array.new_fixed $Values 1)
    (func (export "empty") (result (ref null $Values)) ref.null $Alias)
    (func (export "wrap") (param (ref null $Values)) (result (ref $Rows))
      local.get 0 array.new_fixed $Rows 1)
    (func (export "head") (param (ref $Rows)) (result (ref null $Values))
      local.get 0 i32.const 0 array.get $Rows)
    (func (export "matches") (param anyref) (result i32) local.get 0 ref.test (ref $Alias))
    (func (export "cast") (param anyref) (result (ref null $Values)) local.get 0 ref.cast (ref null $Alias))
    (func (export "read") (param (ref $Values)) (result i32)
      local.get 0 i32.const 0 array.get $Alias)
    (func (export "bytes") (result (ref $Other)) i32.const 1 array.new_default $Other)
    (func (export "units") (result (ref $Nullable)) i32.const 1 array.new_default $Nullable)
    (func (export "more") (result (ref $Taken)) i32.const 1 array.new_default $Taken))`)
  const source = recoverAll(raw)
  assert.equal(source.match(/\(type\/alias Values /g)?.length, 1, source)
  assert.match(source, /\(type\/alias Rows \(immutable-array\/T \(Nullable Values\)\)\)/)
  assert.match(source, /\(ref\/null Values\)/)
  assert.match(source, /\(ref\/test Values /)
  assert.match(source, /\(ref\/cast \(Nullable Values\) /)
  assert.doesNotMatch(source, /\bAlias\b/)
  for (const index of [3, 4, 5]) assert.ok(source.includes('(type/alias R000000000' + index + ' '), source)
  const selected = recover(raw, 'matches')
  assert.match(selected, /\(type\/alias\/private Alias /)
  assert.match(selected, /\(ref\/test Alias /)
  const fallback = recoverAll(Buffer.concat([raw,
    Buffer.from([0, 12, 4, 110, 97, 109, 101, 4, 5, 2, 0, 1, 65, 1])]))
  assert.match(fallback, /\(ref\/test R0000000000 /)
  const matches = loadInherited(compile(selected)).matches
  const rebuilt = compile(source)
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt)), compile(fallback)].map(loadInherited)
  for (const maker of modules) {
    const values = maker.make()
    assert.equal(matches(values), 1)
    assert.equal(matches(maker.bytes()), 0)
    for (const reader of modules) {
      assert.equal(reader.cast(values), values)
      assert.equal(reader.read(reader.head(maker.wrap(values))), 42)
      assert.equal(reader.cast(maker.empty()), null)
      assert.throws(() => reader.cast(maker.bytes()), WebAssembly.RuntimeError)
    }
  }
}

function checkRecordNames(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $Node (struct (field $next (ref null $Node))))
    (type $Other (@name "Node") (struct (field $value i32)))
    (type $Alias (struct (field $different (ref null $Alias))))
    (type $Nullable (struct (field i64)))
    (func (export "make") (result (ref $Node)) ref.null $Node struct.new $Node)
    (func (export "empty") (param (ref $Alias)) (result i32)
      local.get 0 struct.get $Node 0 ref.is_null)
    (func (export "read") (result i32)
      i32.const 42 struct.new $Other struct.get $Other 0)
    (func (export "cast") (result structref)
      struct.new_default $Nullable ref.cast (ref struct)))`)
  const source = recoverAll(raw)
  assert.equal((source.match(/\(struct(?:\/private)? Node /g) ?? []).length, 1, source)
  assert.match(source, /\(next \(Nullable Node\)\)/)
  assert.match(source, /\(new Node \(ref\/null Node\)\)/)
  assert.match(source, /\(struct\/private R0000000001 /)
  assert.match(source, /\(struct\/private R0000000003 /)
  assert.doesNotMatch(source, /\bAlias\b/)
  const selected = recover(raw, 'make')
  assert.match(selected, /\(struct Node /)
  const bad = recoverAll(Buffer.concat([raw,
    Buffer.from([0, 12, 4, 110, 97, 109, 101, 4, 5, 2, 0, 1, 65, 1])]))
  assert.match(bad, /\(next \(Nullable R0000000000\)\)/)
  const instances = [raw, compile(source), compile(bad)].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  const make = new WebAssembly.Instance(new WebAssembly.Module(compile(selected))).exports.make
  for (const api of instances) {
    assert.equal(api.read(), 42)
    assert.ok(api.cast())
    assert.equal(api.empty(make()), 1)
    for (const other of instances) assert.equal(api.empty(other.make()), 1)
  }
}

function checkFieldNames(compile, recover, recoverAll) {
  const raw = assemble(`(module
    (type $point (struct (field $x (mut i32)) (field $y i32)))
    (type $alias (struct (field $left (mut i32)) (field $right i32)))
    (type $other (struct (field $x (mut i8)) (field $dup (@name "x") i32)
      (field $field1 i32) (field $bad (@name "bad name") i32) (field $"λ" i32)
      (field $true i32) (field $false i32) (field $null i32)))
    (func (export "cross") (param $amount i32) (result i32) (local (ref $point))
      i32.const 0 i32.const 2 struct.new $point local.tee 1
      local.get 0 struct.set $alias 0
      local.get 1 struct.get $point 0 local.get 1 struct.get $alias 1 i32.add)
    (func (export "packed") (result i32) (local (ref $other))
      struct.new_default $other local.tee 0 i32.const 255 struct.set $other 0
      local.get 0 struct.get_s $other 0))`)
  const source = recoverAll(raw)
  assert.equal((source.match(/\(struct\/private /g) ?? []).length, 2, source)
  assert.match(source, /\(mut x i32\/T\) \(y i32\/T\)/)
  assert.match(source, /\(mut x i32\/T :packed 8\) \(field1 i32\/T\) \(field2 i32\/T\) \(field3 i32\/T\) \(λ i32\/T\)/)
  assert.match(source, /\(field5 i32\/T\) \(field6 i32\/T\) \(field7 i32\/T\)/)
  assert.doesNotMatch(source, /\b(left|right)\b/)
  const selected = recover(raw, 'cross')
  assert.match(selected, /\(mut x i32\/T\)/)
  // A truncated second field entry must discard the complete map without losing local names.
  const bad = recoverAll(Buffer.concat([raw,
    Buffer.from([0, 14, 4, 110, 97, 109, 101, 10, 7, 1, 0, 2, 0, 1, 65, 1])]))
  assert.match(bad, /\(mut field0 i32\/T\)/)
  assert.match(bad, /\(amount i32\/T\)/)
  for (const bytes of [raw, compile(source), compile(selected), compile(bad)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.cross(40), 42)
    if (api.packed) assert.equal(api.packed(), -1)
  }
}

export function checkNumericRecords(compile, {recover, recoverAll}) {
  checkRecordNames(compile, recover, recoverAll)
  checkFieldNames(compile, recover, recoverAll)
  const module = assemble(`(module
    (type $s (struct (field i32) (field i64) (field f32) (field f64) (field v128)))
    (type $empty (struct))
    (import "env" "tick" (func $tick (param i32) (result i32)))
    (func (export "order") (result i32)
      i32.const 1 call $tick i32.const 2 call $tick i64.extend_i32_s
      i32.const 3 call $tick f32.convert_i32_s i32.const 4 call $tick f64.convert_i32_s
      i32.const 5 call $tick i32x4.splat struct.new $s struct.get $s 0)
    (func (export "bits") (result i64)
      i32.const 42 i64.const -3 f32.const -0 f64.const -nan:0x8123456789abc
      v128.const i32x4 1 2 3 4 struct.new $s struct.get $s 3 i64.reinterpret_f64)
    (func (export "default") (result i32)
      struct.new_default $s struct.get $s 4 v128.any_true)
    (func (export "saved") (result i64) (local (ref null $s))
      i32.const 1 i64.const -11 f32.const 2 f64.const 3 v128.const i32x4 0 1 2 3
      struct.new $s local.set 0 local.get 0 struct.get $s 1)
    (func (export "same") (result i32) (local (ref $s))
      struct.new_default $s local.tee 0 local.get 0 ref.eq)
    (func (export "distinct") (result i32)
      struct.new $empty struct.new $empty ref.eq)
    (func (export "erase") (result structref) struct.new_default $s)
    (func (export "null") (result f32) ref.null $s struct.get $s 2)
    (func (export "trap") (result i32)
      i32.const 1 call $tick i64.const 0 f32.const 1 f64.const 2
      i32.const 1 i32.const 0 i32.div_s i32x4.splat struct.new $s struct.get $s 0))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.equal((source.match(/\(struct\/private /g) ?? []).length, 2)
  const selected = recover(module, 'order')
  assert.equal((selected.match(/\(struct\/private /g) ?? []).length, 1)
  assert.match(selected, /\(field1 i64\/T\)/)
  assert.match(selected, /\(field4 v128\/T\)/)
  const subset = compile(selected)
  for (const binary of [module, compile(source), subset]) {
    const trace = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      env: {tick(x) { trace.push(x); return x + 40 }},
    }).exports
    assert.equal(api.order(), 41)
    assert.deepEqual(trace.splice(0), [1, 2, 3, 4, 5])
    if (binary === subset) continue
    assert.equal(api.bits(), BigInt.asIntN(64, 0xfff8123456789abcn))
    assert.equal(api.default(), 0)
    assert.equal(api.saved(), -11n)
    assert.equal(api.same(), 1)
    assert.equal(api.distinct(), 0)
    assert.notEqual(api.erase(), null)
    assert.throws(api.null, WebAssembly.RuntimeError)
    assert.throws(api.trap, WebAssembly.RuntimeError)
    assert.deepEqual(trace, [1])
  }
  const cells = assemble(`(module
    (type $a (struct (field (mut i32)) (field i64)))
    (type $b (struct (field (mut i32)) (field i64)))
    (type $c (struct (field i32) (field i64)))
    (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
      i32.const 7 i64.const 99 struct.new $a local.tee 1 local.set 2
      local.get 2 struct.get $b 0
      local.get 1 local.get 0 struct.set $a 0
      local.get 2 struct.get $a 0 i32.sub)
    (func (export "immutable") (result i64) struct.new_default $c struct.get $c 1)
    (func (export "missing") ref.null $b i32.const 1 struct.set $b 0))`)
  assert.ok(WebAssembly.validate(cells))
  const edits = recoverAll(cells)
  assert.equal((edits.match(/\(struct\/private /g) ?? []).length, 2)
  assert.match(edits, /\(mut field0 i32\/T\)/)
  for (const binary of [cells, compile(edits)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(api.edit(20), -13)
    assert.equal(api.edit(-11), 18)
    assert.equal(api.immutable(), 0n)
    assert.throws(api.missing, WebAssembly.RuntimeError)
  }
  for (const body of [
    'struct.new_default 0 i32.const 1 struct.set 0 0 i32.const 42',
    'struct.new_default 2 i64.const 1 struct.set 2 0 i32.const 42',
    'struct.new_default 2 struct.set 2 0 i32.const 42',
    'struct.new_default 0 i32.const 1 struct.set 2 0 i32.const 42',
    'struct.new 128 struct.get 0 0',
    'struct.new 0 struct.get 0 0',
    'i64.const 1 struct.new 0 struct.get 0 0',
    'i32.const 1 struct.new 0 struct.get 0 1',
    'i32.const 1 struct.new 0 struct.get 0 4294967295',
    'i32.const 1 struct.get 0 0',
    'i32.const 1 struct.new 0 struct.get 1 0',
  ]) {
    const invalid = assemble(`(module (type (struct (field i32))) (type (struct (field f32))) (type (struct (field (mut i32))))
      (func (export "bad") (result i32) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.match(recover(invalid, 'bad'), /^(invalid|missing operand)$/, body)
  }
  // Recover the parent before any child instruction has populated the layout cache.
  const graph = assemble(`(module
    (type $left (struct (field i32)))
    (type $right (struct (field i32)))
    (type $row (array (mut (ref null $left))))
    (type $node (struct (field (ref null $right)) (field (mut (ref null $row)))))
    (type $pair (struct (field (ref $left)) (field (ref $right))))
    (func (export "empty") (result i32)
      struct.new_default $node struct.get $node 1 ref.is_null)
    (func (export "same") (result i32) (local (ref $left)) (local (ref $pair))
      i32.const 42 struct.new $left local.tee 0 local.get 0 struct.new $pair local.set 1
      local.get 1 struct.get $pair 0 local.get 1 struct.get $pair 1 ref.eq)
    (func (export "distinct") (result i32)
      i32.const 42 struct.new $left i32.const 42 struct.new $right ref.eq)
    (func (export "read") (param i32) (result i32) (local (ref $node))
      struct.new_default $node local.tee 1
      local.get 0 struct.new $right i32.const 2 array.new $row struct.set $node 1
      local.get 1 struct.get $node 1 i32.const 1 array.get $row struct.get $left 0)
    (func (export "missing") (result i32)
      struct.new_default $node struct.get $node 0 struct.get $right 0))`)
  assert.ok(WebAssembly.validate(graph))
  const empty = recover(graph, 'empty')
  assert.equal((empty.match(/\(struct\/private /g) ?? []).length, 2, empty)
  assert.equal((empty.match(/\(type\/alias\/private /g) ?? []).length, 1, empty)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(empty))).exports.empty(), 1)
  const recoveredGraph = recoverAll(graph)
  assert.equal((recoveredGraph.match(/\(struct\/private /g) ?? []).length, 3, recoveredGraph)
  for (const binary of [graph, compile(recoveredGraph)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(api.empty(), 1)
    assert.equal(api.same(), 1)
    assert.equal(api.distinct(), 0)
    assert.equal(api.read(-42), -42)
    assert.throws(() => api.missing(), WebAssembly.RuntimeError)
  }
  const recordApi = assemble(`(module
    (type $leaf (struct (field i32)))
    (type $items (array (mut (ref $leaf))))
    (type $rows (array (mut (ref null $items))))
    (func $first (param (ref $rows)) (result (ref $leaf))
      local.get 0 i32.const 0 array.get $rows i32.const 0 array.get $items)
    (func (export "new") (param i32) (result (ref $leaf))
      local.get 0 struct.new $leaf array.new_fixed $items 1 array.new_fixed $rows 1 call $first)
    (func (export "id") (param (ref null $leaf)) (result (ref null $leaf)) local.get 0)
    (func (export "value") (param (ref $leaf)) (result i32) local.get 0 struct.get $leaf 0))`)
  assert.ok(WebAssembly.validate(recordApi))
  const apiSource = recoverAll(recordApi)
  assert.equal((apiSource.match(/\(type\/alias /g) ?? []).length, 2, apiSource)
  const rebuilt = compile(apiSource)
  const original = new WebAssembly.Instance(new WebAssembly.Module(recordApi)).exports
  const restored = new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports
  for (const api of [original, restored]) {
    assert.equal(api.id(null), null)
    for (const other of [original, restored]) {
      const item = other.new(42)
      assert.equal(api.id(item), item)
      assert.equal(api.value(item), 42)
    }
  }
  const client = assemble(`(module
    (type $leaf (struct (field i32)))
    (type $wrapper (struct (field (ref $leaf))))
    (import "lib" "new" (func $make (param i32) (result (ref $leaf))))
    (import "lib" "value" (func $value (param (ref $leaf)) (result i32)))
    (func (export "run") (param i32) (result i32)
      local.get 0 call $make struct.new $wrapper struct.get $wrapper 0 call $value))`)
  assert.ok(WebAssembly.validate(client))
  const selectedClient = recover(client, 'run')
  assert.match(selectedClient, /\(struct leaf .* :wasm\/structural\)/)
  assert.match(selectedClient, /\(struct\/private wrapper \[\(field0 leaf\)\]\)/)
  const linked = compile(recoverAll(client))
  const wrong = assemble(`(module (type $leaf (struct (field (mut i32))))
    (func (export "new") (param i32) (result (ref $leaf)) local.get 0 struct.new $leaf))`)
  const other = new WebAssembly.Instance(new WebAssembly.Module(wrong)).exports
  for (const bytes of [client, compile(selectedClient), linked, compile(recoverAll(linked))]) {
    const module = new WebAssembly.Module(bytes)
    for (const lib of [original, restored]) {
      const {run} = new WebAssembly.Instance(module, {lib}).exports
      assert.equal(run(-123), -123)
    }
    assert.throws(() => new WebAssembly.Instance(module, {lib: {...original, new: other.new}}), WebAssembly.LinkError)
  }
  // A direct use must not make the same record eligible in a nested callback.
  const nested = assemble(`(module
    (type $leaf (struct (field i32)))
    (type $read (func (result (ref $leaf))))
    (import "lib" "read" (func $read (type $read)))
    (import "lib" "use" (func $use (param (ref null $read))))
    (func (export "first") (result i32) call $read struct.get $leaf 0)
    (func (export "both") call $read drop ref.null $read call $use))`)
  assert.ok(WebAssembly.validate(nested))
  assert.match(recover(nested, 'first'), /:wasm\/structural/)
  assert.equal(recover(nested, 'both'), 'signature')
  assert.equal(recoverAll(nested), 'signature')
  const arrayClient = assemble(`(module
    (type $leaf (struct (field i32)))
    (type $items (array (mut (ref $leaf))))
    (import "lib" "items" (func $items (result (ref $items))))
    (func (export "run") (result i32) call $items array.len))`)
  assert.ok(WebAssembly.validate(arrayClient))
  assert.equal(recover(arrayClient, 'run'), 'signature')
  const multi = assemble(`(module (type $leaf (struct (field i32)))
    (func (export "run") (result (ref $leaf) i32) i32.const 42 struct.new $leaf i32.const -1))`)
  for (const bytes of [multi, compile(recover(multi, 'run')), compile(recoverAll(multi))]) {
    const [leaf, tag] = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run()
    assert.equal(original.value(leaf), 42)
    assert.equal(tag, -1)
  }
  for (const results of ['(ref $cell) i32', 'i32 (ref null $items)']) {
    const pair = assemble(`(module
      (type $leaf (struct (field i32)))
      (type $cell (struct (field (mut i32))))
      (type $items (array (mut (ref $leaf))))
      (func (export "run") (result ${results}) unreachable))`)
    assert.ok(WebAssembly.validate(pair))
    assert.equal(recover(pair, 'run'), 'signature')
  }
  const chain = Array.from({length: 132}, (_, i) =>
    `(type (struct (field (ref null ${i}))))`).join(' ')
  const deep = assemble(`(module (type (struct)) ${chain}
    (func (export "depth") (result i32) struct.new_default 132 struct.get 132 0 ref.is_null))`)
  assert.ok(WebAssembly.validate(deep))
  const depth = recover(deep, 'depth')
  assert.equal((depth.match(/\(struct\/private /g) ?? []).length, 133)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(depth))).exports.depth(), 1)
  checkConcreteCallbacks(compile, recover, recoverAll)
  checkRecursiveCallbacks(compile, recover, recoverAll)
  checkCallbackResults(compile, recover, recoverAll)
  checkCallbackInputs(compile, recover, recoverAll)
  checkCallbackNullability(compile, recover, recoverAll)
  checkRecursiveRecords(compile, recover, recoverAll)
  checkRecordGroups(compile, recover, recoverAll)
  checkMixedGroups(compile, recover, recoverAll)
  checkArrayGroups(compile, recover, recoverAll)
  checkPackedRecords(compile, recover, recoverAll)
  checkPackedFields(compile, recover, recoverAll)
  checkNumericArrayFields(compile, recover, recoverAll)
  checkOperationTables(compile, recover, recoverAll)
  checkAbstractFields(compile, recover, recoverAll)
  checkCompactMarkers(compile, recover, recoverAll)
  checkPrivateCasts(compile, recover, recoverAll)
  checkPrivateChunks(compile, recover, recoverAll)
  checkPrivateTags(compile, recover, recoverAll)
  checkPrivateStores(compile, recover, recoverAll)
  checkPrivateReferences(compile, recover, recoverAll)
  checkPrivateBytes(compile, recover, recoverAll)
  checkListCasts(compile, recover, recoverAll)
  checkPrivateNumericArrays(compile, recover, recoverAll)
  checkCastParents(compile, recover, recoverAll)
  checkStructuralGroups(compile, recover, recoverAll)
  checkStructuralCycles(compile, recover, recoverAll)
  checkStructuralArrays(compile, recover, recoverAll)
  checkAbstractArrays(compile, recover, recoverAll)
  for (const type of [
    '(rec (type (struct (field (ref null 1)))) (type (struct)))',
    '(rec (type (struct)) (type (struct (field (ref null 0)))))',
    '(rec (type (struct (field (ref null 1)))) (type (struct (field (ref null 0)))) (type (struct)))',
    '(rec (type (struct (field (ref null 0)))) (type (struct (field (ref null 1)))))',
    '(rec (type (struct (field (ref null 1)))) (type (sub (struct))))',
    '(rec (type $a (sub (struct (field (ref null $b))))) (type $b (sub final $a (struct (field (ref null $b)) (field (ref null $open))))) (type $open (sub (func))))',
    '(rec (type (struct (field i32))) (type (array i32)))']) {
    const input = assemble(`(module ${type}
      (func (export "run") (result (ref 0)) struct.new_default 0))`)
    assert.ok(WebAssembly.validate(input), type)
    const source = recover(input, 'run')
    assert.match(source, /\(wasm\/rec /)
    const client = new WebAssembly.Module(assemble(`(module ${type}
      (import "api" "run" (func $run (result (ref 0))))
      (func (export "test") (result i32) call $run ref.is_null))`))
    for (const bytes of [input, compile(source)]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(client, {api}).exports.test(), 0)
    }
  }
}

function checkConcreteCallbacks(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const [layout, make, read] of [
    ['(struct (field i32))', 'struct.new $t', 'struct.get $t 0'],
    ['(array (mut i32))', 'array.new_fixed $t 1', 'i32.const 0 array.get $t'],
  ]) {
    const types = `(type $t ${layout})
      (type $read (func (param (ref $t)) (result i32)))
      (type $maybe (func (param (ref null $t)) (result (ref null $t))))`
    // Equivalent signatures may use distinct type indices for both the callback and its argument.
    const original = assemble(`(module ${types}
      (type $copy ${layout})
      (type $alias (func (param (ref $copy)) (result i32)))
      (func (export "produce") (param (ref $read)) (result i32)
        i32.const 42 ${make} local.get 0 call_ref $read)
      (func (export "invoke") (param (ref $read) (ref $t)) (result i32)
        local.get 1 local.get 0 call_ref $alias)
      (func (export "pass") (param (ref null $maybe) (ref null $t)) (result (ref null $t))
        local.get 1 local.get 0 return_call_ref $maybe))`)
    // An independent consumer catches changes to the callback's heap type or nullability.
    const client = new WebAssembly.Module(assemble(`(module (type (func)) ${types}
      (import "lib" "invoke" (func $invoke (param (ref $read) (ref $t)) (result i32)))
      (import "lib" "pass" (func $pass (param (ref null $maybe) (ref null $t)) (result (ref null $t))))
      (func $get (type $read) local.get 0 ${read})
      (func $id (type $maybe) local.get 0)
      (elem declare func $get $id)
      (func (export "run") (result i32)
        ref.func $get i32.const 42 ${make} call $invoke)
      (func (export "same") (result i32) (local $x (ref $t))
        ref.func $id i32.const 17 ${make} local.tee $x call $pass local.get $x ref.eq)
      (func (export "none") (result i32)
        ref.func $id ref.null $t call $pass ref.is_null)
      (func (export "trap") ref.null $maybe ref.null $t call $pass drop))`))
    const rebuilt = compile(recoverAll(original))
    const single = compile(recover(original, 'invoke'))
    for (const lib of [load(original), load(rebuilt), load(compile(recoverAll(rebuilt))),
      {...load(original), ...load(single)}]) {
      const api = new WebAssembly.Instance(client, {lib}).exports
      assert.equal(api.run(), 42)
      assert.equal(api.same(), 1)
      assert.equal(api.none(), 1)
      assert.throws(() => api.trap(), WebAssembly.RuntimeError)
    }
    const local = assemble(`(module ${types}
      (func (export "empty") (result i32) (local (ref null $read))
        local.get 0 ref.is_null))`)
    const hidden = recover(local, 'empty')
    assert.match(hidden, /\((struct|type\/alias)\/private /)
    assert.equal(load(compile(hidden)).empty(), 1)

    const nested = assemble(`(module ${types}
      (type $factory (func (result (ref $read))))
      (func (export "run") (param (ref $factory) (ref $t)) (result i32)
        local.get 1 local.get 0 call_ref $factory call_ref $read))`)
    const caller = new WebAssembly.Module(assemble(`(module ${types}
      (type $factory (func (result (ref $read))))
      (import "lib" "run" (func $run (param (ref $factory) (ref $t)) (result i32)))
      (func $get (type $read) local.get 0 ${read})
      (func $create (type $factory) ref.func $get)
      (elem declare func $get $create)
      (func (export "check") (result i32) ref.func $create i32.const 53 ${make} call $run))`))
    for (const lib of [load(nested), load(compile(recover(nested, 'run')))]) {
      assert.equal(new WebAssembly.Instance(caller, {lib}).exports.check(), 53)
    }

    // A native callback can return a concrete reference in either result position.
    for (const first of [false, true]) {
      const results = first ? '(ref $t) i32' : 'i32 (ref $t)'
      const pair = `(type $pair (func (result ${results})))`
      const consume = assemble(`(module ${types} ${pair}
        (func (export "sum") (param (ref $pair)) (result i32) (local i32)
          local.get 0 call_ref $pair
          ${first ? 'local.set 1 ' + read + ' local.get 1' : read} i32.add))`)
      const producer = new WebAssembly.Module(assemble(`(module ${types} ${pair}
        (import "lib" "sum" (func $sum (param (ref $pair)) (result i32)))
        (func $values (type $pair)
          ${first ? 'i32.const 37 ' + make + ' i32.const 5' : 'i32.const 5 i32.const 37 ' + make})
        (elem declare func $values)
        (func (export "run") (result i32) ref.func $values call $sum))`))
      for (const lib of [load(consume), load(compile(recover(consume, 'sum')))]) {
        assert.equal(new WebAssembly.Instance(producer, {lib}).exports.run(), 42)
      }
    }

    // Only the nested callback mentions the concrete type at this import boundary.
    const imported = assemble(`(module ${types}
      (import "lib" "produce" (func $produce (param (ref $read)) (result i32)))
      (func $get (type $read) local.get 0 ${read})
      (elem declare func $get)
      (func (export "run") (result i32) ref.func $get call $produce))`)
    const source = recover(imported, 'run')
    if (layout.startsWith('(struct')) {
      assert.equal(source, 'signature')
    } else {
      const bridge = new WebAssembly.Module(compile(source))
      for (const lib of [load(original), load(rebuilt)]) {
        const forwarded = new WebAssembly.Instance(bridge, {lib}).exports
        assert.equal(forwarded.run(), 42)
      }
    }
  }
  // A mixed group's array element still cannot name a callback from an earlier group.
  const bad = assemble(`(module (type $prior (func))
    (rec (type (array (ref null $prior))) (type $open (sub (func)))) (type $root (sub (struct)))
    (type $t (sub final $root (struct (field (ref null $open)))))
    (type $f (func (param (ref $t))))
    (func (export "run") (param (ref $f))))`)
  assert.ok(WebAssembly.validate(bad))
  assert.equal(recover(bad, 'run'), 'signature')

  const types = '(type $t (sub (array exnref))) (type $f (func (param (ref $t))))'
  const receiver = assemble(`(module ${types} (func (export "run") (param (ref $f))))`)
  const caller = new WebAssembly.Module(assemble(`(module ${types}
    (import "lib" "run" (func (param (ref $f)))))`))
  for (const lib of [load(receiver), load(compile(recover(receiver, 'run')))]) {
    new WebAssembly.Instance(caller, {lib})
  }
}

function checkRecursiveCallbacks(compile, recover, recoverAll) {
  const record = '(type $node (struct (field $visit (ref $callback))))'
  const callback = '(type $callback (func (param (ref $node)) (result (ref $node))))'
  const group = `(rec ${record} ${callback})`
  const identity = '(func (export "identity") (type $callback) local.get 0)'
  const consumerFor = types => new WebAssembly.Module(assemble(`(module ${types}
    (import "lib" "identity" (func $identity (type $callback)))
    (elem declare func $identity)
    (func (export "run") (result i32) (local $item (ref $node))
      ref.func $identity struct.new $node local.tee $item
      local.get $item struct.get $node $visit call_ref $callback
      local.get $item ref.eq))`))
  const consumer = consumerFor(group)
  const link = (bytes, client = consumer) => {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    return new WebAssembly.Instance(client, {lib}).exports
  }
  // Indirect calls check the record and member order even when the callback has the same signature.
  const detached = assemble(`(module
    (rec (type $a (func (result i32))) (type (struct)))
    (rec (type $b (func (result i32))) (type (struct)))
    (rec (type (struct)) (type $swapped (func (result i32))))
    (rec (type $changed (func (result i32))) (type (struct (field i32))))
    (type $plain (func (result i32)))
    (func $answer (type $a) i32.const 42)
    (global $alias (ref $b) (ref.func $answer))
    (table funcref (elem $answer))
    (func (export "direct") (result i32) global.get $alias call_ref $b)
    (func (export "equal") (result i32) i32.const 0 call_indirect (type $b))
    (func (export "swapped") (result i32) i32.const 0 call_indirect (type $swapped))
    (func (export "changed") (result i32) i32.const 0 call_indirect (type $changed))
    (func (export "plain") (result i32) i32.const 0 call_indirect (type $plain)))`)
  const rebuilt = compile(recoverAll(detached))
  for (const bytes of [detached, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.direct(), 42)
    assert.equal(api.equal(), 42)
    assert.throws(api.swapped, WebAssembly.RuntimeError)
    assert.throws(api.changed, WebAssembly.RuntimeError)
    assert.throws(api.plain, WebAssembly.RuntimeError)
  }
  // An exposed record can refer to a callback whose own record has no such field.
  const nested = assemble(`(module
    (rec (type $f (func (result i32))) (type (struct)))
    (rec (type $job (func (result i32))) (type (struct (field (ref $f)) (field (ref $job)))))
    (func $answer (type $job) i32.const 42)
    (global (export "slot") (ref $job) (ref.func $answer)))`)
  const saved = compile(recover(nested, 'slot'))
  for (const bytes of [nested, saved, compile(recoverAll(saved))]) {
    const {slot} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(slot.value(), 42)
  }
  // Offset both indices and repeat the group with different debug names.
  const duplicate = group.replaceAll('$node', '$other').replaceAll('$callback', '$second')
  const prefix = '(type (func)) '.repeat(9)
  const raw = assemble(`(module ${prefix} ${group} ${duplicate} ${identity}
    (func (export "other") (type $second) local.get 0))`)
  for (const source of [recover(raw, 'identity'), recoverAll(raw)]) {
    assert.match(source, /\(visit \(FnRef (R\d+) \1\)\)/)
    assert.equal(source.match(/\(struct /g).length, 1)
    const rebuilt = compile(source)
    for (const bytes of [raw, rebuilt, compile(recoverAll(rebuilt))]) {
      assert.equal(link(bytes).run(), 1)
    }
  }
  const openGroup = `(rec (type $node (sub (struct (field (ref $callback))))) ${callback})`
  const openProvider = assemble(`(module ${openGroup} ${identity})`)
  const openConsumer = new WebAssembly.Module(assemble(`(module ${openGroup}
    (import "lib" "identity" (func $identity (type $callback)))
    (elem declare func $identity)
    (func (export "run") (result i32) (local $item (ref $node))
      ref.func $identity struct.new $node local.tee $item
      local.get $item call $identity ref.eq))`))
  for (const bytes of [openProvider, compile(recoverAll(openProvider))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(openConsumer, {lib}).exports.run(), 1)
    assert.throws(() => link(bytes), WebAssembly.LinkError)
  }
  // Field mutability, nullability and position all contribute to the type.
  const rich = `(rec (type $node (struct (field i32)
    (field $visit (mut (ref null $callback))) (field (ref $callback)))) ${callback})`
  const module = assemble(`(module ${rich} ${identity}
    (func (export "read") (param (ref $node)) (result i32)
      local.get 0 struct.get $node 0))`)
  const caller = new WebAssembly.Module(assemble(`(module ${rich}
    (import "lib" "identity" (func $id (type $callback)))
    (import "lib" "read" (func $read (param (ref $node)) (result i32)))
    (elem declare func $id)
    (func (export "run") (result i32) (local $item (ref $node))
      i32.const 42 ref.null $callback ref.func $id struct.new $node local.tee $item
      ref.func $id struct.set $node $visit
      local.get $item local.get $item struct.get $node $visit call_ref $callback call $read))`))
  for (const bytes of [module, compile(recoverAll(module))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(caller, {lib}).exports.run(), 42)
    assert.throws(() => link(bytes), WebAssembly.LinkError)
  }
  // The second group's field is canonicalized to the first callback type.
  // A null field must still trap before the callback increments the counter.
  const dispatch = assemble(`(module ${rich} ${rich.replaceAll('$node', '$other').replaceAll('$callback', '$second')}
    ${identity}
    (func (export "dispatch") (type $second)
      local.get 0 local.get 0 struct.get $other $visit call_ref $second)
    (func (export "tail") (type $callback)
      local.get 0 local.get 0 struct.get $node $visit return_call_ref $callback))`)
  const client = new WebAssembly.Module(assemble(`(module ${rich}
    (import "lib" "apply" (func $apply (type $callback)))
    (global $calls (export "calls") (mut i32) i32.const 0)
    (func $step (type $callback)
      global.get $calls i32.const 1 i32.add global.set $calls local.get 0)
    (elem declare func $step)
    (func (export "run") (result i32)
      i32.const 42 ref.func $step ref.func $step struct.new $node
      call $apply struct.get $node 0)
    (func (export "missing") i32.const 0 ref.null $callback ref.func $step
      struct.new $node call $apply drop))`))
  for (const name of ['dispatch', 'tail']) {
    for (const bytes of [dispatch, compile(recover(dispatch, name)), compile(recoverAll(dispatch))]) {
      const apply = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]
      const api = new WebAssembly.Instance(client, {lib: {apply}}).exports
      assert.equal(api.run(), 42)
      assert.throws(api.missing, WebAssembly.RuntimeError)
      assert.equal(api.calls.value, 1)
    }
  }
  const reversed = `(rec ${callback} ${record})`
  const leading = assemble(`(module ${reversed} ${identity})`)
  const matching = consumerFor(reversed)
  for (const bytes of [leading, compile(recover(leading, 'identity')), compile(recoverAll(leading))]) {
    assert.throws(() => link(bytes), WebAssembly.LinkError)
    assert.equal(link(bytes, matching).run(), 1)
  }
  // This record has no callback field, so the reference in the signature never closes a cycle.
  const pair = `(rec (type $node (struct (field i32))) ${callback})`
  const simple = assemble(`(module ${pair} ${identity})`)
  const reader = new WebAssembly.Module(assemble(`(module ${pair}
    (import "lib" "identity" (func $identity (type $callback)))
    (func (export "run") (result i32) i32.const 42 struct.new $node call $identity struct.get $node 0))`))
  for (const bytes of [simple, compile(recover(simple, 'identity')), compile(recoverAll(simple))]) {
    assert.throws(() => link(bytes), WebAssembly.LinkError)
    assert.equal(link(bytes, reader).run(), 42)
  }
  for (const changed of [
    `(rec ${record} (type $callback (sub (func (param (ref $node)) (result (ref $node))))))`,
    `(rec ${record} ${callback} (type (struct)))`,
  ]) {
    const input = assemble(`(module ${changed} ${identity})`)
    const matching = consumerFor(changed)
    for (const bytes of [input, compile(recover(input, 'identity')), compile(recoverAll(input))]) {
      assert.throws(() => link(bytes), WebAssembly.LinkError)
      assert.equal(link(bytes, matching).run(), 1)
    }
  }
  const outside = assemble(`(module ${group}
    (func (export "identity") (param (ref $node)) (result (ref $node)) local.get 0))`)
  assert.throws(() => link(outside), WebAssembly.LinkError)
  assert.equal(recover(outside, 'identity'), 'signature')
}

function checkCallbackResults(compile, recover, recoverAll) {
  // Every record has the same field list.
  // Only its callback result changes.
  const cases = [
    ['i32', '', 42],
    ['i64', 'i64.extend_i32_s i64.const 9007199254740993 i64.add', 9007199254741035n],
    ['f32', 'f32.convert_i32_s f32.const 0.5 f32.add', 42.5],
    ['f64', 'f64.convert_i32_s f64.const 0.00000001 f64.add', 42.00000001],
    ['v128', 'i32x4.splat', 42],
  ]
  const group = t => `(rec
    (type $node_${t} (struct (field i32) (field (ref $read_${t}))))
    (type $read_${t} (func (param (ref $node_${t})) (result ${t}))))`
  const original = assemble(`(module ${cases.map(([t]) => group(t)).join(' ')}
    ${cases.map(([t, convert]) => `
      (func (export "check_${t}") (param (ref $node_${t}) i32) (result i32)
        local.get 0 struct.get $node_${t} 0 local.get 1 i32.add)
      (func (export "read_${t}") (type $read_${t}) local.get 0 struct.get $node_${t} 0 ${convert})
      (func (export "apply_${t}") (type $read_${t})
        local.get 0 local.get 0 struct.get $node_${t} 1 call_ref $read_${t})
      (func (export "tail_${t}") (type $read_${t})
        local.get 0 local.get 0 struct.get $node_${t} 1 return_call_ref $read_${t})`).join(' ')})`)
  const source = recoverAll(original)
  assert.equal(source.match(/\(struct /g).length, cases.length)
  const rebuilt = compile(source)
  const instances = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  for (const [t, , expected] of cases) {
    const client = new WebAssembly.Module(assemble(`(module ${group(t)}
      (import "lib" "read" (func $read (type $read_${t})))
      (import "lib" "apply" (func $apply (type $read_${t})))
      (elem declare func $read)
      (func (export "run") (result ${t === 'v128' ? 'i32' : t})
        i32.const 42 ref.func $read struct.new $node_${t} call $apply
        ${t === 'v128' ? 'i32x4.extract_lane 3' : ''}))`))
    // The import's outer signature is fixed.
    // Only the result inside the record field distinguishes the two providers.
    const check = new WebAssembly.Module(assemble(`(module ${group(t)}
      (import "lib" "check" (func (param (ref $node_${t}) i32) (result i32))))`))
    for (const lib of instances) {
      new WebAssembly.Instance(check, {lib: {check: lib['check_' + t]}})
      const wrong = lib[t === 'i32' ? 'check_i64' : 'check_i32']
      assert.throws(() => new WebAssembly.Instance(check, {lib: {check: wrong}}), WebAssembly.LinkError)
    }
    const selected = compile(recover(original, 'read_' + t))
    const single = new WebAssembly.Instance(new WebAssembly.Module(selected)).exports
    for (const lib of [...instances, single]) {
      const read = lib['read_' + t]
      for (const kind of ['apply_', 'tail_']) {
        const apply = (lib === single ? instances[0] : lib)[kind + t]
        assert.equal(new WebAssembly.Instance(client, {lib: {read, apply}}).exports.run(), expected)
      }
    }
  }
  const separate = assemble(`(module ${group('i32')}
    (type $outside (func (param (ref $node_i32)) (result i32)))
    (func (export "bad") (type $outside) i32.const 1)
    (func (export "wide") (param (ref $node_i32)) (result i64) i64.const 2))`)
  assert.equal(recover(separate, 'bad'), 'signature')
  assert.ok(WebAssembly.validate(compile(recover(separate, 'wide'))))
}

function checkCallbackInputs(compile, recover, recoverAll) {
  const cases = [
    ['offset', 'i32', 'i32.const 2', 'local.get 1', 42],
    ['delta', 'i32 i32', 'i32.const 7 i32.const 3', 'local.get 1 local.get 2 i32.sub', 44],
    ['wide', 'i32 i64', 'i32.const 7 i64.const 3', 'local.get 1 local.get 2 i32.wrap_i64 i32.sub', 44],
    ['mixed', 'f32 f64 v128', 'f32.const 2 f64.const 3 v128.const i32x4 1 2 3 4',
      'local.get 1 i32.trunc_f32_s local.get 2 i32.trunc_f64_s i32.add local.get 3 i32x4.extract_lane 3 i32.add', 49],
  ]
  const group = ([id, args]) => `(rec
    (type $node_${id} (struct (field i32) (field (ref $cb_${id}))))
    (type $cb_${id} (func (param (ref $node_${id}) ${args}) (result i32))))`
  const original = assemble(`(module ${cases.map(group).join(' ')}
    ${cases.map(([id, args, , compute]) => {
      const inputs = ['node', ...args.split(' ')].map((_, i) => 'local.get ' + i).join(' ')
      return `(func (export "check_${id}") (param (ref $node_${id})) (result i64) i64.const 1)
        (func (export "compute_${id}") (type $cb_${id}) local.get 0 struct.get $node_${id} 0 ${compute} i32.add)
        ${['call_ref', 'return_call_ref'].map(op => `
          (func (export "${op}_${id}") (type $cb_${id})
            ${inputs} local.get 0 struct.get $node_${id} 1 ${op} $cb_${id})`).join(' ')}`
    }).join(' ')})`)
  const source = recoverAll(original)
  assert.equal(source.match(/\(struct /g).length, cases.length)
  const rebuilt = compile(source)
  const instances = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  for (const item of cases) {
    const [id, , values, , expected] = item
    const client = new WebAssembly.Module(assemble(`(module ${group(item)}
      (import "lib" "compute" (func $compute (type $cb_${id})))
      (import "lib" "apply" (func $apply (type $cb_${id})))
      (elem declare func $compute)
      (func (export "run") (result i32)
        i32.const 40 ref.func $compute struct.new $node_${id} ${values} call $apply))`))
    const selected = compile(recover(original, 'compute_' + id))
    const single = new WebAssembly.Instance(new WebAssembly.Module(selected)).exports
    for (const lib of [...instances, single]) {
      const compute = lib['compute_' + id]
      for (const op of ['call_ref_', 'return_call_ref_']) {
        const apply = (lib === single ? instances[0] : lib)[op + id]
        assert.equal(new WebAssembly.Instance(client, {lib: {compute, apply}}).exports.run(), expected)
      }
    }
  }
  // Only the last argument inside the record's callback changes width.
  const check = new WebAssembly.Module(assemble(`(module ${group(cases[1])}
    (import "lib" "check" (func (param (ref $node_delta)) (result i64))))`))
  for (const lib of instances) {
    new WebAssembly.Instance(check, {lib: {check: lib.check_delta}})
    assert.throws(() => new WebAssembly.Instance(check, {lib: {check: lib.check_wide}}), WebAssembly.LinkError)
  }
  const separate = assemble(`(module ${group(cases[2])}
    (type $outside (func (param (ref $node_wide) i32 i64) (result i32)))
    (func (export "bad") (type $outside) i32.const 1)
    (func (export "swapped") (param (ref $node_wide) i64 i32) (result i32) local.get 2))`)
  assert.equal(recover(separate, 'bad'), 'signature')
  assert.ok(WebAssembly.validate(compile(recover(separate, 'swapped'))))
}

function checkCallbackReferences(compile, recover, recoverAll) {
  const group = (id, type) => `(rec
    (type $node_${id} (struct (field (ref $cb_${id}))))
    (type $cb_${id} (func (param (ref $node_${id}) ${type}) (result ${type}))))`
  const cases = [
    ['host', 'externref'], ['required', '(ref extern)'], ['callable', 'funcref'],
    ['peer', '(ref null $node_peer)'],
  ]
  cases.push(['object', 'anyref'])
  const raw = assemble(`(module ${cases.map(args => group(...args)).join(' ')}
    ${cases.map(([id]) => `
      (func (export "keep_${id}") (type $cb_${id}) local.get 1)
      (func (export "invoke_${id}") (type $cb_${id})
        local.get 0 local.get 1 local.get 0 struct.get $node_${id} 0 call_ref $cb_${id})
      (func (export "tail_${id}") (type $cb_${id})
        local.get 0 local.get 1 local.get 0 struct.get $node_${id} 0 return_call_ref $cb_${id})`).join(' ')})`)
  const source = recoverAll(raw)
  assert.equal(source.match(/\(struct /g).length, cases.length)
  const rebuilt = compile(source)
  const providers = [raw, rebuilt, compile(recoverAll(rebuilt))].map(bytes =>
    new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  for (const [id, type] of cases) {
    const client = new WebAssembly.Module(assemble(`(module ${group(id, type)}
      (import "lib" "keep" (func $keep (type $cb_${id})))
      (import "lib" "invoke" (func $invoke (type $cb_${id})))
      (elem declare func $keep)
      (func (export "make") (result (ref $node_${id})) ref.func $keep struct.new $node_${id})
      (func (export "run") (param ${type}) (result ${type})
        ref.func $keep struct.new $node_${id} local.get 0 call $invoke))`))
    const selected = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(raw, 'keep_' + id)))).exports
    for (const [i, provider] of providers.entries()) {
      const keep = selected['keep_' + id]
      const invoke = provider['invoke_' + id]
      const api = new WebAssembly.Instance(client, {lib: {keep, invoke}}).exports
      const node = api.make()
      const value = id === 'peer' ? node : id === 'callable' ? keep : {}
      assert.equal(api.run(value), value)
      const tail = providers[(i + 1) % providers.length]['tail_' + id]
      assert.equal(tail(node, value), value)
      if (id !== 'required') assert.equal(api.run(null), null)
      const other = provider[id === 'host' ? 'keep_required' : 'keep_host']
      assert.throws(() => new WebAssembly.Instance(client, {lib: {keep: other, invoke}}), WebAssembly.LinkError)
    }
  }
  // A separate type with the same slots cannot replace a member of the recursion group.
  const outside = assemble(`(module ${group('host', 'externref')}
    (func (export "keep") (param (ref $node_host) externref) (result externref) local.get 1))`)
  assert.equal(recover(outside, 'keep'), 'signature')
}

function checkCallbackPositions(compile, recover, recoverAll) {
  const groups = `
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param externref (ref $node)) (result externref))))
    (rec (type $item (struct (field (ref $make))))
         (type $make (func (result (ref $item)))))`
  const original = assemble(`(module ${groups}
    (func (export "visit") (type $visit) local.get 0)
    (func $new (export "make") (type $make) ref.func $new struct.new $item))`)
  const client = new WebAssembly.Module(assemble(`(module ${groups}
    (import "lib" "visit" (func $visitFn (type $visit)))
    (import "lib" "make" (func $new (type $make)))
    (elem declare func $visitFn)
    (func (export "run") (param externref) (result externref) (local $n (ref $node))
      ref.func $visitFn struct.new $node local.set $n
      local.get 0 local.get $n local.get $n struct.get $node 0 call_ref $visit)
    (func (export "next") (param (ref $item)) (result (ref $item))
      local.get 0 struct.get $item 0 call_ref $make))`))
  const rebuilt = compile(recoverAll(original))
  const exportsOf = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const single = name => exportsOf(compile(recover(original, name)))[name]
  for (const lib of [exportsOf(original), exportsOf(rebuilt), exportsOf(compile(recoverAll(rebuilt))),
    {visit: single('visit'), make: single('make')}]) {
    const api = new WebAssembly.Instance(client, {lib}).exports
    const input = {}
    assert.equal(api.run(input), input)
    assert.equal(api.run(null), null)
    const item = lib.make()
    const next = api.next(item)
    assert.notEqual(item, next)
    assert.notEqual(next, api.next(next))
  }
  for (const body of [
    '(param externref (ref $node)) (result externref) local.get 0',
    '(result (ref $item)) unreachable',
  ]) {
    const outside = assemble(`(module ${groups} (func (export "outside") ${body}))`)
    assert.equal(WebAssembly.validate(outside), true)
    assert.equal(recover(outside, 'outside'), 'signature')
  }
  // The explicit group keeps a callback whose signature has no reference back to the record.
  const disconnected = assemble(`(module
    (rec (type (struct (field (ref 1)))) (type (func (result externref))))
    (func (export "outside") (param (ref 0)) (result externref) ref.null extern))`)
  assert.equal(WebAssembly.validate(disconnected), true)
  const recovered = recover(disconnected, 'outside')
  assert.match(recovered, /\(fn\/type /)
  assert.match(recovered, /\(wasm\/rec /)
  assert.ok(WebAssembly.validate(compile(recovered)))

  // Opposite orders must remain distinct even when the signatures and field lists coincide.
  const orders = `
    (rec (type $a (func (result i32))) (type $left (struct (field (ref $a)))))
    (rec (type $right (struct (field (ref $b)))) (type $b (func (result i32))))
    (rec (type $c (func (param (ref $self)) (result i32))) (type $self (struct (field (ref $c)))))`
  const mixed = assemble(`(module ${orders}
    (func (export "sum") (param (ref $left) (ref $right) (ref $self)) (result i32)
      local.get 0 struct.get $left 0 call_ref $a
      local.get 1 struct.get $right 0 call_ref $b i32.add
      local.get 2 local.get 2 struct.get $self 0 call_ref $c i32.add))`)
  const reader = new WebAssembly.Module(assemble(`(module ${orders}
    (import "lib" "sum" (func $sum (param (ref $left) (ref $right) (ref $self)) (result i32)))
    (func $first (type $a) i32.const 10)
    (func $second (type $b) i32.const 20)
    (func $third (type $c) i32.const 12)
    (elem declare func $first $second $third)
    (func (export "read") (result i32)
      ref.func $first struct.new $left ref.func $second struct.new $right ref.func $third struct.new $self call $sum))`))
  for (const bytes of [mixed, compile(recover(mixed, 'sum')), compile(recoverAll(mixed))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(reader, {lib}).exports.read(), 42)
  }
}

function checkVisitorParameters(compile, recover, recoverAll) {
  const group = `(rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))`
  const copy = group.replaceAll('$node', '$other').replaceAll('$visit', '$alias')
  const factory = '(type $factory (func (result (ref $visit))))'
  const raw = assemble(`(module ${group} ${copy} ${factory}
    (func (export "produce") (param (ref $factory) (ref $node)) (result i32)
      local.get 1 local.get 0 call_ref $factory call_ref $visit)
    (func (export "dispatch") (param (ref $visit) (ref $node)) (result i32)
      local.get 1 local.get 0 call_ref $alias)
    (func (export "tail") (param (ref null $alias) (ref $node)) (result i32)
      local.get 1 local.get 0 return_call_ref $visit)
    (func (export "keep") (param (ref null $alias)) (result (ref null $visit)) local.get 0))`)
  const client = new WebAssembly.Module(assemble(`(module ${group} ${factory}
    (import "lib" "produce" (func $produce (param (ref $factory) (ref $node)) (result i32)))
    (import "lib" "dispatch" (func $dispatch (param (ref $visit) (ref $node)) (result i32)))
    (import "lib" "tail" (func $tail (param (ref null $visit) (ref $node)) (result i32)))
    (import "lib" "keep" (func $keep (param (ref null $visit)) (result (ref null $visit))))
    (func $field (type $visit) i32.const 1)
    (func $read (type $visit) i32.const 42)
    (func $make (type $factory) ref.func $read)
    (elem declare func $field $read $make)
    (func (export "nested") (result i32)
      ref.func $make ref.func $field struct.new $node call $produce)
    (func (export "run") (result i32)
      ref.func $read ref.func $field struct.new $node call $dispatch)
    (func (export "next") (result i32)
      ref.func $read call $keep ref.func $field struct.new $node call $tail)
    (func (export "missing") (result i32)
      ref.null $visit call $keep ref.func $field struct.new $node call $tail))`))
  const source = recoverAll(raw)
  assert.equal(source.match(/\(struct /g)?.length, 1, source)
  const rebuilt = compile(source)
  const selected = Object.fromEntries(['dispatch', 'tail', 'keep', 'produce'].map(name => {
    const text = recover(raw, name)
    assert.equal(text.match(/\(struct /g)?.length, 1, text)
    const bytes = compile(text)
    return [name, new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports[name]]
  }))
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  for (const lib of [load(raw), selected, load(rebuilt), load(compile(recoverAll(rebuilt)))]) {
    const api = new WebAssembly.Instance(client, {lib}).exports
    assert.equal(api.run(), 42)
    assert.equal(api.next(), 42)
    assert.equal(api.nested(), 42)
    assert.throws(api.missing, WebAssembly.RuntimeError)
    assert.equal(lib.keep(null), null)
  }
  const imported = assemble(`(module ${group}
    (import "lib" "get" (func $get (result (ref $visit))))
    (func (export "run") call $get drop))`)
  assert.equal(recover(imported, 'run'), 'signature')
}

function checkCallbacksOverVisitors(compile, recover, recoverAll) {
  const node = `(rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))`
  const types = `${node}
    (type $keep (func (param (ref $node)) (result (ref $node))))`
  const signature = '(param (ref $keep) (ref $node)) (result (ref $node))'
  const raw = assemble(`(module ${types}
    (func (export "dispatch") ${signature} local.get 1 local.get 0 call_ref $keep)
    (func (export "tail") ${signature} local.get 1 local.get 0 return_call_ref $keep))`)
  const client = new WebAssembly.Module(assemble(`(module ${types}
    (import "lib" "dispatch" (func $dispatch ${signature}))
    (func $id (type $keep) local.get 0)
    (func $read (type $visit) i32.const 42)
    (elem declare func $id $read)
    (func (export "check") (result i32) (local $n (ref $node))
      ref.func $id ref.func $read struct.new $node local.tee $n call $dispatch
      local.get $n ref.eq i32.eqz if unreachable end
      local.get $n local.get $n struct.get $node 0 call_ref $visit))`))
  for (const whole of [true, false]) {
    const rebuilt = compile(whole ? recoverAll(raw) : recover(raw, 'dispatch'))
    for (const bytes of [raw, rebuilt, compile(recoverAll(rebuilt))]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (const dispatch of whole ? [api.dispatch, api.tail] : [api.dispatch]) {
        assert.equal(new WebAssembly.Instance(client, {lib: {dispatch}}).exports.check(), 42)
      }
    }
  }

  // A second visitor can refer to the first record before its own record.
  const both = `${node}
    (rec (type $other (struct (field (ref $read))))
      (type $read (func (param (ref $node) (ref $other)) (result i32))))`
  const provider = assemble(`(module ${both}
    (func (export "read") (type $read) local.get 0 local.get 0 struct.get $node 0 call_ref $visit))`)
  const consumer = new WebAssembly.Module(assemble(`(module ${both}
    (import "lib" "read" (func $readBoth (type $read)))
    (func $const (type $visit) i32.const 43)
    (elem declare func $const $readBoth)
    (func (export "check") (result i32)
      ref.func $const struct.new $node ref.func $readBoth struct.new $other call $readBoth))`))
  for (const bytes of [provider, compile(recoverAll(provider))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(consumer, {lib}).exports.check(), 43)
  }

  for (const [group, params] of [[node, '(ref $node)'], [both, '(ref $node) (ref $other)']]) {
    for (const slot of ['$outside', '$nested']) {
      const conflict = assemble(`(module ${group}
        (type $outside (func (param ${params}) (result i32)))
        (type $nested (func (result (ref $outside))))
        (func (export "run") (param (ref ${slot})) (result i32) i32.const 0))`)
      assert.equal(WebAssembly.validate(conflict), true)
      assert.equal(recover(conflict, 'run'), 'signature')
    }
  }
}

function checkCallbackRecordGroups(compile, recover, recoverAll) {
  const records = `(rec (type $a (struct (field (ref null $b))))
    (type $b (sub (struct (field (ref null $a))))))`
  const mixed = `(rec (type $a (sub (struct (field (ref null $b)))))
    (type $b (array (mut (ref null $a)))))`
  for (const [group, member, make] of [
    [records, '$a', 'struct.new_default $a'],
    [records, '$b', 'struct.new_default $b'],
    [mixed, '$b', 'i32.const 1 array.new_default $b'],
  ]) {
    const types = `${group}
      (type $id (func (param (ref ${member})) (result (ref ${member}))))`
    const params = `(param (ref $id) (ref ${member})) (result (ref ${member}))`
    const raw = assemble(`(module ${types}
      (func (export "apply") ${params} local.get 1 local.get 0 call_ref $id)
      (func (export "tail") ${params} local.get 1 local.get 0 return_call_ref $id))`)
    const client = group => new WebAssembly.Module(assemble(`(module ${group}
      (import "lib" "apply" (func $apply ${params}))
      (func $keep (type $id) local.get 0)
      (elem declare func $keep)
      (func (export "run") (result i32) (local $item (ref ${member}))
        ref.func $keep ${make} local.tee $item call $apply local.get $item ref.eq))`))
    const good = client(types)
    const wrong = client(types.replace('(sub (struct', '(sub final (struct'))
    for (const whole of [true, false]) {
      const source = whole ? recoverAll(raw) : recover(raw, 'apply')
      assert.equal(source.match(/\((?:struct|type\/alias) /g)?.length, 2, source)
      const bytes = compile(source)
      execFileSync('wasm-tools', ['validate'], {input: bytes})
      for (const binary of [raw, bytes, compile(recoverAll(bytes))]) {
        const exports = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
        for (const apply of whole ? [exports.apply, exports.tail] : [exports.apply]) {
          const imports = {lib: {apply}}
          assert.equal(new WebAssembly.Instance(good, imports).exports.run(), 1)
          assert.throws(() => new WebAssembly.Instance(wrong, imports), WebAssembly.LinkError)
        }
      }
    }
  }

  // Only the recursive callback mentions the earlier group.
  const visitor = `${records}
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param (ref $node)) (result (ref $b)))))`
  const provider = assemble(`(module ${visitor}
    (func (export "run") (param (ref $node)) (result i32)
      local.get 0 local.get 0 struct.get $node 0 call_ref $visit struct.get $b 0 ref.is_null))`)
  const client = new WebAssembly.Module(assemble(`(module ${visitor}
    (import "lib" "run" (func $run (param (ref $node)) (result i32)))
    (func $make (type $visit) struct.new_default $b)
    (elem declare func $make)
    (func (export "check") (result i32) ref.func $make struct.new $node call $run))`))
  const selected = recover(provider, 'run')
  assert.equal(selected.match(/\(struct /g)?.length, 3, selected)
  for (const binary of [provider, compile(selected)]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(new WebAssembly.Instance(client, {lib}).exports.check(), 1)
  }

  for (const group of [
    '(rec (type $a (struct)) (type $b (struct (field (ref null $a)))))',
    '(rec (type $a (sub (struct (field (ref null $b))))) (type $b (sub final $a (struct (field (ref null $b)) (field (ref null $open))))) (type $open (sub (func))))',
  ]) {
    const raw = assemble(`(module ${group} (type $id (func (result (ref $a))))
      (func (export "run") (param (ref $id)) (result i32) local.get 0 call_ref $id ref.is_null))`)
    const source = recover(raw, 'run')
    assert.match(source, /\(wasm\/rec /)
    assert.ok(WebAssembly.validate(compile(source)))
  }
}

function checkCallbackDependencies(compile, recover, recoverAll) {
  checkVisitorParameters(compile, recover, recoverAll)
  checkCallbacksOverVisitors(compile, recover, recoverAll)
  checkCallbackRecordGroups(compile, recover, recoverAll)
  const group = `
    (type $point (struct (field i32)))
    (rec (type $node (struct (field (ref $visit))))
         (type $visit (func (param (ref $point) (ref $node)) (result i32))))`
  const alias = group.replaceAll('$point', '$copy').replaceAll('$node', '$other').replaceAll('$visit', '$second')
  const original = assemble(`(module ${group} ${alias}
    (func (export "run") (param (ref $node)) (result i32)
      i32.const 42 struct.new $point local.get 0 local.get 0 struct.get $node 0 call_ref $visit)
    (func (export "again") (param (ref $other)) (result i32)
      i32.const 43 struct.new $copy local.get 0 local.get 0 struct.get $other 0 call_ref $second))`)
  const client = new WebAssembly.Module(assemble(`(module ${group}
    (import "lib" "run" (func $run (param (ref $node)) (result i32)))
    (func $read (type $visit) local.get 0 struct.get $point 0)
    (elem declare func $read)
    (func (export "check") (result i32) ref.func $read struct.new $node call $run))`))
  for (const whole of [false, true]) {
    const source = whole ? recoverAll(original) : recover(original, 'run')
    // Only the callback signature makes the point public.
    assert.equal(source.match(/\(struct /g)?.length, 2, source)
    const rebuilt = compile(source)
    for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
      const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(client, {lib}).exports.check(), 42)
      if (whole) assert.equal(new WebAssembly.Instance(client, {lib: {run: lib.again}}).exports.check(), 43)
    }
  }
  const outside = assemble(`(module ${group}
    (func (export "outside") (param (ref $point) (ref $node)) (result i32) i32.const 0))`)
  assert.equal(recover(outside, 'outside'), 'signature')
  const local = recoverAll(assemble(`(module ${group}
    (func (export "test") (result i32) (local (ref null $node)) local.get 0 ref.is_null))`))
  assert.equal(local.match(/\(struct\/private /g)?.length, 2, local)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(local))).exports.test(), 1)

  // Changing only the earlier record must change the identity of the recursive group.
  const distinct = assemble(`(module ${group} ${alias.replace('field i32', 'field i64')}
    (func (export "run") (param (ref $node)) (result i32) i32.const 42)
    (func (export "wrong") (param (ref $other)) (result i32) i32.const 43))`)
  for (const bytes of [distinct, compile(recoverAll(distinct))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(client, {lib}).exports.check(), 42)
    assert.throws(() => new WebAssembly.Instance(client, {lib: {run: lib.wrong}}), WebAssembly.LinkError)
  }

  for (const [type, make, read] of [
    ['(struct (field i32))', 'i32.const 42 struct.new $data', 'struct.get $data 0'],
    ['(array (mut i32))', 'i32.const 42 i32.const 1 array.new $data', 'i32.const 0 array.get $data'],
  ]) {
    const types = `(type $data ${type})
      (rec (type $node (struct (field (ref $cb))))
           (type $cb (func (param (ref $node)) (result (ref null $data)))))`
    const provider = assemble(`(module ${types}
      (func (export "use") (param (ref $node)) (result i32)
        local.get 0 local.get 0 struct.get $node 0 call_ref $cb ref.as_non_null ${read}))`)
    const consumer = new WebAssembly.Module(assemble(`(module ${types}
      (import "lib" "use" (func $use (param (ref $node)) (result i32)))
      (func $make (type $cb) ${make})
      (elem declare func $make)
      (func (export "run") (result i32) ref.func $make struct.new $node call $use))`))
    for (const bytes of [provider, compile(recoverAll(provider))]) {
      const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(consumer, {lib}).exports.run(), 42)
    }
  }
}

function checkCallbackArity(compile, recover, recoverAll) {
  // The empty result layout has an unused i32 slot and both pairs start with externref.
  const cases = [
    ['empty', '', '', undefined],
    ['single', 'i32', 'i32.const 17', 17],
    ['pair', 'externref i32', 'local.get 1 i32.const 23', 23],
    ['wide', 'externref i64', 'local.get 1 i64.const 29', 29n],
  ]
  const group = (id, results) => `(rec
    (type $node_${id} (struct (field (ref $cb_${id}))))
    (type $cb_${id} (func (param (ref $node_${id}) externref) (result ${results}))))`
  const raw = assemble(`(module ${cases.map(([id, results]) => group(id, results)).join(' ')}
    ${cases.map(([id, , body]) => `
      (func (export "visit_${id}") (type $cb_${id}) ${body})
      (func (export "apply_${id}") (type $cb_${id})
        local.get 0 local.get 1 local.get 0 struct.get $node_${id} 0 call_ref $cb_${id})`).join(' ')})`)
  const source = recoverAll(raw)
  assert.equal(source.match(/\(struct /g).length, cases.length)
  const rebuilt = compile(source)
  // The exported callbacks must link as members of the original recursive group.
  const providers = [raw, rebuilt].map(bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  for (const [id, results, body, expected] of cases) {
    const client = new WebAssembly.Module(assemble(`(module ${group(id, results)}
      (import "lib" "visit" (func $visit (type $cb_${id})))
      (import "lib" "apply" (func $apply (type $cb_${id})))
      (elem declare func $visit)
      (func (export "make") (result (ref $node_${id})) ref.func $visit struct.new $node_${id})
      (func (export "run") (param externref) (result ${results})
        ref.func $visit struct.new $node_${id} local.get 0 call $apply))`))
    const value = {}
    const check = result => {
      if (results.startsWith('externref')) {
        assert.equal(result[0], value)
        assert.equal(result[1], expected)
      } else assert.equal(result, expected)
    }
    const original = {visit: providers[0]['visit_' + id], apply: providers[0]['apply_' + id]}
    const node = new WebAssembly.Instance(client, {lib: original}).exports.make()
    for (const [i, provider] of providers.entries()) {
      check(provider['apply_' + id](node, value))
      check(provider['visit_' + id](node, value))
      {
        const lib = {visit: provider['visit_' + id], apply: providers[1 - i]['apply_' + id]}
        check(new WebAssembly.Instance(client, {lib}).exports.run(value))
      }
    }
    const separate = assemble(`(module ${group(id, results)}
      (func (export "outside") (param (ref $node_${id}) externref) (result ${results}) ${body}))`)
    assert.equal(recover(separate, 'outside'), 'signature')
  }
}

function checkCallbackNullability(compile, recover, recoverAll) {
  const group = id => `(rec
    (type $node_${id} (struct (field i32) (field (ref ${id === 'field' ? 'null' : ''} $cb_${id}))))
    (type $cb_${id} (func (param (ref ${id === 'both' ? 'null' : ''} $node_${id}))
      (result (ref ${['result', 'both'].includes(id) ? 'null' : ''} $node_${id})))))`
  const cases = ['required', 'field', 'result', 'both']
  const original = assemble(`(module ${cases.map(group).join(' ')}
    ${cases.map(id => `
      (func (export "read_${id}") (param (ref $node_${id})) (result i32)
        local.get 0 struct.get $node_${id} 0)
      (func (export "keep_${id}") (type $cb_${id}) local.get 0)`).join(' ')}
    (func (export "missing") (type $cb_result) ref.null $node_result)
    (func (export "next") (type $cb_result)
      local.get 0 local.get 0 struct.get $node_result 1 call_ref $cb_result))`)
  const client = new WebAssembly.Module(assemble(`(module ${group('result')} ${group('both')}
    (import "lib" "keep_result" (func $keep (type $cb_result)))
    (import "lib" "missing" (func $missing (type $cb_result)))
    (import "lib" "next" (func $next (type $cb_result)))
    (import "lib" "keep_both" (func $both (type $cb_both)))
    (elem declare func $keep $missing)
    (func (export "run") (result i32) (local $item (ref $node_result))
      i32.const 42 ref.func $keep struct.new $node_result local.tee $item
      call $next local.get $item ref.eq
      i32.const 42 ref.func $missing struct.new $node_result call $next ref.is_null i32.and
      ref.null $node_both call $both ref.is_null i32.and))`))
  const check = new WebAssembly.Module(assemble(`(module ${group('result')}
    (import "lib" "read" (func (param (ref $node_result)) (result i32))))`))
  const source = recoverAll(original)
  assert.equal(source.match(/\(struct /g).length, cases.length)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(new WebAssembly.Instance(client, {lib}).exports.run(), 1)
    new WebAssembly.Instance(check, {lib: {read: lib.read_result}})
    for (const read of [lib.read_required, lib.read_field, lib.read_both]) {
      assert.throws(() => new WebAssembly.Instance(check, {lib: {read}}), WebAssembly.LinkError)
    }
  }
  const separate = assemble(`(module ${group('both')}
    (func (export "same") (param (ref null $node_both)) (result (ref null $node_both)) local.get 0)
    (func (export "distinct") (param (ref $node_both)) (result (ref null $node_both)) local.get 0))`)
  assert.equal(recover(separate, 'same'), 'signature')
  assert.ok(WebAssembly.validate(compile(recover(separate, 'distinct'))))
}

function checkPackedRecords(compile, recover, recoverAll) {
  const module = assemble(`(module
    (type $small (struct (field (mut i8))))
    (type $same (struct (field (mut i8))))
    (type $large (struct (field (mut i16))))
    (type $word (struct (field (mut i32))))
    (type $pair (struct (field i8) (field i16)))
    (func (export "small") (param i32) (result (ref $small)) local.get 0 struct.new $small)
    (func (export "large") (param i32) (result (ref $large)) local.get 0 struct.new $large)
    (func (export "word") (param i32) (result (ref $word)) local.get 0 struct.new $word)
    (func (export "read8") (param (ref $small)) (result i32) local.get 0 struct.get_s $small 0)
    (func (export "read16") (param (ref $large)) (result i32) local.get 0 struct.get_u $large 0)
    (func (export "edit8") (param (ref $same) i32) (result i32 i32)
      local.get 0 local.get 1 struct.set $small 0
      local.get 0 struct.get_s $small 0 local.get 0 struct.get_u $same 0)
    (func (export "edit16") (param (ref $large) i32) (result i32 i32)
      local.get 0 local.get 1 struct.set $large 0
      local.get 0 struct.get_s $large 0 local.get 0 struct.get_u $large 0)
    (func (export "both") (param i32) (result i32 i32) (local (ref $pair))
      local.get 0 local.get 0 struct.new $pair local.tee 1 struct.get_s $pair 0
      local.get 1 struct.get_u $pair 1)
    (func (export "zero") (result i32) struct.new_default $pair struct.get_s $pair 1)
    (func (export "missing") (result i32) ref.null $small struct.get_u $small 0))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.equal((source.match(/\(struct(?:\/private)? /g) ?? []).length, 4, source)
  assert.match(source, /\(mut field0 i32\/T :packed 8\)/)
  assert.match(source, /\(mut field0 i32\/T :packed 16\)/)
  const instantiate = binary => new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const apis = [instantiate(module), instantiate(compile(source))]
  const subset = instantiate(compile(recover(module, 'both')))
  for (const n of [-65537, -1, 0, 127, 128, 255, 256, 32768, 65535, 65536, 0x1234abcd]) {
    const byte = n << 24 >> 24
    const half = n << 16 >> 16
    assert.deepEqual(subset.both(n), [byte, n & 65535])
    for (const api of apis) {
      assert.deepEqual(api.both(n), [byte, n & 65535])
      for (const other of apis) {
        assert.equal(api.read8(other.small(n)), byte)
        assert.equal(api.read16(other.large(n)), n & 65535)
        assert.deepEqual(api.edit8(other.small(0), n), [byte, n & 255])
        assert.deepEqual(api.edit16(other.large(0), n), [half, n & 65535])
      }
    }
  }
  for (const api of apis) {
    assert.equal(api.zero(), 0)
    assert.throws(api.missing, WebAssembly.RuntimeError)
    assert.throws(() => api.edit8(api.large(0), 1), TypeError)
    assert.throws(() => api.edit16(api.word(0), 1), TypeError)
  }
  const cast = assemble(`(module
    (type $s (struct (field i8)))
    (type $t (struct (field i16)))
    (type $alias (struct (field i8)))
    (func (export "make") (param i32) (result (ref $s)) local.get 0 struct.new $s)
    (func (export "half") (result (ref $t)) struct.new_default $t)
    (func (export "is") (param eqref) (result i32) local.get 0 ref.test (ref $alias))
    (func (export "known") (param (ref $s)) (result (ref $s)) local.get 0 ref.cast (ref $alias))
    (func (export "maybe") (param anyref) (result (ref null $s)) local.get 0 ref.cast (ref null $s))
    (func (export "read") (param eqref) (result i32) local.get 0 ref.cast (ref $s) struct.get_s $s 0))`)
  const recovered = recoverAll(cast)
  assert.equal(recovered.match(/:wasm\/structural/g)?.length, 1, recovered)
  const known = recover(cast, 'known')
  assert.doesNotMatch(known, /:wasm\/structural/)
  const widened = instantiate(compile(known))
  const rebuilt = compile(recovered)
  const again = instantiate(compile(recoverAll(rebuilt)))
  const selected = instantiate(compile(recover(cast, 'read')))
  const versions = [instantiate(cast), instantiate(rebuilt), again]
  for (const make of versions) {
    const half = make.half()
    for (const use of versions) {
      assert.equal(use.is(null), 0)
      assert.equal(use.is(half), 0)
      assert.equal(use.maybe(null), null)
      assert.throws(() => use.maybe(half), WebAssembly.RuntimeError)
      assert.throws(() => use.read(null), WebAssembly.RuntimeError)
      assert.throws(() => use.read(half), WebAssembly.RuntimeError)
      for (const n of [-1, 0, 127, 128, 255, 256, 0x1234abcd]) {
        const byte = make.make(n)
        assert.equal(use.is(byte), 1)
        assert.equal(use.known(byte), byte)
        assert.equal(widened.known(byte), byte)
        assert.equal(use.maybe(byte), byte)
        assert.equal(use.read(byte), n << 24 >> 24)
        assert.equal(selected.read(byte), n << 24 >> 24)
      }
    }
  }
  for (const types of [
    '(type $s (struct (field (mut i8))))',
    '(type $s (struct (field (mut anyref))))',
    '(type $s (struct (field externref)))',
    '(type $s (struct (field funcref)))',
    '(rec (type $s (struct (field i8))) (type (struct (field (mut i8)))))',
    '(rec (type $s (struct (field i8))) (type (array (mut i8))))',
    '(rec (type $s (struct (field i8))) (type (array (mut eqref))))',
    '(rec (type $s (struct (field i8))) (type (array externref)))',
    '(rec (type $s (struct (field i8))) (type (array funcref)))',
    '(rec (type $s (struct (field i8))) (type (func)))',
    '(rec (type $base (sub (struct))) (type (struct (field externref)))) (type $s (sub final $base (struct (field i8))))',
  ]) {
    const raw = assemble(`(module ${types}
      (func (export "test") (param eqref) (result i32) local.get 0 ref.test (ref $s))
      (func (export "cast") (param eqref) (result (ref $s)) local.get 0 ref.cast (ref $s)))`)
    assert.ok(WebAssembly.validate(raw))
    for (const name of ['test', 'cast']) assert.equal(recover(raw, name), 'invalid', types)
  }
  // Packing contributes to identity in both directions of the function boundary.
  for (const body of [
    '(import "lib" "make" (func $make (result (ref $s)))) (func (export "run") (result i32) call $make struct.get_u $s 0)',
    '(func (export "run") (result (ref $s) i32) unreachable)',
    '(func (export "run") (result i32 (ref $s)) unreachable)',
  ]) {
    const boundary = storage => assemble(`(module (type $s (struct (field ${storage}))) ${body})`)
    const source = recover(boundary('i8'), 'run')
    assert.match(source, /:packed 8\)\] :wasm\/structural/)
    assert.ok(WebAssembly.validate(compile(source)))
    const mutable = boundary('(mut i8)')
    assert.ok(WebAssembly.validate(mutable))
    assert.equal(recover(mutable, 'run'), 'signature', body)
  }
  for (const [storage, op] of [['i8', 'struct.get'], ['i16', 'struct.get'],
    ['i32', 'struct.get_s'], ['i32', 'struct.get_u'], ['f32', 'struct.get_s']]) {
    const invalid = assemble(`(module (type (struct (field ${storage})))
      (func (export "bad") (result i32) struct.new_default 0 ${op} 0 0))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'bad'), 'invalid')
  }
}

function checkAbstractFields(compile, recover, recoverAll) {
  const original = assemble(`(module
    (type $base (sub (struct (field anyref))))
    (type $leaf (sub final $base (struct (field (ref eq)))))
    (type $other (struct (field eqref)))
    (func (export "wrap") (param externref) (result (ref eq))
      local.get 0 any.convert_extern struct.new $base)
    (func (export "leaf") (param i32) (result (ref eq))
      local.get 0 ref.i31 struct.new $leaf)
    (func (export "other") (result (ref eq)) ref.null eq struct.new $other)
    (func (export "read") (param (ref eq)) (result externref)
      local.get 0 ref.cast (ref $base) struct.get $base 0 extern.convert_any)
    (func (export "is") (param eqref) (result i32) local.get 0 ref.test (ref $leaf)))`)
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const rebuilt = compile(recoverAll(original))
  const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(load)
  const selected = load(compile(recover(original, 'read')))
  for (const make of versions) {
    const leaf = make.leaf(42)
    const other = make.other()
    for (const use of [selected, ...versions]) {
      for (const value of [null, {}, 'abc']) assert.equal(use.read(make.wrap(value)), value)
      assert.equal(use.read(leaf), 42)
      assert.throws(() => use.read(other), WebAssembly.RuntimeError)
    }
    for (const use of versions) {
      assert.equal(use.is(null), 0)
      assert.equal(use.is(make.wrap(42)), 0)
      assert.equal(use.is(other), 0)
      assert.equal(use.is(leaf), 1)
    }
  }
}

function checkPackedFields(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The local enum needs a real downcast from its tag record to the case payload.
  const copies = []
  for (const type of ['immutable-byte-array', 'immutable-u16-array']) {
    const original = compile(`(enum Packet (Data ${type}/T) (Empty))
      (fn make [(n i32/T)] Packet (variant Packet Data (${type}/literal n)))
      (fn read [(p Packet)] i32/T
        (match p ((Data data) (${type}/get data 0)) ((Empty) -1)))`)
    const selected = recover(original, 'read')
    assert.match(selected, /:wasm\/structural/)
    const rebuilt = compile(recoverAll(original))
    const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(load)
    const readers = [...versions, load(compile(selected))]
    const expected = type === 'immutable-byte-array' ? 0xcd : 0xabcd
    for (const make of versions) {
      const packet = make.make(0xabcd)
      for (const use of readers) assert.equal(use.read(packet), expected)
      for (const other of copies) {
        assert.throws(() => other.read(packet), TypeError)
        assert.throws(() => make.read(other.make(0)), TypeError)
      }
    }
    copies.push(...versions)
  }

  // Every field must be immutable and a reference must never grant writes to text storage.
  for (const [layout, field] of [
    ['(array (mut i8))', '(mut (ref 0))'], ['(array (mut i16))', '(ref null 0)'],
    ['(array i8)', '(mut (ref 0))'], ['(array i16)', '(mut (ref null 0))'],
    ['(array i32)', '(mut (ref 0))'], ['(sub (array i8))', '(ref 0)'], ['(struct (field (mut i32)))', '(ref 0)'],
    ['(array (mut i32))', '(mut (ref 0))'], ['(sub (array i32))', '(ref 0)'], ['(array eqref)', '(ref 0)'],
    ['(func (param externref))', '(ref 0)'], ['(sub (func))', '(ref 0)'],
  ]) {
    const raw = assemble(`(module (type ${layout}) (type (struct (field ${field})))
      (import "lib" "send" (func (param (ref 1)))) (export "send" (func 0)))`)
    assert.ok(WebAssembly.validate(raw))
    assert.equal(recover(raw, 'send'), 'signature')
  }
}

function checkNumericArrayFields(compile, recover, recoverAll) {
  const types = words => `${words} (type $box (struct (field (ref $words))))`
  const words = '(type $words (array (mut i32)))'
  const original = assemble(`(module ${types(words)}
    (func (export "make") (param i32) (result (ref $box))
      local.get 0 array.new_fixed $words 1 struct.new $box)
    (func (export "read") (param eqref) (result i32)
      local.get 0 ref.cast (ref $box) struct.get $box 0 i32.const 0 array.get $words)
    (func (export "write") (param (ref $box) i32)
      local.get 0 struct.get $box 0 i32.const 0 local.get 1 array.set $words))`)
  const load = (bytes, lib) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {lib}).exports
  const rebuilt = compile(recoverAll(original))
  const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes => load(bytes))
  const selected = load(compile(recover(original, 'read')))
  const client = layout => assemble(`(module ${types(layout)}
    (import "lib" "make" (func (param i32) (result (ref $box))))
    (export "make" (func 0)))`)
  const raw = client(words)
  const clients = [raw, compile(recover(raw, 'make'))]
  for (const provider of versions) {
    for (const caller of clients) {
      const box = load(caller, provider).make(42)
      for (const use of versions) {
        assert.equal(selected.read(box), 42)
        use.write(box, -1)
        assert.equal(provider.read(box), -1)
        provider.write(box, 42)
      }
    }
  }

  // Boolean and unit arrays use distinct sibling signatures even though both store i32.
  const marked = [`(rec ${words} (type (func)))`, `(rec ${words} (type (func (param i32))))`]
  for (const layout of marked) assert.equal(recover(client(layout), 'make'), 'signature')
  const arrays = load(compile(`(type/alias Flag bool/T)
    (fn flags [] (array/T Flag) (array/literal Flag true))
    (fn units [] (array/T unit/T) (array/literal unit/T ()))
    (fn frozen [] (immutable-array/T i32/T) (immutable-array/literal i32/T 1))
    (fn floats [] (array/T f32/T) (array/literal f32/T (f32/from-i32 1)))`))
  for (const [name, layout] of [
    ['flags', marked[0]], ['units', marked[1]], ['frozen', '(type $words (array i32))'],
    ['floats', '(type $words (array (mut f32)))'],
  ]) {
    const other = load(assemble(`(module ${types(layout)}
      (import "lib" "${name}" (func $values (result (ref $words))))
      (func (export "make") (param i32) (result (ref $box)) call $values struct.new $box))`), arrays)
    for (const caller of clients) assert.throws(() => load(caller, other), WebAssembly.LinkError)
    const box = other.make(0)
    for (const use of [selected, ...versions]) assert.throws(() => use.read(box), WebAssembly.RuntimeError)
    for (const use of versions) assert.throws(() => use.write(box, 0), TypeError)
  }
}

function checkOperationTables(compile, recover, recoverAll) {
  const types = `
    (type $bytes (array (mut i8)))
    (type $run (func (param (ref eq)) (result i32 i32)))
    (type $meta (struct (field i32)))
    (type $ops (struct (field (ref $bytes) (ref null $run) (ref null $meta))))
    (type $base (sub (struct (field (ref $ops)))))
    (type $item (sub final $base (struct (field (ref $ops) i32))))`
  const original = assemble(`(module ${types}
    (func $read (type $run) (param (ref eq)) (result i32 i32)
      local.get 0 ref.cast (ref $item) struct.get $item 1
      local.get 0 ref.cast (ref $base) struct.get $base 0
      struct.get $ops 2 struct.get $meta 0)
    (elem declare func $read)
    (func (export "make") (param i32) (result (ref $item))
      i32.const 1 array.new_fixed $bytes 1 ref.func $read
      i32.const 42 struct.new $meta struct.new $ops local.get 0 struct.new $item)
    (func (export "invoke") (param (ref eq)) (result i32 i32)
      local.get 0 local.get 0 ref.cast (ref $base) struct.get $base 0
      struct.get $ops 1 call_ref $run)
    (func (export "write") (param (ref $item) i32)
      local.get 0 struct.get $item 0 struct.get $ops 0
      i32.const 0 local.get 1 array.set $bytes)
    (func (export "byte") (param (ref $item)) (result i32)
      local.get 0 struct.get $item 0 struct.get $ops 0
      i32.const 0 array.get_u $bytes))`)
  const recovered = recoverAll(original)
  assert.equal(recovered.match(/:wasm\/structural/g)?.length, 4, recovered)
  assert.match(recovered, /\(Nullable \(FnRef eq\/T \[i32\/T i32\/T\]\)\)/)
  const rebuilt = compile(recovered)
  const load = (bytes, lib) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {lib}).exports
  const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes => load(bytes))
  const selected = load(compile(recover(original, 'invoke')))
  const client = layout => assemble(`(module ${layout}
    (import "lib" "write" (func (param (ref $item) i32)))
    (export "write" (func 0)))`)
  const raw = client(types)
  const writer = compile(recover(raw, 'write'))
  for (const make of versions) {
    const item = make.make(17)
    for (const use of [selected, ...versions]) assert.deepEqual(use.invoke(item), [17, 42])
    let n = 0
    for (const use of versions) {
      for (const caller of [raw, writer]) {
        n++
        load(caller, use).write(item, 256 + n)
        assert.equal(make.byte(item), n)
      }
    }
    for (const other of [types.replace('(mut i8)', 'i8'), types.replace('(ref eq)', '(ref any)')]) {
      assert.throws(() => load(client(other), make), WebAssembly.LinkError)
    }
  }
}

function checkCompactMarkers(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // These enums differ only in a local identity assigned by the binary writer.
  const original = compile(`(namespace values
      (enum A (None) (Some i32/T))
      (enum B (None) (Some i32/T)))
    (fn/private left [(n i32/T)] values/A (variant _ Some n))
    (fn probe [(n i32/T)] i32/T
      (let v (left n)
        (if (ref/test values/B (eq/of-ref v)) 0
          (match v ((Some x) x) (_ -1)))))`)
  const source = recover(original, 'probe')
  assert.equal(source.match(/\(wasm\/rec .* \(FnRef f64\/T .* \[\]\)\]\)/g)?.length, 2)
  assert.doesNotMatch(source, /\(fn\/type /)
  const rebuilt = compile(source)
  const again = compile(recoverAll(rebuilt))
  assert.equal(recoverAll(again), recoverAll(rebuilt))
  for (const bytes of [original, rebuilt, again]) {
    const api = load(bytes)
    assert.equal(api.probe(42), 42)
    assert.equal(api.probe(-1), -1)
  }

  const pair = (parent, last = 'i64') => `(rec (type (sub (struct (field i32))))
    (type (sub final ${parent} (struct (field i32 i32)))) (type (func (param f64 ${last}))))`
  const make = assemble(`(module ${pair(0)}
    (func (export "make") (result (ref 1)) i32.const 1 i32.const 42 struct.new 1))`)
  const named = recoverAll(make)
  assert.match(named, /\(struct R.*\n\(struct R.*\n\(fn\/type R.*\n\(wasm\/rec /)
  const provider = compile(named)
  assert.equal(recoverAll(provider), named)
  const read = 'local.get 0 ref.cast (ref 1) struct.get 1 1'
  for (const last of ['i64', 'f32']) {
    const reader = assemble(`(module ${pair(0, last)}
      (func (export "read") (param anyref) (result i32) ${read}))`)
    for (const bytes of [reader, compile(recoverAll(reader))]) {
      const cast = load(bytes)
      for (const producer of [make, provider]) {
        const value = load(producer).make()
        if (last === 'i64') assert.equal(cast.read(value), 42)
        else assert.throws(() => cast.read(value), WebAssembly.RuntimeError)
      }
    }
  }

  // A live reference to a duplicate signature occupies the same canonical slot.
  const use = 'local.get 1 ref.test (ref 5)'
  const wrapper = '(type (struct (field (ref 1))))'
  const nested = 'local.get 0 ref.cast (ref 6) struct.get 6 0 struct.get 1 1'
  for (const [extra, ops, error] of [
    ['', [read, use], 'signature'],
    ['', [use, read], 'invalid'],
    [wrapper, [nested, use], 'signature'],
    [wrapper, [use, nested], 'invalid'],
    ['(type (sub final 0 (struct (field i32 i32 i32))))',
      ['local.get 0 ref.cast (ref 6) struct.get 6 2', use], 'signature'],
  ]) {
    const both = assemble(`(module ${pair(0)} ${pair(3)} ${extra}
      (func (export "both") (param anyref funcref) (result i32) ${ops.join(' ')} i32.add))`)
    assert.ok(WebAssembly.validate(both))
    assert.equal(recover(both, 'both'), error)
  }
}

function checkPrivateBytes(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The decoder retains its pending bytes when the caller reuses the source buffer.
  const stream = compile(`(import std/byte-array)
    (import std/text)
    (import std/utf8)
    (fn probe [(n i32/T)] i32/T
      (let/* [
        (d (utf8/decoder))
        (alias d)
        (head (byte-array/literal 65 240 159))
        (first (utf8/decode-chunk d head))
        (tail (byte-array/literal 152 (if (< n 0) 48 128)))]
        (do
          (byte-array/set head 1 32)
          (match first
            ((Ok prefix)
              (match (utf8/decode-chunk alias tail)
                ((Ok rest) (+ (text/code-unit-length prefix) (text/code-unit-at rest 1)))
                ((Err e) (- 0 (i64/low-bits (get e offset))))))
            (_ -7)))))`)
  const decoded = compile(recover(stream, 'probe'))
  for (const bytes of [stream, decoded, compile(recoverAll(decoded))]) {
    const api = load(bytes)
    assert.equal(api.probe(1), 0xde00 + 1)
    assert.equal(api.probe(-1), -1)
  }

  // Building the fixed Huffman table keeps the decoder inside the closed-module subset.
  const inflate = compile(`(import std/byte-array)
    (import std/deflate)
    (fn inflate [(limit i32/T)] i32/T
      (let data (byte-array/literal 75 76 74 78 28 69 196 33 0)
        (match (deflate/decode data limit)
          ((Ok bytes) (byte-array/get bytes 299))
          ((Err (OutputLimit)) -1)
          (_ -7))))`)
  for (const bytes of [inflate, compile(recoverAll(inflate)), compile(recover(inflate, 'inflate'))]) {
    const api = load(bytes)
    assert.equal(api.inflate(300), 99)
    assert.equal(api.inflate(299), -1)
  }

  // A gzip decoder accumulates chunks before joining them in member order.
  const gzip = compile(`(import std/byte-array)
    (import std/gzip)
    (fn unpack [(limit i32/T)] i32/T
      (let data (byte-array/literal
        31 139 8 0 0 0 0 0 2 255 75 76 2 0 109 72 131 158 2 0 0 0
        31 139 8 0 0 0 0 0 2 255 75 78 73 5 0 31 151 153 137 3 0 0 0)
        (match (gzip/decode data limit)
          ((Ok (:bytes 97 98 99 100 101)) 5)
          ((Err (OutputLimit)) -1)
          (_ -7))))`)
  const joined = compile(recover(gzip, 'unpack'))
  for (const bytes of [gzip, joined, compile(recoverAll(joined))]) {
    const api = load(bytes)
    assert.equal(api.unpack(5), 5)
    assert.equal(api.unpack(4), -1)
  }

  // A retained alias observes the replacement and the old array remains independent.
  const module = (extra = '') => assemble(`(module
    (type $bytes (array (mut i8)))
    (rec (type $box (sub (struct (field (mut (ref $bytes))))))
      (type $sub (sub final $box (struct (field (mut (ref $bytes))))))
      (type (func (param f64 i64))) (type (func (param f64 f64))))
    (func $make (param (ref $bytes)) (result (ref $box)) local.get 0 struct.new $sub)
    (func (export "probe") (result i32)
      (local (ref $bytes) (ref $box))
      i32.const 7 array.new_fixed $bytes 1 local.tee 0 call $make local.tee 1
      ref.cast (ref $sub) i32.const 255 array.new_fixed $bytes 1 struct.set $sub 0
      local.get 0 i32.const 0 i32.const 42 array.set $bytes
      local.get 1 struct.get $box 0 i32.const 0 array.get_u $bytes)
    ${extra})`)
  const raw = module()
  for (const bytes of [raw, compile(recoverAll(raw)), compile(recover(raw, 'probe'))]) {
    assert.equal(load(bytes).probe(), 255)
  }
  const shared = module(`(func (export "echo") (param (ref null $bytes)) (result (ref null $bytes)) local.get 0)
    (func (export "value") (result (ref $bytes)) i32.const 128 array.new_fixed $bytes 1)`)
  assert.ok(WebAssembly.validate(shared))
  assert.equal(load(compile(recover(shared, 'probe'))).probe(), 255)
  const input = load(shared).value()
  for (const bytes of [shared, compile(recoverAll(shared))]) {
    const api = load(bytes)
    assert.equal(api.echo(input), input)
    assert.equal(api.echo(null), null)
    assert.equal(api.probe(), 255)
  }
  const hidden = module('(func (export "unused") (param (ref null $box)))')
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'probe'), 'invalid')
}

function checkPrivateReferences(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The second character of the padding reads a new decoder phase through an alias.
  const stream = compile(`(import std/base64)
    (import std/byte-array)
    (fn probe [(n i32/T)] i32/T
      (let/* [
        (d (base64/decoder))
        (alias d)
        (first (base64/decode-chunk d "Zg="))]
        (match first
          ((Ok prefix)
            (match (base64/decode-chunk alias (if (< n 0) "!" "="))
              ((Ok data) (+ (byte-array/length prefix) (byte-array/get data 0)))
              ((Err e)
                (match (get e error)
                  ((InvalidPadding at) (- -1 (i64/low-bits at)))
                  (_ -8)))))
          (_ -7))))`)
  const source = recover(stream, 'probe')
  assert.match(source, /\(mut field\d+ R\d+\)/)
  const decoded = compile(source)
  for (const bytes of [stream, decoded, compile(recoverAll(decoded))]) {
    const api = load(bytes)
    assert.equal(api.probe(1), 102)
    assert.equal(api.probe(-1), -4)
  }

  // Equal-looking siblings stay distinct after the field is replaced.
  const module = (extra = '') => assemble(`(module
    (rec (type $phase (sub (struct (field i32))))
      (type $a (sub final $phase (struct (field i32))))
      (type $b (sub final $phase (struct (field i32))))
      (type (func (param f64 i64))) (type (func (param f64 f64))))
    (rec (type $cell (struct (field (mut (ref $phase))))) (type (func (param f64 f32))))
    (func $read (param (ref $cell)) (result (ref $phase)) local.get 0 struct.get $cell 0)
    (func (export "probe") (result i32)
      (local (ref $cell))
      i32.const 1 struct.new $a struct.new $cell local.tee 0 call $read ref.test (ref $b)
      local.get 0 i32.const 2 struct.new $b struct.set $cell 0
      local.get 0 call $read ref.test (ref $b) i32.add)
    ${extra})`)
  const raw = module()
  for (const bytes of [raw, compile(recoverAll(raw)), compile(recover(raw, 'probe'))]) {
    assert.equal(load(bytes).probe(), 1)
  }
  const hidden = module('(export "read" (func $read))')
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'probe'), 'invalid')
}

function checkPrivateStores(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const stream = compile(`(import std/byte-array)
    (import std/text)
    (import std/utf16)
    (fn probe [(n i32/T)] i32/T
      (let/* [
        (d (utf16/decoder (variant utf16/Order Little)))
        (alias d)
        (chunk (byte-array/literal 61 216 0))
        (tail (byte-array/literal (if (< n 0) 0 222)))]
        (match (utf16/decode-chunk d chunk)
          ((Ok first)
            (match (utf16/decode-chunk alias tail)
              ((Ok rest) (+ (text/code-unit-length first) (text/code-unit-length rest)))
              ((Err e) (- 0 (+ 1 (i64/low-bits (get e offset)))))))
          (_ -7))))`)
  const decoded = compile(recover(stream, 'probe'))
  for (const bytes of [stream, decoded, compile(recoverAll(decoded))]) {
    const api = load(bytes)
    assert.equal(api.probe(1), 2)
    assert.equal(api.probe(-1), -1)
  }

  // Write through a child alias from an equivalent group and read through the original parent.
  const group = name => `(rec (type $root${name} (sub (struct (field (mut i32)))))
    (type $row${name} (sub final $root${name} (struct (field (mut i32)) (field i32))))
    (type (func (param f64 i64))))`
  const module = (extra = '') => assemble(`(module ${group('A')} ${group('B')} ${extra}
    (func $make (param i32) (result (ref $rootA))
      local.get 0 i32.const 42 struct.new $rowA)
    (func $set (param (ref $rootB) i32)
      local.get 0 local.get 1 struct.set $rootB 0)
    (func (export "probe") (param i32) (result i32)
      (local (ref $rootA) (ref $rowB))
      local.get 0 call $make local.tee 1 ref.cast (ref $rowB) local.set 2
      local.get 2 local.get 0 i32.const 1 i32.add call $set
      local.get 1 struct.get $rootA 0))`)
  const raw = module()
  for (const bytes of [raw, compile(recover(raw, 'probe')), compile(recoverAll(raw))]) {
    const api = load(bytes)
    assert.equal(api.probe(41), 42)
    assert.equal(api.probe(2147483647), -2147483648)
  }
  const hidden = module('(export "write" (func $set))')
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'probe'), 'invalid')
}

function checkPrivateTags(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const original = compile(`(import std/byte-array)
    (import std/utf16)
    (fn first [(n i32/T)] i32/T
      (let order (if (< n 0) (variant utf16/Order Little) (variant utf16/Order Big))
        (match (utf16/encode-bytes "😀" order)
          ((Ok bytes) (byte-array/get bytes 0))
          (_ -1))))`)
  const source = recover(original, 'first')
  // The byte payload now keeps its structural group alongside the separate tag markers.
  assert.match(source, /:wasm\/structural/)
  assert.match(source, /\(fn\/type /)
  assert.doesNotMatch(source, /recovered-layout/)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = load(bytes)
    assert.equal(api.first(-1), 0x3d)
    assert.equal(api.first(1), 0xd8)
  }

  // The two case counts differ only in the high digit.
  const group = (name, digit) => `(rec (type $tag${name} (sub (struct (field i32))))
    (type $count${name} (func (result i32 ${digit}))) (type (func (param f64 i64))))`
  const module = (extra = '', after = '') => assemble(`(module
    ${group('A', 'i64')} ${group('B', 'i64')} ${group('C', 'f32')} ${extra}
    (func $make (result (ref $tagA)) i32.const 1 struct.new $tagA)
    (func (export "probe") (result i32)
      call $make ref.test (ref $tagC) i32.const 1 i32.shl
      call $make ref.test (ref $tagB) i32.add ${after}))`)
  const raw = module()
  assert.equal(load(raw).probe(), 1)
  assert.equal(load(compile(recoverAll(raw))).probe(), 1)
  const hidden = module('(func (export "unused") (param (ref null $countB)))')
  assert.ok(WebAssembly.validate(hidden))
  assert.equal(recover(hidden, 'probe'), 'invalid')
  const used = module('', 'ref.null $countB call_ref $countB drop drop')
  assert.ok(WebAssembly.validate(used))
  assert.equal(recover(used, 'probe'), 'signature')
}

function checkPrivateChunks(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The identity of this result type spans two compact markers.
  const original = compile(`(import std/byte-array)
    (import std/leb128)
    (fn read [(n i32/T)] i32/T
      (let data (leb128/encode-u32 n)
        (match (leb128/read-u32 data 0 (byte-array/length data))
          ((Ok item) (get item value))
          (_ -7))))`)
  const source = recover(original, 'read')
  assert.match(source, /\(namespace recovered-layout/)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = load(bytes)
    for (const n of [-2147483648, -1, 0, 127, 128, 2147483647]) assert.equal(api.read(n), n)
  }

  const group = (s, first, last) => `(rec (type $base${s} (sub (struct)))
    (type $row${s} (sub final $base${s} (struct)))
    (type $first${s} (func (param f64 ${first})))
    (type $last${s} (func (param f64 ${last}))))`
  const module = (extra = '', after = '', first = 'i64', last = 'f32') => assemble(`(module
    ${group('A', 'i64', 'f32')} ${group('B', first, last)} ${extra}
    (func $make (result (ref $baseA)) struct.new $rowA)
    (func (export "probe") (result i32) call $make ref.test (ref $rowB) ${after}))`)
  for (const [first, last, expected] of [['i64', 'f32', 1], ['f64', 'f32', 0], ['i64', 'f64', 0]]) {
    const bytes = module('', '', first, last)
    assert.equal(load(bytes).probe(), expected)
    assert.equal(load(compile(recoverAll(bytes))).probe(), expected)
  }
  for (const hidden of [
    '(func (export "unused") (param (ref null $firstB)))',
    '(func (export "unused") (result (ref null $lastB)) ref.null $lastB)',
    '(type (array (mut (ref null $firstB))))',
  ]) {
    const bytes = module(hidden)
    assert.ok(WebAssembly.validate(bytes))
    assert.equal(recover(bytes, 'probe'), 'invalid')
  }
  const used = module('', 'f64.const 0 i64.const 0 ref.null $firstB call_ref $firstB')
  assert.ok(WebAssembly.validate(used))
  assert.equal(recover(used, 'probe'), 'signature')
}

function checkPrivateCasts(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // Pooled strings use private globals whose arrays have writable storage.
  const original = compile(`(import std/path)
    (import std/text)
    (fn suffix [(n i32/T)] i32/T
      (match (path/extension (if (< n 0) "README" "archive.tar.gz"))
        ((Some s) (text/code-unit-length s)) (_ -1)))`)
  const source = recover(original, 'suffix')
  assert.match(source, /\(namespace recovered-layout/)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = load(bytes)
    assert.equal(api.suffix(-1), -1)
    assert.equal(api.suffix(0), 2)
  }

  // A text argument uses a standalone packed array while the option record stays private.
  const textInput = compile(`(import std/path)
    (import std/text)
    (fn suffix [(s text/T)] i32/T
      (match (path/extension s)
        ((Some value) (text/code-unit-length value)) (_ -1)))`)
  const names = load(compile('(fn bare [] text/T "README") (fn path [] text/T "a.🙂")'))
  const recovered = recover(textInput, 'suffix')
  assert.match(recovered, /\(namespace recovered-layout/)
  for (const bytes of [textInput, compile(recovered), compile(recoverAll(textInput))]) {
    const api = load(bytes)
    assert.equal(api.suffix(names.bare()), -1)
    assert.equal(api.suffix(names.path()), 2)
  }

  // Keep equivalent groups equal and distinguish both sibling positions and different markers.
  const group = (name, digit = 'i64', payload = '(ref $u)') => `(rec
    (type $base${name} (sub (struct)))
    (type $left${name} (sub final $base${name} (struct (field ${payload}))))
    (type $right${name} (sub final $base${name} (struct (field ${payload}))))
    (type $marker${name} (func (param f64 ${digit}))))`
  const module = (extra = '', after = '') => assemble(`(module (rec) (type $u (array (mut i16)))
    ${group('N', 'i64', 'i32')} ${group('A')} (rec) ${group('B')} ${group('C', 'f32')}
    ${extra}
    (func $scalar (result (ref $baseN)) i32.const 7 struct.new $leftN)
    (func (export "numeric") (result i32) call $scalar ref.cast (ref $leftN) struct.get $leftN 0)
    (func $make (param i32) (result (ref $baseA))
      local.get 0 if (result (ref $baseA))
        local.get 0 array.new_fixed $u 1 struct.new $leftA
      else local.get 0 array.new_fixed $u 1 struct.new $rightA end)
    (func (export "probe") (param i32) (result i32)
      local.get 0 call $make ref.test (ref $leftB)
      local.get 0 call $make ref.test (ref $leftC) i32.const 10 i32.mul i32.add ${after}))`)
  const mixed = module()
  const nullable = module('(import "host" "maybe" (func (param (ref null $u)) (result (ref null $u))))')
  assert.ok(WebAssembly.validate(nullable))
  assert.match(recover(nullable, 'probe'), /\(namespace recovered-layout/)
  const byteInput = module('(type $bytes (array (mut i8))) (import "host" "echo" (func (param (ref null $bytes)) (result (ref null $bytes))))')
  assert.ok(WebAssembly.validate(byteInput))
  assert.match(recover(byteInput, 'probe'), /\(namespace recovered-layout/)
  const numeric = recover(mixed, 'numeric')
  assert.match(numeric, /:wasm\/structural/)
  assert.doesNotMatch(numeric, /recovered-layout/)
  assert.equal(load(compile(numeric)).numeric(), 7)
  for (const input of [recover(mixed, 'probe'), recoverAll(mixed)]) {
    assert.match(input, /\(namespace recovered-layout/)
    assert.doesNotMatch(input, /:wasm\/structural|\(fn\/type |\(wasm\/rec /)
    const copy = compile(input)
    for (const bytes of [mixed, copy, compile(recoverAll(copy))]) {
      const api = load(bytes)
      assert.equal(api.probe(0), 0)
      assert.equal(api.probe(1), 1)
      if (api.numeric) assert.equal(api.numeric(), 7)
    }
  }

  for (const other of [
    '(import "host" "leak" (func (param eqref)))',
    '(func (export "leak") (result (ref $baseA)) i32.const 1 call $make)',
    '(global (export "leak") (ref null $baseA) ref.null $baseA)',
    '(table (export "leak") 1 eqref)',
    '(tag (export "leak") (param (ref $baseA)))',
    '(func (type $markerB))',
  ]) {
    const raw = module(other)
    assert.ok(WebAssembly.validate(raw))
    assert.equal(recover(raw, 'probe'), 'invalid')
  }
  const call = module('', 'f64.const 0 i64.const 0 ref.null $markerB call_ref $markerB')
  assert.ok(WebAssembly.validate(call))
  assert.equal(recover(call, 'probe'), 'signature')
}

// The branch names one root and the destination inherits from an equivalent declaration.
function checkListCasts(compile, recover, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The list roots differ only in their markers because both items use i32 storage.
  const original = compile(`(import std/list)
    (fn probe [(n i32/T)] i32/T
      (let/* [
        (tail (list/prepend n (list/empty)))
        (items (list/prepend 4 tail))
        (rest (list/tail items))]
        (if (or (ref/test (list/T bool/T) (eq/of-ref items)) (! (ref/same rest tail))) -7
          (match rest ((Link first _) first) (_ -8)))))`)
  const source = recover(original, 'probe')
  assert.doesNotMatch(source, /recovered-layout/)
  assert.equal(source.match(/:wasm\/structural/g)?.length, 6, source)
  assert.equal(source.match(/\(wasm\/rec /g)?.length, 2, source)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = load(bytes)
    for (const n of [-1, 0, 1, 42]) assert.equal(api.probe(n), n)
  }

  // A library conversion can retain list identities through two recoveries.
  const joined = compile(`(import std/list)
    (import std/array)
    (fn probe [(n i32/T)] i32/T
      (let/* [
        (left (list/prepend 3 (list/prepend n (list/empty))))
        (right (list/prepend 7 (list/empty)))
        (groups (list/prepend (list/reverse left) (list/prepend right (list/empty))))
        (items (list/concat groups))
        (out (array/of-list items))]
        (if (and (ref/same (list/drop items 2) right) (= (array/length out) 3)
          (= (array/get out 1) 3) (= (array/get out 2) 7))
          (array/get out 0) -7)))`)
  const converted = compile(recover(joined, 'probe'))
  for (const bytes of [joined, converted, compile(recoverAll(converted))]) {
    const api = load(bytes)
    for (const n of [-1, 0, 1, 42]) assert.equal(api.probe(n), n)
  }

  // The section directory is a private list with no callback escaping its scalar interface.
  const indices = compile(`(import std/wasm)
    (fn probe [(n i32/T)] i32/T
      (let bytes (byte-array/literal 0 97 115 109 1 0 0 0
        0 1 0 3 2 1 (if (< n 0) 128 n) 0 1 0)
        (match (wasm/function-type-indices bytes)
          ((Ok (:array index)) index)
          ((Err (Read (UnexpectedEnd at))) (- 0 at))
          (_ -7))))`)
  const indexed = compile(recover(indices, 'probe'))
  for (const bytes of [indices, indexed, compile(recoverAll(indexed))]) {
    const api = load(bytes)
    for (const n of [0, 1, 127]) assert.equal(api.probe(n), n)
    assert.equal(api.probe(-1), -15)
  }

  // Code ranges occupy mutable array elements with a private record type.
  const bodies = compile(`(import std/wasm)
    (fn probe [(n i32/T)] i32/T
      (let bytes (byte-array/literal 0 97 115 109 1 0 0 0 10 7 2 2 0 11 n 0 11)
        (match (wasm/code-bodies bytes)
          ((Ok (:array {offset first} {offset second length size})) (+ first (+ second size)))
          ((Err (Read (PayloadOutOfBounds at))) (- 0 at))
          ((Err (TrailingBytes at)) at)
          (_ -7))))`)
  const ranges = compile(recover(bodies, 'probe'))
  for (const bytes of [bodies, ranges, compile(recoverAll(ranges))]) {
    const api = load(bytes)
    assert.equal(api.probe(2), 29)
    assert.equal(api.probe(1), 16)
    assert.equal(api.probe(3), -15)
  }

  // Reading a directory page grows a vector of entries behind a writable field.
  const page = compile(`(import std/directory)
    (fn probe [(n i32/T)] i32/T
      (let bytes (byte-array/literal
        42 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 n 0 0 0 4 0 0 0 65 66)
        (match (directory/decode-page bytes 26 (i64/from-i32 0))
          ((Ok {entries (:array {kind (File)}) next (More cookie)})
            (if (i64/= cookie (i64/from-i32 42)) 42 -1))
          ((Ok {next (Grow need)}) need)
          ((Err (Malformed at)) (- -10 at))
          (_ -7))))`)
  const decoded = compile(recover(page, 'probe'))
  for (const bytes of [page, decoded, compile(recoverAll(decoded))]) {
    const api = load(bytes)
    assert.equal(api.probe(0), -10)
    assert.equal(api.probe(2), 42)
    assert.equal(api.probe(3), 27)
  }

  // An independent group can reuse the same parent and change just the marker.
  const group = (name, digit) => `(rec
    (type $key${name} (struct (field i32)))
    (type $node${name} (sub final $base (struct (field (ref $key${name})))))
    (type (func (param f64 ${digit}))))`
  const raw = assemble(`(module
    (rec (type $base (sub (struct))) (type (func (param f64 i64))))
    ${group('A', 'f32')} ${group('B', 'f32')} ${group('C', 'f64')}
    (func $make (param i32) (result (ref $base))
      local.get 0 struct.new $keyA struct.new $nodeA)
    (func (export "read") (param i32) (result i32)
      local.get 0 call $make ref.cast (ref $nodeB) struct.get $nodeA 0 struct.get $keyB 0)
    (func (export "other") (result i32)
      i32.const 1 call $make ref.test (ref $nodeC)))`)
  for (const bytes of [raw, compile(recoverAll(raw)), compile(recover(raw, 'read'))]) {
    const api = load(bytes)
    assert.equal(api.read(42), 42)
    if (api.other) assert.equal(api.other(), 0)
  }
}

function checkCastParents(compile, recover, recoverAll) {
  const original = assemble(`(module
    (type $parent (sub (struct)))
    (type $same (sub (struct)))
    (type $leaf (sub final $same (struct (field i32))))
    (type $items (sub (array i32)))
    (type $more (sub (array i32)))
    (type $lane (sub final $items (array i32)))
    (func (export "leaf") (result (ref $leaf)) i32.const 42 struct.new $leaf)
    (func (export "root") (result (ref $parent)) struct.new $parent)
    (func (export "lane") (result (ref $lane)) i32.const 7 i32.const 1 array.new $lane)
    (func (export "items") (result (ref $more)) i32.const 8 i32.const 1 array.new $more)
    (func (export "record") (param (ref null $parent)) (result i32)
      block (result (ref $leaf))
        local.get 0 br_on_cast 0 (ref null $parent) (ref $leaf)
        drop i32.const -1 return
      end struct.get $leaf 0)
    (func (export "array") (param (ref null $items)) (result i32)
      block (result (ref null $more))
        local.get 0 br_on_cast_fail 0 (ref null $more) (ref $lane)
        i32.const 0 array.get $lane return
      end ref.is_null))`)
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const full = [load(original), load(compile(recoverAll(original)))]
  const record = load(compile(recover(original, 'record')))
  const array = load(compile(recover(original, 'array')))
  for (const make of full) {
    for (const api of [...full, record]) {
      assert.equal(api.record(make.leaf()), 42)
      assert.equal(api.record(make.root()), -1)
      assert.equal(api.record(null), -1)
    }
    for (const api of [...full, array]) {
      assert.equal(api.array(make.lane()), 7)
      assert.equal(api.array(make.items()), 0)
      assert.equal(api.array(null), 1)
    }
  }
}

function checkPrivateNumericArrays(compile, recover, recoverAll) {
  // A bitset has an immutable field pointing at mutable words.
  const original = compile(`(import std/bitset)
    (fn count [(n i32/T)] i32/T
      (match (bitset/create 65)
        ((Some bits) (do (bitset/insert bits 32) (bitset/insert bits n) (bitset/count bits)))
        (_ -1)))`)
  const source = recover(original, 'count')
  assert.match(source, /\(namespace recovered-layout/)
  assert.match(source, /\(array\/T i32\/T\)/)
  const rebuilt = compile(source)
  for (const bytes of [original, rebuilt, compile(recoverAll(rebuilt))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    for (const n of [-1, 0, 31, 32, 33, 64, 65]) {
      assert.equal(api.count(n), n >= 0 && n < 65 && n !== 32 ? 2 : 1)
    }
  }

  // A separate writable counter keeps this layout private even with a standalone numeric array.
  const module = (extra, words = 'array.new_fixed $words 0') => assemble(`(module
    (type $words (array (mut i32)))
    (rec (type $root (sub (struct)))
      (type $node (sub final $root (struct (field (ref $words) (mut i32)))))
      (type (func (param f64 i64))))
    ${extra}
    (func $make (result (ref $root)) ${words} i32.const 0 struct.new $node)
    (func (export "size") (result i32)
      call $make ref.cast (ref $node) struct.get $node 0 array.len))`)
  assert.match(recover(module(''), 'size'), /\(namespace recovered-layout/)
  for (const raw of [
    module('(import "lib" "words" (func $in (result (ref $words))))', 'call $in'),
    module('(import "lib" "ignore" (func (param (ref $words))))'),
    module('(func (export "unused") (result eqref) call $make)'),
    module('(global (ref $words) array.new_fixed $words 0)'),
  ]) {
    assert.ok(WebAssembly.validate(raw))
    assert.equal(recover(raw, 'size'), 'invalid')
  }
}

function checkStructuralCycles(compile, recover, recoverAll) {
  const load = (bytes, lib) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {lib}).exports
  const types = `(type $step (func (param i32) (result i32)))
    (rec (type $left (struct (field (ref null $right) (ref $step))))
         (type $right (struct (field (ref null $left) (ref $step)))))`
  const original = assemble(`(module ${types}
    (func $inc (type $step) (param i32) (result i32) local.get 0 i32.const 1 i32.add)
    (elem declare func $inc)
    (func (export "left") (param (ref null $right)) (result (ref $left))
      local.get 0 ref.func $inc struct.new $left)
    (func (export "right") (param (ref null $left)) (result (ref $right))
      local.get 0 ref.func $inc struct.new $right)
    (func (export "next") (param eqref) (result (ref null $right))
      local.get 0 ref.cast (ref $left) struct.get $left 0)
    (func (export "apply") (param eqref i32) (result i32)
      local.get 1 local.get 0 ref.cast (ref $left) struct.get $left 1 call_ref $step))`)
  const rebuilt = compile(recoverAll(original))
  const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes => load(bytes))
  const selected = load(compile(recover(original, 'apply')))
  const client = layout => assemble(`(module ${layout}
    (import "lib" "left" (func (param (ref null $right)) (result (ref $left))))
    (export "left" (func 0)))`)
  const raw = client(types)
  const caller = compile(recover(raw, 'left'))
  for (const provider of versions) {
    const tail = provider.right(null)
    for (const bytes of [raw, caller]) {
      const head = load(bytes, provider).left(tail)
      for (const use of versions) {
        assert.equal(use.next(head), tail)
        assert.equal(use.next(provider.left(null)), null)
      }
      for (const use of [selected, ...versions]) {
        assert.equal(use.apply(head, 41), 42)
        assert.throws(() => use.apply(tail, 41), WebAssembly.RuntimeError)
      }
    }
    for (const changed of [
      types.replace('(ref null $right)', '(ref null $left)'),
      types.replace('(ref null $left)', '(ref $left)'),
      types.replace('(param i32)', '(param i64)'),
    ]) assert.throws(() => load(client(changed), provider), WebAssembly.LinkError)
  }
  const writable = types.replace('(ref null $left)', '(mut (ref null $left))')
  assert.equal(recover(client(writable), 'left'), 'signature')
}

function checkStructuralGroups(compile, recover, recoverAll) {
  const types = (parent = '$left', width = 'i16', sibling = 'anyref') => `(rec
      (type $left (sub (struct (field i8)))) (type $right (sub (struct (field i8))))
      (type (struct (field ${sibling}))))
    (rec (type $child (sub final ${parent} (struct (field i8)))) (type (struct (field ${width}))))`
  const original = assemble(`(module ${types()}
    (func (export "make") (param i32) (result (ref $child)) local.get 0 struct.new $child)
    (func (export "left") (param eqref) (result i32) local.get 0 ref.test (ref $left))
    (func (export "right") (param eqref) (result i32) local.get 0 ref.test (ref $right))
    (func (export "cast") (param eqref) (result (ref null $child)) local.get 0 ref.cast (ref null $child))
    (func (export "read") (param eqref) (result i32)
      local.get 0 ref.cast (ref $child) struct.get_s $child 0))`)
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const client = group => assemble(`(module ${group}
    (import "api" "make" (func (param i32) (result (ref $child)))))`)
  const expected = client(types())
  const changed = [client(types('$right')), client(types('$left', 'i8')), client(types('$left', 'i16', 'eqref'))]
  const selected = recover(original, 'read')
  assert.equal(selected.match(/:wasm\/structural/g)?.length, 5)
  const read = load(compile(selected)).read
  const rebuilt = compile(recoverAll(original))
  const copies = [load(original), load(rebuilt), load(compile(recoverAll(rebuilt)))]
  for (const api of copies) {
    load(expected, {api})
    for (const other of changed) assert.throws(() => load(other, {api}), WebAssembly.LinkError)
    const value = api.make(255)
    assert.equal(read(value), -1)
    for (const use of copies) {
      assert.equal(use.left(value), 1)
      assert.equal(use.right(value), 0)
      assert.equal(use.cast(null), null)
      assert.equal(use.cast(value), value)
      assert.equal(use.read(value), -1)
      assert.throws(() => use.read(null), WebAssembly.RuntimeError)
    }
  }
}

function checkAbstractArrays(compile, recover, recoverAll) {
  const types = `(rec (type $shape (struct (field i8))) (type $items (array eqref)))
    (type $root (sub (array anyref)))
    (type $child (sub final $root (array (ref eq))))`
  const producer = assemble(`(module ${types}
    (type $other (sub final $root (array eqref)))
    (func (export "make") (param i32) (result (ref $child))
      local.get 0 ref.i31 array.new_fixed $child 1)
    (func (export "other") (param i32) (result (ref $other))
      local.get 0 ref.i31 array.new_fixed $other 1)
    (func (export "shape") (result eqref) struct.new_default $shape)
    (func (export "items") (result eqref) ref.null eq array.new_fixed $items 1)
    (func (export "test") (param eqref) (result i32) local.get 0 ref.test (ref $shape))
    (func (export "read") (param eqref) (result eqref)
      local.get 0 ref.cast (ref $items) i32.const 0 array.get $items))`)
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const selected = recover(producer, 'test')
  assert.match(selected, /\(immutable-array\/T \(Nullable eq\/T\)\) :wasm\/structural/)
  const {test} = load(compile(selected))
  const providers = [load(producer), load(compile(recoverAll(producer)))]
  for (const p of providers) {
    assert.equal(test(p.shape()), 1)
    assert.equal(test(p.items()), 0)
    for (const q of providers) {
      assert.equal(q.read(p.items()), null)
      assert.throws(() => q.read(p.other(0)), WebAssembly.RuntimeError)
    }
  }
  const client = assemble(`(module ${types}
    (import "api" "make" (func $make (param i32) (result (ref $child))))
    (func (export "read") (param i32) (result anyref)
      local.get 0 call $make i32.const 0 array.get $root))`)
  for (const bytes of [client, compile(recover(client, 'read')), compile(recoverAll(client))]) {
    const module = new WebAssembly.Module(bytes)
    for (const api of providers) {
      const {read} = new WebAssembly.Instance(module, {api}).exports
      for (const i of [-1073741824, 0, 1073741823]) assert.equal(read(i), i)
      assert.throws(() => new WebAssembly.Instance(module, {api: {make: api.other}}), WebAssembly.LinkError)
    }
  }
}

function checkStructuralArrays(compile, recover, recoverAll) {
  const types = `(rec (type $shape (struct (field i8))) (type $root (sub (array i8))))
    (rec (type $left (sub final $root (array i8))) (type $right (sub final $root (array i8))))`
  const original = assemble(`(module ${types}
    (func (export "swap") (param i32) (result (ref $right)) local.get 0 array.new_fixed $right 1)
    (func (export "record") (result anyref) struct.new_default $shape)
    (func (export "make") (param i32) (result (ref $left)) local.get 0 array.new_fixed $left 1)
    (func (export "other") (result (ref $right)) i32.const 7 array.new_fixed $right 1)
    (func (export "matches") (param anyref) (result i32) local.get 0 ref.test (ref $root))
    (func (export "is-record") (param anyref) (result i32) local.get 0 ref.test (ref $shape))
    (func (export "cast") (param anyref) (result (ref null $left)) local.get 0 ref.cast (ref null $left))
    (func (export "read") (param anyref) (result i32)
      local.get 0 ref.cast (ref $left) i32.const 0 array.get_s $left))`)
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const selected = recover(original, 'read')
  assert.equal(selected.match(/:wasm\/structural/g)?.length, 4)
  const read = load(compile(selected)).read
  const rebuilt = compile(recoverAll(original))
  const copies = [load(original), load(rebuilt), load(compile(recoverAll(rebuilt)))]
  for (const make of copies) {
    const left = make.make(255), right = make.other(), record = make.record()
    assert.equal(read(left), -1)
    assert.throws(() => read(right), WebAssembly.RuntimeError)
    for (const use of copies) {
      assert.deepEqual([left, right, record, null].map(use.matches), [1, 1, 0, 0])
      assert.equal(use['is-record'](record), 1)
      assert.equal(use.cast(null), null)
      assert.equal(use.cast(left), left)
      assert.throws(() => use.cast(right), WebAssembly.RuntimeError)
      assert.equal(use.read(left), -1)
    }
  }
  const consumer = assemble(`(module ${types}
    (type $read (func (param (ref $left)) (result i32)))
    (import "api" "make" (func $make (param i32) (result (ref $left))))
    (func $read (type $read) local.get 0 i32.const 0 array.get_s $left)
    (table 1 funcref) (elem (i32.const 0) func $read)
    (func (export "run") (param i32) (result i32)
      local.get 0 call $make i32.const 0 call_indirect (type $read))
    (func (export "pair") (param i32) (result (ref $left) i32)
      local.get 0 call $make i32.const -1))`)
  const clientSource = recover(consumer, 'run')
  assert.equal(clientSource.match(/:wasm\/structural/g)?.length, 4)
  const complete = compile(recoverAll(consumer))
  for (const bytes of [consumer, compile(clientSource), complete, compile(recoverAll(complete))]) {
    const module = new WebAssembly.Module(bytes)
    for (const api of copies) {
      const {run, pair} = new WebAssembly.Instance(module, {api}).exports
      assert.equal(run(255), -1)
      if (pair) {
        const [value, tag] = pair(128)
        assert.equal(api.read(value), -128)
        assert.equal(tag, -1)
      }
      assert.throws(() => new WebAssembly.Instance(module, {api: {make: api.swap}}), WebAssembly.LinkError)
    }
  }

  // The direct result does not make a callback or another array with the same element type stable.
  for (const nested of ['(func (result (ref $a)))', '(array (ref $a))']) {
    const raw = assemble(`(module (type $a (sub (array i8))) (type $outer ${nested})
      (import "m" "read" (func $read (result (ref $a))))
      (import "m" "use" (func $use (param (ref null $outer))))
      (func (export "run") call $read drop ref.null $outer call $use))`)
    assert.ok(WebAssembly.validate(raw))
    assert.equal(recover(raw, 'run'), 'signature')
  }
  const write = assemble(`(module (type $a (sub (array i8)))
    (import "m" "read" (func $read (result (ref $a))))
    (func (export "run") call $read i32.const 0 i32.const 1 array.set $a))`)
  assert.equal(WebAssembly.validate(write), false)
  assert.equal(recover(write, 'run'), 'invalid')
}

function checkArrayGroups(compile, recover, recoverAll) {
  const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  // The two outer arrays have equal expanded name lengths.
  // Their nullable links occur at different depths and therefore sort by spelling.
  const types = (prefix, order = [0, 1, 2, 3]) => {
    const members = [
      '(type $a (array (mut (ref $node))))',
      '(type $b (array (mut (ref null $node))))',
      '(type $c (array (mut (ref null $a))))',
      '(type $d (array (mut (ref $b))))',
    ]
    return `(rec (type $node (struct (field (mut (ref null $c))) (field (mut (ref null $d)))))
      ${order.map(i => members[i]).join(' ')})`.replaceAll('$', '$' + prefix)
  }
  const binary = assemble(`(module
    ${types('')} ${types('copy')}
    (func (export "new") (result (ref $node)) struct.new_default $node)
    (func (export "full") (param (ref $node)) (result (ref $a))
      local.get 0 array.new_fixed $copya 1)
    (func (export "maybe") (result (ref $copyb))
      i32.const 1 array.new_default $b)
    (func (export "outer") (param (ref null $a)) (result (ref $copyc))
      local.get 0 array.new_fixed $c 1)
    (func (export "rows") (param (ref $b)) (result (ref $d))
      local.get 0 array.new_fixed $copyd 1)
    (func (export "attach") (param (ref $copynode) (ref $c) (ref $d))
      local.get 0 local.get 1 struct.set $node 0
      local.get 0 local.get 2 struct.set $copynode 1)
    (func (export "left") (param (ref $node)) (result (ref $copynode))
      local.get 0 struct.get $node 0 i32.const 0 array.get $copyc i32.const 0 array.get $a)
    (func (export "right") (param (ref $node)) (result (ref null $node))
      local.get 0 struct.get $copynode 1 i32.const 0 array.get $d i32.const 0 array.get $copyb)
    (func (export "put") (param (ref $copyb) (ref null $node))
      local.get 0 i32.const 0 local.get 1 array.set $b)
    (func (export "local") (result i32)
      struct.new_default $node array.new_fixed $copya 1 array.new_fixed $c 1
      i32.const 0 array.get $c array.len))`)
  assert.ok(WebAssembly.validate(binary))
  const selected = recover(binary, 'local')
  assert.equal((selected.match(/\(type\/alias\/private /g) ?? []).length, 4, selected)
  assert.equal(instance(compile(selected)).local(), 1)
  const source = recoverAll(binary)
  assert.equal((source.match(/\(type\/alias R\d+ /g) ?? []).length, 4, source)
  assert.equal((source.match(/\(struct R\d+ /g) ?? []).length, 1, source)
  const modules = [instance(binary), instance(compile(source))]
  const standalone = instance(compile(recover(binary, 'rows')))
  for (const make of modules) for (const use of modules) {
    const node = make.new()
    const full = use.full(node)
    const maybe = make.maybe()
    const outer = make.outer(full)
    const rows = use.rows(maybe)
    use.attach(node, outer, rows)
    assert.equal(make.left(node), node)
    assert.equal(make.right(node), null)
    use.put(maybe, node)
    assert.equal(make.right(node), node)
    make.attach(node, use.outer(null), standalone.rows(maybe))
    assert.throws(() => use.left(node), WebAssembly.RuntimeError)
    assert.equal(use.right(node), node)
    assert.throws(() => use.put(full, null), TypeError)
    assert.throws(() => use.attach(node, rows, outer), TypeError)
  }
  // Equal-width arrays with identical nullability follow their element positions, including when record numbers cross a decimal boundary.
  const byRecord = order => `(rec
    (type $left (struct (field (ref null $rightArray))))
    (type $right (struct (field (ref null $leftArray))))
    ${order.map(name => `(type $${name}Array (array (mut (ref null $${name}))))`).join(' ')})`
  const twins = assemble(`(module ${'(type (struct)) '.repeat(9)}
    ${byRecord(['left', 'right'])}
    (func (export "left") (result (ref $leftArray)) i32.const 1 array.new_default $leftArray)
    (func (export "right") (result (ref $rightArray)) i32.const 1 array.new_default $rightArray)
    (func (export "put") (param (ref $leftArray) (ref $rightArray))
      local.get 0 i32.const 0 local.get 1 struct.new $left array.set $leftArray)
    (func (export "read") (param (ref $leftArray)) (result (ref null $rightArray))
      local.get 0 i32.const 0 array.get $leftArray struct.get $left 0))`)
  assert.ok(WebAssembly.validate(twins))
  const a = instance(twins)
  const b = instance(compile(recoverAll(twins)))
  const left = a.left()
  const right = b.right()
  b.put(left, right)
  assert.equal(a.read(left), right)
  assert.throws(() => a.put(right, left), TypeError)

  for (const group of [
    byRecord(['right', 'left']),
    types('', [1, 0, 2, 3]), types('', [0, 1, 3, 2]), types('', [2, 0, 1, 3]),
    types('').replace('(ref null $node)', '(ref $node)'),
  ]) {
    const input = assemble(`(module ${group}
      (func (export "run") (result (ref 0)) struct.new_default 0))`)
    const consumer = new WebAssembly.Module(assemble(`(module ${group}
      (import "api" "run" (func $run (result (ref 0))))
      (func (export "empty") (result i32) call $run struct.get 0 0 ref.is_null))`))
    for (const api of [instance(input), instance(compile(recover(input, 'run')))]) {
      assert.equal(new WebAssembly.Instance(consumer, {api}).exports.empty(), 1, group)
    }
  }
}

function checkMixedGroups(compile, recover, recoverAll) {
  const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const group = (node, edges, nullable) => `(rec
    (type ${node} (struct (field (mut (ref null ${edges})))))
    (type ${edges} (array (mut (ref ${nullable ? 'null ' : ''}${node})))))`
  const providers = []
  for (const nullable of [false, true]) {
    const binary = assemble(`(module
      ${group('$node', '$edges', nullable)}
      ${group('$copy', '$links', nullable)}
      (func (export "new") (result (ref $node)) struct.new_default $node)
      (func (export "edges") (param (ref $copy)) (result (ref $links))
        local.get 0 i32.const 2 array.new $edges)
      (func (export "set") (param (ref $edges) (ref ${nullable ? 'null ' : ''}$copy))
        local.get 0 i32.const 1 local.get 1 array.set $links)
      (func (export "get") (param (ref $links)) (result (ref ${nullable ? 'null ' : ''}$node))
        local.get 0 i32.const 1 array.get $edges)
      (func (export "attach") (param (ref $node) (ref $edges))
        local.get 0 local.get 1 struct.set $copy 0)
      (func (export "read") (param (ref $copy)) (result (ref null $links))
        local.get 0 struct.get $node 0)
      (func (export "cycle") (result i32) (local (ref $edges)) (local (ref $node))
        struct.new_default $copy local.tee 1 i32.const 1 array.new $edges local.set 0
        local.get 1 local.get 0 struct.set $node 0
        local.get 1 struct.get $copy 0 i32.const 0 array.get $links local.get 1 ref.eq))`)
    assert.ok(WebAssembly.validate(binary))
    const selected = recover(binary, 'cycle')
    assert.equal((selected.match(/\(struct\/private /g) ?? []).length, 1, selected)
    assert.equal((selected.match(/\(type\/alias\/private /g) ?? []).length, 1, selected)
    assert.equal(instance(compile(selected)).cycle(), 1)
    const source = recoverAll(binary)
    assert.equal((source.match(/\(struct /g) ?? []).length, 1, source)
    assert.equal((source.match(/\(type\/alias /g) ?? []).length, 1, source)
    assert.doesNotMatch(source, /@[0-9]/)
    const modules = [instance(binary), instance(compile(source))]
    providers.push(modules)
    for (const producer of modules) for (const consumer of modules) {
      const node = producer.new()
      assert.equal(consumer.read(node), null)
      const edges = consumer.edges(node)
      producer.attach(node, edges)
      assert.equal(consumer.read(node), edges)
      assert.equal(producer.get(edges), node)
      const other = consumer.new()
      producer.set(edges, other)
      assert.equal(consumer.get(edges), other)
      if (nullable) {
        consumer.set(edges, null)
        assert.equal(producer.get(edges), null)
      } else assert.throws(() => consumer.set(edges, null), TypeError)
    }
  }
  for (const strict of providers[0]) for (const optional of providers[1]) {
    assert.throws(() => strict.read(optional.new()), TypeError)
    assert.throws(() => optional.get(strict.edges(strict.new())), TypeError)
  }

  const open = assemble(`(module
    (rec (type $node (sub (struct (field (ref null $edges)))))
         (type $edges (array (mut (ref $node)))))
    (func (export "new") (result (ref $node)) struct.new_default $node)
    (func (export "wrap") (param (ref $node)) (result (ref $edges))
      local.get 0 i32.const 1 array.new $edges)
    (func (export "get") (param (ref $edges)) (result (ref $node))
      local.get 0 i32.const 0 array.get $edges))`)
  const before = instance(open)
  const after = instance(compile(recoverAll(open)))
  for (const [a, b] of [[before, after], [after, before]]) {
    const item = a.new()
    assert.equal(a.get(b.wrap(item)), item)
  }

  // Start from the array member, crossing a decimal boundary among records.
  const larger = assemble(`(module
    ${'(type (struct)) '.repeat(9)}
    (rec (type $node (struct (field (ref null $edges))))
         (type $link (struct (field (ref $node))))
         (type $edges (array (mut (ref null $link)))))
    (func (export "empty") (result (ref $edges)) i32.const 1 array.new_default $edges)
    (func (export "node") (param (ref $edges)) (result (ref $node))
      local.get 0 struct.new $node)
    (func (export "put") (param (ref $edges) (ref $node))
      local.get 0 i32.const 0 local.get 1 struct.new $link array.set $edges)
    (func (export "read") (param (ref $node)) (result (ref $node))
      local.get 0 struct.get $node 0 i32.const 0 array.get $edges struct.get $link 0))`)
  assert.ok(WebAssembly.validate(larger))
  const empty = recover(larger, 'empty')
  assert.equal((empty.match(/\(struct /g) ?? []).length, 2, empty)
  const original = instance(larger)
  const recovered = instance(compile(recoverAll(larger)))
  const edges = instance(compile(empty)).empty()
  const node = original.node(edges)
  assert.throws(() => recovered.read(node), WebAssembly.RuntimeError)
  recovered.put(edges, node)
  assert.equal(original.read(node), node)
  const other = recovered.node(edges)
  original.put(edges, other)
  assert.equal(recovered.read(node), other)

  // A standalone record lacks the package identity required by these uses.
  for (const [body, error] of [
    ['(func (export "run") (param eqref) (result i32) local.get 0 ref.test (ref $a))', 'invalid'],
    ['(func (export "run") (param eqref) (result i32) local.get 0 ref.cast (ref $a) array.len)', 'invalid'],
    ['(import "m" "make" (func $make (result (ref $a)))) (func (export "run") call $make drop)', 'signature'],
    ['(func (export "run") (result (ref $a) i32) unreachable)', 'signature'],
    ['(func (export "run") (result i32 (ref null $a)) unreachable)', 'signature'],
  ]) {
    const unsupported = assemble(`(module ${group('$n', '$a', true)} ${body})`)
    assert.ok(WebAssembly.validate(unsupported))
    assert.equal(recover(unsupported, 'run'), error, body)
  }

  // A standalone array with the same element and mutability is distinct in Wasm.
  const separate = assemble(`(module ${group('$n', '$a', true)}
    (type $other (array (mut (ref null $n))))
    (func (export "member") (result (ref $a)) i32.const 1 array.new_default $a)
    (func (export "other") (result (ref $other)) i32.const 2 array.new_default $other)
    (func (export "length") (param (ref $other)) (result i32) local.get 0 array.len))`)
  const pair = [instance(separate), instance(compile(recoverAll(separate)))]
  for (const [make, use] of [pair, pair.toReversed()]) {
    assert.equal(use.length(make.other()), 2)
    assert.throws(() => use.length(make.member()), TypeError)
  }
}

function checkOpenRecordGroups(compile, recover, recoverAll) {
  // All four groups have identical fields, including the reference to the second member.
  const masks = [0, 1, 2, 3]
  const member = (fields, open) => open ? `(sub (struct ${fields}))` : `(struct ${fields})`
  const group = (name, mask) => `(rec
    (type $a${name} ${member(`(field (ref null $b${name}))`, mask & 1)})
    (type $b${name} ${member(`(field (ref null $a${name}))`, mask & 2)}))`
  const raw = assemble(`(module
    ${'(type (struct)) '.repeat(9)}
    ${masks.map(mask => group(mask, mask)).join('\n')}
    ${group('copy', 2)}
    ${masks.map(mask => `
      (func (export "make${mask}") (result (ref $a${mask})) struct.new_default $a${mask})
      (func (export "wrap${mask}") (param (ref $a${mask})) (result (ref $b${mask}))
        local.get 0 struct.new $b${mask})
      (func (export "get${mask}") (param (ref $b${mask})) (result (ref null $a${mask}))
        local.get 0 struct.get $b${mask} 0)`).join('\n')}
    (func (export "copy") (param (ref $acopy)) (result (ref $acopy)) local.get 0))`)
  const source = recoverAll(raw)
  assert.equal(source.match(/\(struct /g)?.length, 8, source)
  assert.equal(source.match(/:wasm\/open/g)?.length, 4, source)
  const rebuilt = compile(source)
  execFileSync('wasm-tools', ['validate'], {input: rebuilt})
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const original = load(raw)
  const restored = load(rebuilt)
  for (const [a, b] of [[original, restored], [restored, original]]) {
    assert.doesNotThrow(() => a.copy(b.make2()))
    for (const mask of masks) {
      const item = a['make' + mask]()
      const wrapped = b['wrap' + mask](item)
      assert.equal(a['get' + mask](wrapped), item)
      for (const other of masks) {
        if (other === mask) continue
        assert.throws(() => b['wrap' + other](item), TypeError)
        assert.throws(() => a['get' + other](wrapped), TypeError)
      }
    }
  }
  const selected = load(compile(recover(raw, 'wrap2')))
  const item = original.make2()
  assert.equal(original.get2(selected.wrap2(item)), item)
}

function checkRecordGroups(compile, recover, recoverAll) {
  checkOpenRecordGroups(compile, recover, recoverAll)
  // Lexicographic order must agree with Wasm member order at indices 9 and 10.
  const pair = (a, b) => `(rec
    (type ${a} (struct (field i32) (field (mut (ref null ${b})))))
    (type ${b} (struct (field (ref ${a})))))`
  const binary = assemble(`(module
    ${'(type (struct)) '.repeat(9)}
    ${pair('$a', '$b')} ${pair('$sameA', '$sameB')}
    (func (export "left") (param i32) (result (ref $a))
      local.get 0 ref.null $b struct.new $a)
    (func (export "right") (param (ref $sameA)) (result (ref $sameB))
      local.get 0 struct.new $b)
    (func (export "connect") (param (ref $a) (ref null $sameB))
      local.get 0 local.get 1 struct.set $sameA 1)
    (func (export "next") (param (ref $sameA)) (result (ref null $b))
      local.get 0 struct.get $a 1)
    (func (export "back") (param (ref $b)) (result (ref $sameA))
      local.get 0 struct.get $sameB 0)
    (func (export "read") (param (ref $sameB)) (result i32)
      local.get 0 struct.get $b 0 struct.get $a 0)
    (func (export "cycle") (result i32) (local (ref $sameA))
      struct.new_default $sameA local.tee 0 local.get 0 struct.new $b struct.set $a 1
      local.get 0 struct.get $sameA 1 struct.get $b 0 local.get 0 ref.eq))`)
  assert.ok(WebAssembly.validate(binary))
  const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const privateSource = recover(binary, 'cycle')
  assert.equal((privateSource.match(/\(struct\/private /g) ?? []).length, 2, privateSource)
  assert.equal(instance(compile(privateSource)).cycle(), 1)
  const one = recover(binary, 'left')
  assert.equal((one.match(/\(struct /g) ?? []).length, 2, one)
  const original = instance(binary)
  assert.equal(original.next(instance(compile(one)).left(5)), null)
  const source = recoverAll(binary)
  assert.equal((source.match(/\(struct /g) ?? []).length, 2, source)
  const modules = [original, instance(compile(source))]
  for (const producer of modules) {
    for (const consumer of modules) {
      const left = producer.left(42)
      const right = consumer.right(left)
      assert.equal(producer.back(right), left)
      assert.equal(producer.read(right), 42)
      consumer.connect(left, right)
      assert.equal(producer.next(left), right)
      producer.connect(left, null)
      assert.equal(consumer.next(left), null)
    }
  }

  // The first members match, but the second group changes field nullability.
  const different = assemble(`(module
    ${pair('$a', '$b')}
    (rec (type $x (struct (field i32) (field (mut (ref null $y)))))
         (type $y (struct (field (ref null $x)))))
    (func (export "new") (result (ref $a)) struct.new_default $a)
    (func (export "other") (result (ref $x)) struct.new_default $x)
    (func (export "read") (param (ref $x)) (result i32) local.get 0 struct.get $x 0))`)
  assert.ok(WebAssembly.validate(different))
  const distinct = recoverAll(different)
  assert.equal((distinct.match(/\(struct /g) ?? []).length, 4, distinct)
  const separate = instance(compile(distinct))
  assert.equal(separate.read(instance(different).other()), 0)
  assert.throws(() => separate.read(separate.new()), TypeError)

  // Equal-looking fields in different positions still have distinct identities.
  const ring = assemble(`(module
    (rec (type $a (struct (field (ref null $b))))
         (type $b (struct (field (ref null $c))))
         (type $c (struct (field (ref null $a)))))
    (func (export "a") (result (ref $a)) struct.new_default $a)
    (func (export "b") (param (ref $a)) (result (ref $b))
      local.get 0 struct.new $c struct.new $b)
    (func (export "read") (param (ref $b)) (result (ref null $a))
      local.get 0 struct.get $b 0 struct.get $c 0))`)
  assert.ok(WebAssembly.validate(ring))
  const generated = recoverAll(ring)
  assert.equal((generated.match(/\(struct /g) ?? []).length, 3, generated)
  const before = instance(ring)
  const after = instance(compile(generated))
  const a = before.a()
  assert.equal(before.read(after.b(a)), a)
  assert.equal(after.read(before.b(a)), a)
  assert.throws(() => after.read(a), TypeError)
}

function checkRecursiveRecords(compile, recover, recoverAll) {
  const original = assemble(`(module
    (type $node (struct (field i32) (field (mut (ref null $node)))))
    (rec (type $same (struct (field i32) (field (mut (ref null $same))))))
    (type $head (struct (field i32) (field (mut (ref null $node)))))
    (func (export "new") (param i32) (result (ref $node))
      local.get 0 ref.null $node struct.new $node)
    (func (export "next") (param (ref $same)) (result (ref null $same))
      local.get 0 struct.get $node 1)
    (func (export "link") (param (ref $node) (ref null $same))
      local.get 0 local.get 1 struct.set $same 1)
    (func (export "value") (param (ref null $same)) (result i32)
      local.get 0 struct.get $node 0)
    (func (export "head") (param (ref $node)) (result (ref $head))
      i32.const 0 local.get 0 struct.new $head)
    (func (export "first") (param (ref $head)) (result (ref null $node))
      local.get 0 struct.get $head 1)
    (func (export "loop") (result i32) (local (ref $same))
      struct.new_default $same local.tee 0 local.get 0 struct.set $node 1
      local.get 0 struct.get $same 1 local.get 0 ref.eq))`)
  assert.ok(WebAssembly.validate(original))
  const selected = recover(original, 'loop')
  assert.equal((selected.match(/\(struct\/private /g) ?? []).length, 1, selected)
  const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.equal(instance(compile(selected)).loop(), 1)
  const source = recoverAll(original)
  assert.equal((source.match(/\(struct /g) ?? []).length, 2, source)
  assert.doesNotMatch(source, /@self/)
  const modules = [instance(original), instance(compile(source))]
  for (const producer of modules) {
    assert.equal(producer.loop(), 1)
    for (const consumer of modules) {
      const a = producer.new(7)
      const b = consumer.new(42)
      assert.equal(consumer.next(a), null)
      assert.throws(() => consumer.value(null), WebAssembly.RuntimeError)
      consumer.link(a, b)
      assert.equal(producer.next(a), b)
      assert.equal(producer.value(consumer.next(a)), 42)
      producer.link(b, a)
      assert.equal(consumer.next(consumer.next(a)), a)
      producer.link(a, null)
      assert.equal(consumer.next(a), null)
      const head = producer.head(a)
      assert.equal(consumer.first(head), a)
      assert.throws(() => consumer.next(head), TypeError)
    }
  }
  // Required self links cannot be defaulted.
  // Their type is still usable through a nullable parameter, including in records with several links.
  const links = assemble(`(module
    (type $required (struct (field (ref $required)) (field (ref null $required))))
    (type $optional (struct (field (ref null $optional)) (field (ref null $optional))))
    (func (export "required") (param (ref null $required)) (result i32) local.get 0 ref.is_null)
    (func (export "empty") (result (ref $optional)) struct.new_default $optional)
    (func (export "right") (param (ref $optional)) (result (ref null $optional))
      local.get 0 struct.get $optional 1))`)
  assert.ok(WebAssembly.validate(links))
  const both = recoverAll(links)
  assert.equal((both.match(/\(struct /g) ?? []).length, 2, both)
  const rebuilt = instance(compile(both))
  assert.equal(rebuilt.required(null), 1)
  assert.equal(rebuilt.right(instance(links).empty()), null)
  assert.throws(() => rebuilt.required(rebuilt.empty()), TypeError)
  const invalidDefault = assemble(`(module (type (struct (field (ref 0))))
    (func (export "bad") (result i32) struct.new_default 0 ref.is_null))`)
  assert.equal(WebAssembly.validate(invalidDefault), false)
  assert.equal(recover(invalidDefault, 'bad'), 'invalid')
  const forward = assemble(`(module
    (type (struct (field (ref null 1)))) (type (struct))
    (func (export "bad") (result i32) struct.new_default 0 ref.is_null))`)
  assert.equal(WebAssembly.validate(forward), false)
  assert.equal(recover(forward, 'bad'), 'invalid')
}

export function checkNumericArrays(compile, {recover, recoverAll}) {
  const module = assemble(`(module
    (type $a (array (mut i32)))
    (type $b (array (mut i32)))
    (import "env" "tick" (func $tick (param i32) (result i32)))
    (func (export "length") (param i32) (result i32)
      i32.const 7 call $tick local.get 0 call $tick array.new $a array.len)
    (func (export "read") (param i32) (result i32)
      i32.const 42 i32.const 3 array.new $a local.get 0 array.get $b)
    (func (export "zero") (result i32) i32.const 1 array.new_default $a i32.const 0 array.get $a)
    (func (export "empty") (result i32) array.new_fixed $b 0 array.len)
    (func (export "same") (result i32) (local (ref null $a))
      array.new_fixed $b 0 local.tee 0 local.get 0 ref.eq)
    (func (export "distinct") (result i32) array.new_fixed $a 0 array.new_fixed $b 0 ref.eq)
    (func (export "erase") (result arrayref) i32.const 2 array.new_default $a)
    (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
      i32.const 4 call $tick i32.const 5 call $tick i32.const 6 call $tick
      array.new_fixed $b 3 local.tee 1 local.set 2
      local.get 2 i32.const 0 array.get $a
      local.get 1 i32.const 0 local.get 0 array.set $b
      local.get 2 i32.const 0 array.get $a i32.sub)
    (func (export "move") (param i32) (result i32) (local (ref $a))
      i32.const 1 i32.const 2 i32.const 3 i32.const 4 array.new_fixed $a 4 local.set 1
      local.get 1 i32.const 1 i32.const 9 i32.const 2 array.fill $b
      local.get 1 i32.const 1 local.get 1 i32.const 0 i32.const 3 array.copy $b $a
      local.get 1 local.get 0 array.get $a)
    (func (export "nil") (result i32) ref.null $b i32.const 0 array.get $b)
    (func (export "nullLength") (result i32) ref.null $a array.len)
    (func (export "badWrite") array.new_fixed $a 0 i32.const 0 i32.const 8 call $tick array.set $a)
    (func (export "badFill") array.new_fixed $a 0 i32.const 1 i32.const 4 i32.const 0 array.fill $a)
    (func (export "badCopy") array.new_fixed $a 0 i32.const 0 array.new_fixed $b 0 i32.const 0 i32.const 1 array.copy $a $b))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.equal((source.match(/\(type\/alias\/private /g) ?? []).length, 1)
  for (const binary of [module, compile(source)]) {
    const trace = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      env: {tick(x) { trace.push(x); return x }},
    }).exports
    for (const n of [0, 3]) {
      assert.equal(api.length(n), n)
      assert.deepEqual(trace.splice(0), [7, n])
    }
    assert.equal(api.read(2), 42)
    for (const i of [-1, 3]) assert.throws(() => api.read(i), WebAssembly.RuntimeError)
    assert.equal(api.zero(), 0)
    assert.equal(api.empty(), 0)
    assert.equal(api.same(), 1)
    assert.equal(api.distinct(), 0)
    assert.notEqual(api.erase(), null)
    assert.equal(api.edit(10), -6)
    assert.deepEqual(trace.splice(0), [4, 5, 6])
    assert.deepEqual([0, 1, 2, 3].map(api.move), [1, 1, 9, 9])
    for (const name of ['nil', 'nullLength', 'badWrite', 'badFill', 'badCopy']) {
      assert.throws(api[name], WebAssembly.RuntimeError, name)
    }
    assert.deepEqual(trace, [8])
  }
  const selected = recover(module, 'length')
  assert.doesNotMatch(selected, /ref\/cast/)
  assert.ok(WebAssembly.validate(compile(selected)))

  for (const [type, literal, projection, result, expected] of [
    ['i64', 'i64.const -7000000000', '', 'i64', -7000000000n],
    ['f32', 'f32.const -0', 'i32.reinterpret_f32', 'i32', -2147483648],
    ['f64', 'f64.const -nan:0x8123456789abc', 'i64.reinterpret_f64', 'i64', BigInt.asIntN(64, 0xfff8123456789abcn)],
    ['v128', 'v128.const i32x4 1 2 3 4', 'i32x4.extract_lane 2', 'i32', 3],
  ]) {
    const input = assemble(`(module (type $a (array (mut ${type})))
      (func (export "value") (result ${result}) (local (ref null $a))
        i32.const 1 array.new_default $a local.set 0
        local.get 0 i32.const 0 ${literal} array.set $a
        local.get 0 i32.const 0 array.get $a ${projection})
      (func (export "fixed") (result ${result})
        ${literal} array.new_fixed $a 1 i32.const 0 array.get $a ${projection})
      (func (export "repeat") (result ${result})
        ${literal} i32.const 2 array.new $a i32.const 1 array.get $a ${projection}))`)
    assert.ok(WebAssembly.validate(input))
    for (const bytes of [input, compile(recoverAll(input))]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (const name of ['value', 'fixed', 'repeat']) assert.equal(api[name](), expected, type)
    }
  }
  for (const body of [
    'i32.const 1 array.new_default 3 array.len',
    'i32.const 1 array.new_default 2 array.len',
    'i32.const 1 array.new_default 0 struct.get 0 0',
    'i64.const 0 i32.const 1 array.new 0 array.len',
    'i64.const 1 array.new_default 0 array.len',
    'i32.const 1 array.new_fixed 0 2 array.len',
    'array.new_fixed 0 4294967295 array.len',
    'array.new_fixed 1 0 i32.const 0 array.get 0',
    'array.new_fixed 0 0 i64.const 1 array.get 0',
    'array.new_fixed 0 0 i32.const 0 i64.const 1 array.set 0 i32.const 0',
    'array.new_fixed 0 0 i32.const 0 i64.const 1 i32.const 0 array.fill 0 i32.const 0',
    'array.new_fixed 0 0 i32.const 0 array.new_fixed 1 0 i32.const 0 i32.const 0 array.copy 0 1 i32.const 0',
  ]) {
    const invalid = assemble(`(module (type (array (mut i32))) (type (array (mut i64))) (type (struct))
      (func (export "bad") (result i32) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.match(recover(invalid, 'bad'), /^(invalid|missing operand)$/, body)
  }
  for (const edit of [
    'i32.const 0 i32.const 42 array.set $a',
    'i32.const 0 i32.const 42 i32.const 1 array.fill $a',
    'i32.const 0 local.get 0 i32.const 0 i32.const 1 array.copy $a $a',
    'i32.const 0 i32.const 0 i32.const 1 array.init_data $a 0',
  ]) {
    for (const width of [8, 16, 32]) {
      const invalid = assemble(`(module (type $a (array i${width})) (data "abcd")
        (func (export "bad") (param (ref $a)) local.get 0 ${edit}))`)
      assert.equal(WebAssembly.validate(invalid), false, edit)
      assert.equal(recover(invalid, 'bad'), 'invalid', edit)
    }
  }
  for (const type of ['(type (sub (array (mut exnref))))', '(type (sub (array (mut i32))))']) {
    const input = assemble(`(module ${type}
      (func (export "run") (result i32) i32.const 1 array.new_default 0 array.len))`)
    const source = recover(input, 'run')
    assert.match(source, /\(array\/type\/private /)
    const instance = new WebAssembly.Instance(new WebAssembly.Module(compile(source)))
    assert.equal(instance.exports.run(), 1)
  }
  const disconnected = assemble(`(module (rec (type (array (mut i32))) (type (struct)))
    (func (export "run") (result i32) i32.const 1 array.new_default 0 array.len))`)
  assert.ok(WebAssembly.validate(disconnected))
  const grouped = recover(disconnected, 'run')
  assert.match(grouped, /\(wasm\/rec /)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(grouped))).exports.run(), 1)
  const data = assemble(`(module
    (type $words (array (mut i32)))
    (type $vectors (array (mut v128)))
    (data "unused")
    (data $seed "xabcdefghijklmnop")
    (func (export "word") (param i32) (result i32)
      local.get 0 i32.const 1 array.new_data $words $seed i32.const 0 array.get $words)
    (func (export "vector") (param i32) (result i32)
      local.get 0 i32.const 1 array.new_data $vectors $seed i32.const 0 array.get $vectors
      i32x4.extract_lane 3)
    (func (export "init") (param i32 i32) (result i32) (local (ref $vectors))
      i32.const 2 array.new_default $vectors local.tee 2
      local.get 0 local.get 1 i32.const 1 array.init_data $vectors $seed
      local.get 2 i32.const 1 array.get $vectors i32x4.extract_lane 0)
    (func (export "empty") (param i32) (result i32)
      local.get 0 i32.const 0 array.new_data $words $seed array.len)
    (func (export "drop") data.drop $seed))`)
  assert.ok(WebAssembly.validate(data))
  const loaded = recoverAll(data)
  assert.match(loaded, /array\/from-data v128\/T seed/)
  assert.match(loaded, /array\/init-data seed/)
  for (const bytes of [data, compile(loaded)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.word(13), 0x706f6e6d)
    assert.equal(api.vector(1), 0x706f6e6d)
    assert.equal(api.init(1, 1), 0x64636261)
    assert.equal(api.init(0, 1), 0)
    assert.equal(api.empty(17), 0)
    assert.throws(() => api.empty(18), WebAssembly.RuntimeError)
    assert.throws(() => api.word(14), WebAssembly.RuntimeError)
    assert.throws(() => api.vector(2), WebAssembly.RuntimeError)
    assert.throws(() => api.init(2, 1), WebAssembly.RuntimeError)
    assert.throws(() => api.init(1, 2), WebAssembly.RuntimeError)
    api.drop()
    assert.equal(api.empty(0), 0)
    assert.throws(() => api.vector(0), WebAssembly.RuntimeError)
    assert.throws(() => api.init(0, 0), WebAssembly.RuntimeError)
  }
  for (const body of ['i32.const 0 i32.const 1 array.new_data 0 1 drop',
    'array.new_fixed 0 0 i32.const 0 i32.const 0 i32.const 1 array.init_data 0 1']) {
    const invalid = assemble(`(module (type (array (mut i32))) (data "abcd")
      (func (export "bad") ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'bad'), 'data index')
  }
}

export function checkByteArrays(compile, {recover, recoverAll}) {
  const module = assemble(`(module
    (type $a (array (mut i8)))
    (type $b (array (mut i8)))
    (type $words (array (mut i32)))
    (import "env" "tick" (func $tick (param i32) (result i32)))
    (data $seed "Dx!")
    (func (export "both") (param i32) (result i32 i32) (local (ref $a))
      local.get 0 i32.const 1 array.new $a local.tee 1 i32.const 0 array.get_s $a
      local.get 1 i32.const 0 array.get_u $b)
    (func (export "fixed") (param i32) (result i32)
      i32.const 511 call $tick i32.const -128 call $tick i32.const 256 call $tick
      array.new_fixed $a 3 local.get 0 array.get_u $b)
    (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
      i32.const 4 array.new_default $a local.tee 1 local.set 2
      local.get 1 i32.const 0 i32.const 257 array.set $b
      local.get 2 i32.const 1 i32.const -2 i32.const 2 array.fill $a
      local.get 1 i32.const 1 local.get 2 i32.const 0 i32.const 3 array.copy $a $b
      local.get 2 local.get 0 array.get_u $b)
    (func (export "readBefore") (result i32) (local (ref $b))
      i32.const 255 array.new_fixed $a 1 local.tee 0 i32.const 0 array.get_s $a
      local.get 0 i32.const 0 i32.const 3 array.set $b)
    (func (export "data") (param i32) (result i32) (local (ref $a))
      i32.const 1 i32.const 2 array.new_data $a $seed local.tee 1
      i32.const 1 i32.const 0 i32.const 1 array.init_data $b $seed
      local.get 1 local.get 0 array.get_u $a)
    (func (export "length") (result i32) array.new_fixed $b 0 array.len)
    (func (export "word") (result i32) i32.const 511 array.new_fixed $words 1 i32.const 0 array.get $words)
    (func (export "different") (result i32) array.new_fixed $a 0 array.new_fixed $b 0 ref.eq)
    (func (export "same") (result i32) (local (ref null $b))
      array.new_fixed $a 0 local.tee 0 local.get 0 ref.eq)
    (func (export "missing") (result i32) ref.null $b i32.const 0 array.get_s $b)
    (func (export "bad") array.new_fixed $a 0 i32.const 0 array.get_u $a drop))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.equal((source.match(/\(type\/alias\/private \w+ byte-array\/T\)/g) ?? []).length, 1)
  assert.match(source, /byte-array\/literal/)
  assert.match(source, /byte-array\/length/)
  assert.match(source, /byte-array\/get-signed/)
  const selected = compile(recover(module, 'length'))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(selected)).exports.length(), 0)
  for (const bytes of [module, compile(source)]) {
    const trace = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      env: {tick(x) { trace.push(x); return x }},
    }).exports
    for (let value = -256; value < 512; value++) {
      assert.deepEqual(api.both(value), [value << 24 >> 24, value & 255])
    }
    for (const [i, n] of [255, 128, 0].entries()) {
      assert.equal(api.fixed(i), n)
      assert.deepEqual(trace.splice(0), [511, -128, 256])
    }
    assert.deepEqual([0, 1, 2, 3].map(api.edit), [1, 1, 254, 254])
    assert.equal(api.readBefore(), -1)
    assert.deepEqual([0, 1].map(api.data), [120, 68])
    assert.equal(api.length(), 0)
    assert.equal(api.word(), 511)
    assert.equal(api.different(), 0)
    assert.equal(api.same(), 1)
    assert.throws(api.missing, WebAssembly.RuntimeError)
    assert.throws(api.bad, WebAssembly.RuntimeError)
  }
  for (const body of [
    'array.new_fixed 0 0 i32.const 0 array.get 0',
    'array.new_fixed 1 0 i32.const 0 array.get_s 1',
    'array.new_fixed 1 0 i32.const 0 array.get_u 1',
    'array.new_fixed 0 0 i32.const 0 array.get 1',
    'array.new_fixed 0 0 i32.const 0 array.new_fixed 1 0 i32.const 0 i32.const 0 array.copy 0 1 i32.const 0',
    'array.new_fixed 2 0 i32.const 0 array.get 2',
    'array.new_fixed 0 0 i32.const 0 array.new_fixed 3 0 i32.const 0 i32.const 0 array.copy 0 3 i32.const 0',
    'array.new_fixed 2 0 i32.const 0 array.new_fixed 0 0 i32.const 0 i32.const 0 array.copy 2 0 i32.const 0',
    'i64.const 1 array.new_fixed 0 1 array.len',
  ]) {
    const invalid = assemble(`(module (type (array (mut i8))) (type (array (mut i32))) (type (array (mut i16))) (type (array i16))
      (func (export "bad") (result i32) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }
}

export function checkFunctionArrays(compile, {recover, recoverAll}) {
  const module = assemble(`(module
    (type $maybe (array (mut funcref)))
    (type $full (array (mut (ref func))))
    (func $one (result i32) i32.const 1)
    (func $two (result i32) i32.const 2)
    (elem $fullList func $one $two)
    (elem $mixed funcref (ref.null func) (ref.func $one))
    (elem $present funcref (ref.func $two))
    (func (export "get") (param i32) (result funcref)
      i32.const 0 i32.const 2 array.new_elem $maybe $mixed local.get 0 array.get $maybe)
    (func (export "widen") (result funcref)
      i32.const 1 i32.const 1 array.new_elem $maybe $fullList i32.const 0 array.get $maybe)
    (func (export "copy") (result funcref) (local (ref $maybe))
      i32.const 2 array.new_default $maybe local.tee 0 i32.const 0
      i32.const 0 i32.const 2 array.new_elem $full $fullList i32.const 0 i32.const 2 array.copy $maybe $full
      local.get 0 i32.const 0 array.get $maybe)
    (func (export "init") (result funcref) (local (ref $maybe))
      ref.null func i32.const 1 array.new $maybe local.tee 0
      i32.const 0 i32.const 0 i32.const 1 array.init_elem $maybe $present
      local.get 0 i32.const 0 array.get $maybe)
    (func (export "fixed") (result (ref func))
      ref.func $two ref.func $one array.new_fixed $full 2 i32.const 0 array.get $full)
    (func (export "set") (param funcref) (result funcref) (local (ref $maybe))
      i32.const 2 array.new_default $maybe local.tee 1 i32.const 0 local.get 0 array.set $maybe
      local.get 1 i32.const 0 array.get $maybe)
    (func (export "empty") (result i32) i32.const 0 i32.const 0 array.new_elem $maybe $mixed array.len)
    (func (export "drop") elem.drop $mixed elem.drop $present))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.match(source, /array\/from-elements funcref fullList/)
  assert.match(source, /passive-elements present funcref/)
  for (const bytes of [module, compile(source)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.get(0), null)
    assert.equal(api.get(1)(), 1)
    assert.equal(api.widen()(), 2)
    assert.equal(api.copy(), api.get(1))
    assert.equal(api.init(), api.widen())
    assert.equal(api.fixed(), api.widen())
    assert.equal(api.set(api.get(1)), api.get(1))
    assert.equal(api.set(null), null)
    assert.throws(() => api.get(2), WebAssembly.RuntimeError)
    api.drop()
    assert.equal(api.empty(), 0)
    assert.throws(() => api.get(0), WebAssembly.RuntimeError)
    assert.throws(api.init, WebAssembly.RuntimeError)
    assert.equal(api.copy()(), 1)
  }
  const selected = compile(recover(module, 'widen'))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(selected)).exports.widen()(), 2)
  for (const [body, expected = 'invalid'] of [
    ['i32.const 0 array.new_default 1 drop'],
    ['ref.null func array.new_fixed 1 1 drop'],
    ['i32.const 0 i32.const 0 array.new_elem 1 0 drop'],
    ['i32.const 0 i32.const 0 array.new_elem 2 0 drop'],
    ['i32.const 0 i32.const 0 array.new_elem 0 1 drop', '1'],
    ['i32.const 0 i32.const 0 array.new_data 0 0 drop'],
    ['array.new_fixed 1 0 i32.const 0 i32.const 0 i32.const 0 array.init_elem 1 0'],
    ['array.new_fixed 1 0 i32.const 0 array.new_fixed 0 0 i32.const 0 i32.const 0 array.copy 1 0'],
  ]) {
    const invalid = assemble(`(module (type (array (mut funcref))) (type (array (mut (ref func))))
      (type (array (mut i32))) (elem funcref (ref.null func)) (data "")
      (func (export "bad") ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), expected, body)
  }
}

export function checkTypedArrays(compile, {recover, recoverAll}) {
  const module = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (type $same (func (param i32) (result i32)))
    (type $full (array (mut (ref $step))))
    (type $maybe (array (mut (ref null $same))))
    (type $erased (array (mut funcref)))
    (import "env" "inc" (func $inc (type $step)))
    (func $neg (type $same) i32.const 0 local.get 0 i32.sub)
    (elem $entries (ref $step) (ref.func $inc) (ref.func $neg))
    (elem $options (ref null $same) (ref.func $neg) (ref.null $step) (ref.func $inc))
    (elem $empty (ref null $step))
    (func (export "apply") (param i32 i32) (result i32)
      local.get 1 i32.const 0 i32.const 3 array.new_elem $maybe $options
      local.get 0 array.get $maybe call_ref $step)
    (func (export "init") (param i32) (result i32) (local (ref $maybe))
      i32.const 2 array.new_default $maybe local.tee 1
      i32.const 0 i32.const 0 i32.const 2 array.init_elem $maybe $entries
      i32.const 41 local.get 1 local.get 0 array.get $maybe call_ref $same)
    (func (export "copy") (result i32) (local (ref $maybe))
      ref.null $step i32.const 1 array.new $maybe local.tee 0 i32.const 0
      ref.func $inc array.new_fixed $full 1 i32.const 0 i32.const 1 array.copy $maybe $full
      i32.const 20 local.get 0 i32.const 0 array.get $maybe call_ref $step)
    (func (export "erased") (result funcref)
      i32.const 0 i32.const 2 array.new_elem $erased $entries i32.const 1 array.get $erased)
    (func (export "widen") (result i32)
      i32.const 10 i32.const 0 i32.const 1 array.new_elem $maybe $entries i32.const 0 array.get $maybe call_ref $step)
    (func (export "empty") (result i32)
      i32.const 0 i32.const 0 array.new_elem $maybe $empty array.len)
    (func (export "drop") elem.drop $options))`)
  assert.ok(WebAssembly.validate(module))
  const source = recoverAll(module)
  assert.match(source, /passive-elements empty \(Nullable \(FnRef i32\/T i32\/T\)\) \[\]/)
  assert.match(source, /ref\/null \(FnRef i32\/T i32\/T\)/)
  const selected = compile(recover(module, 'apply'))
  for (const bytes of [module, compile(source), selected]) {
    const trace = []
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      env: {inc(x) { trace.push(x); return x + 1 }},
    }).exports
    assert.equal(api.apply(0, 19), -19)
    assert.throws(() => api.apply(1, 19), WebAssembly.RuntimeError)
    assert.throws(() => api.apply(3, 19), WebAssembly.RuntimeError)
    assert.equal(api.apply(2, 19), 20)
    assert.deepEqual(trace, [19])
    if (bytes === selected) continue
    assert.equal(api.empty(), 0)
    assert.equal(api.init(0), 42)
    assert.equal(api.init(1), -41)
    assert.equal(api.copy(), 21)
    assert.equal(api.erased()(6), -6)
    assert.equal(api.widen(), 11)
    api.drop()
    assert.throws(() => api.apply(0, 3), WebAssembly.RuntimeError)
    assert.equal(api.init(0), 42)
  }
  for (const sig of ['(param i64) (result i32)', '(param i32) (result i64)']) {
    for (const [entry, body, expected = 'invalid'] of [
      ['(ref $other)', 'i32.const 0 i32.const 0 array.new_elem $dst 0 drop'],
      ['(ref $other)', 'array.new_fixed $dst 0 i32.const 0 i32.const 0 i32.const 0 array.init_elem $dst 0'],
      ['(ref $other)', 'array.new_fixed $dst 0 i32.const 0 array.new_fixed $src 0 i32.const 0 i32.const 0 array.copy $dst $src'],
      ['(ref null $step) (ref.null $other)', 'elem.drop 0', '0'],
      ['(ref $step) (ref.func $wrong)', 'elem.drop 0', '0'],
      ['(ref null $step)', 'i32.const 0 i32.const 0 array.new_elem $full 0 drop'],
      ['(ref $step)', 'ref.null $other array.new_fixed $dst 1 drop'],
      ['(ref $step)', 'i32.const 0 array.new_default $full drop'],
    ]) {
      const invalid = assemble(`(module
        (type $step (func (param i32) (result i32))) (type $other (func ${sig}))
        (type $dst (array (mut (ref null $step)))) (type $src (array (mut (ref $other))))
        (type $full (array (mut (ref $step))))
        (func $wrong (type $other) unreachable)
        (elem ${entry}) (func (export "bad") ${body}))`)
      assert.equal(WebAssembly.validate(invalid), false, body)
      assert.equal(recover(invalid, 'bad'), expected, body)
    }
  }
}

function checkSelfArrays(compile, recover, recoverAll) {
  const tree = '(type $tree (array (mut (ref null $tree))))'
  // The outer array has the same slot type but its reference leaves the recursion group.
  const types = `${tree} (type $outer (array (mut (ref null $tree))))`
  const producer = assemble(`(module ${types}
    (type $same (array (mut (ref null $same))))
    (func (export "make") (param i32) (result (ref $tree))
      local.get 0 array.new_default $same)
    (func (export "put") (param (ref $same) (ref null $tree))
      local.get 0 i32.const 0 local.get 1 array.set $tree)
    (func (export "head") (param (ref $tree)) (result (ref null $same))
      local.get 0 i32.const 0 array.get $same)
    (func (export "repeat") (param (ref $tree)) (result (ref $tree))
      local.get 0 i32.const 2 array.new $tree)
    (func (export "pair") (param (ref $tree)) (result (ref $tree))
      ref.null $tree local.get 0 array.new_fixed $tree 2)
    (func (export "second") (param (ref $tree)) (result (ref null $tree))
      local.get 0 i32.const 1 array.get $tree)
    (func (export "outer") (param i32) (result (ref $outer))
      local.get 0 array.new_default $outer))`)
  const client = new WebAssembly.Module(assemble(`(module
    (type (array i32)) ${tree}
    (import "lib" "make" (func $make (param i32) (result (ref $tree))))
    (import "lib" "put" (func $put (param (ref $tree) (ref null $tree))))
    (import "lib" "head" (func $head (param (ref $tree)) (result (ref null $tree))))
    (func (export "cycle") (result i32) (local (ref $tree))
      i32.const 1 call $make local.tee 0 local.get 0 call $put
      local.get 0 call $head local.get 0 ref.eq))`))
  const instance = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const source = recoverAll(producer)
  assert.match(source, /\(type\/alias tree recursive-array\/T\)/)
  assert.match(source, /\(type\/alias outer \(array\/T \(Nullable tree\)\)\)/)
  const selected = Object.fromEntries(['make', 'put', 'head'].map(name =>
    [name, instance(compile(recover(producer, name)))[name]]))
  for (const lib of [instance(producer), instance(compile(source)), selected]) {
    assert.equal(new WebAssembly.Instance(client, {lib}).exports.cycle(), 1)
    const root = lib.make(1)
    const child = lib.make(1)
    assert.equal(lib.head(root), null)
    lib.put(root, child)
    assert.equal(lib.head(root), child)
    lib.put(child, root)
    assert.equal(lib.head(lib.head(root)), root)
    lib.put(root, null)
    assert.equal(lib.head(root), null)
    assert.throws(() => lib.head(lib.make(0)), WebAssembly.RuntimeError)
    if (lib === selected) continue
    const repeated = lib.repeat(child)
    assert.equal(lib.head(repeated), child)
    assert.equal(lib.second(repeated), child)
    const pair = lib.pair(root)
    assert.equal(lib.head(pair), null)
    assert.equal(lib.second(pair), root)
    assert.throws(() => new WebAssembly.Instance(client, {lib: {...lib, make: lib.outer}}), WebAssembly.LinkError)
  }
  for (const body of [
    'local.get 0 i32.const 0 local.get 1 array.set $tree',
    'local.get 1 i32.const 0 array.get $tree drop',
    'local.get 1 array.new_fixed $tree 1 drop',
  ]) {
    const invalid = assemble(`(module ${types}
      (func (export "bad") (param (ref $tree) (ref $outer)) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }
  // Empty allocations and zero-length transfers still need valid slot types.
  for (const [slot, bodies] of [
    ['(ref null $a)', [
      'local.get 0 i32.const 0 ref.null $a array.set $a',
      'local.get 0 i32.const 0 ref.null $a i32.const 0 array.fill $a',
    ]],
    ['(ref $a)', [
      'i32.const 0 array.new_default $a drop',
      'local.get 0 i32.const 0 local.get 0 i32.const 0 i32.const 0 array.copy $a $a',
    ]],
    ['(mut (ref $a))', [
      'i32.const 0 array.new_default $a drop',
      'ref.null $a array.new_fixed $a 1 drop',
      'ref.null $a i32.const 0 array.new $a drop',
      'local.get 0 i32.const 0 ref.null $a array.set $a',
    ]],
  ]) {
    for (const body of bodies) {
      const invalid = assemble(`(module (type $a (array ${slot}))
        (func (export "bad") (param (ref $a)) ${body}))`)
      assert.equal(WebAssembly.validate(invalid), false, body)
      assert.equal(recover(invalid, 'bad'), 'invalid', body)
    }
  }
}

export function checkArrayBoundary(compile, {recover, recoverAll}) {
  checkArrayNames(compile, recover, recoverAll)
  checkSelfArrays(compile, recover, recoverAll)
  const producer = assemble(`(module
    (type $words (array (mut i32)))
    (type $buf (array (mut i8)))
    (type $more (array (mut i32)))
    (func (export "make") (param i32) (result (ref $buf) (ref $words))
      local.get 0 array.new_fixed $buf 1 local.get 0 array.new_fixed $words 1)
    (func (export "swap") (param (ref $buf) (ref $words)) (result (ref $more) (ref $buf))
      local.get 1 local.get 0)
    (func (export "reset") (param (ref null $buf)) (result (ref null $buf))
      local.get 0)
    (func (export "clear") (result (ref null $words)) ref.null $more))`)
  const consumer = assemble(`(module
    (type $buf (array (mut i8)))
    (type $words (array (mut i32)))
    (import "p" "make" (func $make (param i32) (result (ref $buf) (ref $words))))
    (import "p" "swap" (func $swap (param (ref $buf) (ref $words)) (result (ref $words) (ref $buf))))
    (import "p" "reset" (func $reset (param (ref null $buf)) (result (ref null $buf))))
    (import "p" "clear" (func $clear (result (ref null $words))))
    (export "again" (func $reset))
    (func (export "sum") (param i32) (result i32) (local (ref $buf))
      local.get 0 call $make call $swap local.set 1
      i32.const 0 array.get $words
      local.get 1 call $reset i32.const 0 array.get_u $buf i32.add)
    (func (export "read") (param (ref null $words)) (result i32)
      local.get 0 i32.const 0 array.get $words)
    (func (export "set") (param (ref $words) i32)
      local.get 0 i32.const 0 local.get 1 array.set $words)
    (func (export "isBuf") (param eqref) (result i32) local.get 0 ref.test (ref $buf))
    (func (export "maybeBuf") (param eqref) (result (ref null $buf)) local.get 0 ref.cast (ref null $buf))
    (func (export "fromBuf") (param (ref $buf)) (result i32) local.get 0 ref.test (ref $words))
    (func (export "checked") (param eqref) (result i32)
      local.get 0 ref.cast (ref $words) i32.const 0 array.get $words)
    (func (export "branch") (param eqref) (result i32)
      block (result (ref $buf))
        local.get 0 br_on_cast 0 (ref null eq) (ref $buf) drop i32.const -1 return
      end i32.const 0 array.get_u $buf)
    (func (export "nil") (result i32) call $clear ref.is_null))`)
  for (const bytes of [producer, consumer]) assert.ok(WebAssembly.validate(bytes))
  const recoveredProducer = compile(recoverAll(producer))
  const recoveredConsumer = compile(recoverAll(consumer))
  const reexport = new WebAssembly.Module(compile(recover(consumer, 'again')))
  for (const provider of [producer, recoveredProducer]) {
    const p = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    const [buf, words] = p.make(511)
    assert.equal(new WebAssembly.Instance(reexport, {p}).exports.again(buf), buf)
    for (const client of [consumer, recoveredConsumer]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(client), {p}).exports
      assert.equal(api.sum(511), 766)
      assert.equal(api.isBuf(buf), 1)
      assert.equal(api.isBuf(words), 0)
      assert.equal(api.isBuf(null), 0)
      assert.equal(api.fromBuf(buf), 0)
      assert.equal(api.branch(buf), 255)
      assert.equal(api.branch(words), -1)
      assert.equal(api.branch(null), -1)
      assert.equal(api.maybeBuf(buf), buf)
      assert.equal(api.maybeBuf(null), null)
      assert.throws(() => api.maybeBuf(words), WebAssembly.RuntimeError)
      assert.throws(() => api.checked(buf), WebAssembly.RuntimeError)
      assert.throws(() => api.checked(null), WebAssembly.RuntimeError)
      assert.equal(api.nil(), 1)
      assert.equal(api.again(null), null)
      assert.equal(api.again(buf), buf)
      assert.throws(() => api.read(null), WebAssembly.RuntimeError)
      assert.throws(() => api.read(buf), TypeError)
      api.set(words, 81)
      assert.equal(api.read(p.swap(buf, words)[0]), 81)
      api.set(words, -7)
      assert.equal(api.read(words), -7)
      assert.equal(api.checked(words), -7)
    }
  }
  // Isolate each result mismatch.
  // Parameter types must agree at link time.
  for (const [first, second] of [['i16', 'i32'], ['i8', 'i64']]) {
    const bad = assemble(`(module
      (type $a (array (mut ${first}))) (type $b (array (mut ${second})))
      (func (export "make") (param i32) (result (ref $a) (ref $b)) unreachable))`)
    const {make} = new WebAssembly.Instance(new WebAssembly.Module(bad)).exports
    const p = new WebAssembly.Instance(new WebAssembly.Module(recoveredProducer)).exports
    for (const client of [consumer, recoveredConsumer]) {
      const module = new WebAssembly.Module(client)
      assert.throws(() => new WebAssembly.Instance(module, {p: {...p, make}}), WebAssembly.LinkError)
    }
  }

  const hooks = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (type $hooks (array (mut (ref null $step))))
    (func $double (type $step) local.get 0 i32.const 2 i32.mul)
    (elem $entries (ref null $step) (ref.func $double) (ref.null $step))
    (func (export "get") (result (ref $hooks))
      i32.const 0 i32.const 2 array.new_elem $hooks $entries))`)
  const invoke = assemble(`(module
    (type $padding (array (mut f64)))
    (type $step (func (param i32) (result i32)))
    (type $hooks (array (mut (ref null $step))))
    (import "hooks" "get" (func $get (result (ref $hooks))))
    (func (export "run") (param i32) (result i32)
      i32.const 21 call $get local.get 0 array.get $hooks call_ref $step))`)
  const rebuiltHooks = compile(recoverAll(hooks))
  const rebuiltInvoke = compile(recoverAll(invoke))
  for (const provider of [hooks, rebuiltHooks]) {
    const exports = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    for (const client of [invoke, rebuiltInvoke]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(client), {hooks: exports}).exports
      assert.equal(run(0), 42)
      assert.throws(() => run(1), WebAssembly.RuntimeError)
    }
  }
  for (const type of ['(sub (array (mut exnref)))', '(sub (array exnref))']) {
    const identity = assemble(`(module (type $a ${type})
      (func (export "id") (param (ref $a)) (result (ref $a)) local.get 0))`)
    const provider = new WebAssembly.Module(assemble(`(module (type $a ${type})
      (import "lib" "id" (func $id (param (ref $a)) (result (ref $a))))
      (func (export "size") (result i32) i32.const 7 array.new_default $a call $id array.len))`))
    for (const bytes of [identity, compile(recover(identity, 'id'))]) {
      const lib = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(new WebAssembly.Instance(provider, {lib}).exports.size(), 7)
    }
  }
}
