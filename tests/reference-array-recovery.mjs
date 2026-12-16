import assert from 'node:assert/strict'

function instance(bytes, imports) {
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
}

export function checkReferenceArrayRecovery(compile, {assemble, recover, recoverAll}) {
  const make = instance(assemble(`(module
    (type $record (struct (field i32)))
    (type $buf (array (mut i8)))
    (func (export "record") (result (ref struct)) i32.const 7 struct.new $record)
    (func (export "buf") (result (ref array)) i32.const 3 array.new_default $buf))`))
  for (const [kind, first, second] of [
    ['eq', make.record(), make.buf()],
    ['i31', -17, 42],
    ['struct', make.record(), make.record()],
    ['array', make.buf(), make.buf()],
  ]) {
    const provider = assemble(`(module
      (type $slots (array (mut (ref null ${kind}))))
      (type $full (array (mut (ref ${kind}))))
      (func (export "create") (param i32) (result (ref $slots))
        local.get 0 array.new_default $slots)
      (func (export "fixed") (param (ref ${kind})) (result (ref $slots))
        ref.null ${kind} local.get 0 ref.null none array.new_fixed $slots 3)
      (func (export "repeat") (param (ref null ${kind})) (result (ref $slots))
        local.get 0 i32.const 3 array.new $slots)
      (func (export "full") (param (ref ${kind})) (result (ref $full))
        local.get 0 i32.const 2 array.new $full)
      (func (export "read") (param (ref null $slots) i32) (result (ref null ${kind}))
        local.get 0 local.get 1 array.get $slots))`)
    const consumer = assemble(`(module
      (type $full (array (mut (ref ${kind}))))
      (type $slots (array (mut (ref null ${kind}))))
      (type $any (array (mut eqref)))
      (import "p" "read" (func $read (param (ref null $slots) i32) (result (ref null ${kind}))))
      (func (export "swap") (param (ref null $slots) (ref null ${kind})) (result (ref null ${kind}))
        local.get 0 i32.const 1 call $read
        local.get 0 i32.const 1 local.get 1 array.set $slots)
      (func (export "fill") (param (ref null $slots) (ref null ${kind}))
        local.get 0 i32.const 0 local.get 1 i32.const 3 array.fill $slots)
      (func (export "copy") (param (ref null $slots) (ref null $full))
        local.get 0 i32.const 1 local.get 1 i32.const 0 i32.const 2 array.copy $slots $full)
      (func (export "widen") (param (ref $slots)) (result eqref) (local (ref $any))
        i32.const 1 array.new_default $any local.tee 1 i32.const 0
        local.get 0 i32.const 1 i32.const 1 array.copy $any $slots
        local.get 1 i32.const 0 array.get $any)
      (func (export "clear") (param (ref null $slots))
        local.get 0 i32.const 1 ref.null ${kind} array.set $slots))`)
    assert.ok(WebAssembly.validate(provider), kind)
    assert.ok(WebAssembly.validate(consumer), kind)
    const providers = [provider, compile(recoverAll(provider))]
    const consumers = [consumer, compile(recoverAll(consumer))]
    const wrong = instance(assemble(`(module
      (type $wrong (array (mut (ref ${kind}))))
      (func (export "read") (param (ref null $wrong) i32) (result (ref null ${kind}))
        local.get 0 local.get 1 array.get $wrong))`))
    for (const client of consumers) {
      assert.throws(() => instance(client, {p: wrong}), WebAssembly.LinkError)
      for (const bytes of providers) {
        const p = instance(bytes)
        const api = instance(client, {p})
        const values = p.fixed(first)
        const read = a => [0, 1, 2].map(i => p.read(a, i))
        const check = (a, expected) => read(a).forEach((value, i) => assert.equal(value, expected[i], kind))
        check(p.create(3), [null, null, null])
        check(p.repeat(null), [null, null, null])
        check(p.repeat(second), [second, second, second])
        check(values, [null, first, null])
        assert.equal(api.swap(values, second), first)
        assert.equal(api.widen(values), second)
        api.clear(values)
        assert.equal(api.widen(values), null)
        api.fill(values, second)
        check(values, [second, second, second])
        api.fill(values, null)
        check(values, [null, null, null])
        api.copy(values, p.full(first))
        check(values, [null, first, first])
        assert.throws(() => api.copy(values, null), WebAssembly.RuntimeError)
        assert.throws(() => api.copy(null, p.full(first)), WebAssembly.RuntimeError)
        assert.throws(() => api.fill(null, null), WebAssembly.RuntimeError)
        assert.throws(() => api.clear(null), WebAssembly.RuntimeError)
        assert.throws(() => p.read(null, 0), WebAssembly.RuntimeError)
        assert.throws(() => p.read(values, 3), WebAssembly.RuntimeError)
        assert.throws(() => p.read(p.full(first), 0), TypeError)
      }
    }
  }

  // Keep exception references inside Wasm and compare tag plus payload.
  const save = assemble(`(module
    (type $slots (array (mut exnref)))
    (func (export "save") (param (ref exn)) (result exnref) (local (ref $slots))
      i32.const 1 array.new_default $slots local.tee 1
      i32.const 0 local.get 0 array.set $slots
      local.get 1 i32.const 0 array.get $slots))`)
  const probe = assemble(`(module
    (import "p" "save" (func $save (param (ref exn)) (result exnref)))
    (tag $tag (param i32))
    (func (export "probe") (result i32)
      block (result i32)
        try_table (catch $tag 0)
          block (result (ref exn))
            try_table (catch_all_ref 0) i32.const 42 throw $tag end unreachable
          end
          call $save throw_ref
        end unreachable
      end))`)
  for (const bytes of [save, compile(recover(save, 'save'))]) {
    assert.equal(instance(probe, {p: instance(bytes)}).probe(), 42)
  }

  const mixed = assemble(`(module
    (type $nodes (array (mut eqref)))
    (type $record (struct (field i32)))
    (func (export "mixed") (result i32) (local (ref $nodes))
      i32.const 5 struct.new $record ref.null i31 i32.const 1 ref.i31
      array.new_fixed $nodes 3 local.tee 0 i32.const 1 local.get 0 array.set $nodes
      local.get 0 local.get 0 i32.const 1 array.get $nodes ref.eq))`)
  for (const bytes of [mixed, compile(recover(mixed, 'mixed'))]) {
    assert.equal(instance(bytes).mixed(), 1)
  }

  for (const body of [
    'i32.const 1 array.new_default $full drop',
    'ref.null i31 i32.const 0 array.new $full drop',
    'ref.null i31 array.new_fixed $full 1 drop',
    'array.new_fixed $full 0 i32.const 0 ref.null none array.set $full',
    'array.new_fixed $full 0 i32.const 0 ref.null none i32.const 0 array.fill $full',
    'array.new_fixed $full 0 i32.const 0 array.new_fixed $maybe 0 i32.const 0 i32.const 0 array.copy $full $maybe',
    'array.new_fixed $maybe 0 i32.const 0 array.new_fixed $any 0 i32.const 0 i32.const 0 array.copy $maybe $any',
    'array.new_fixed $maybe 0 i32.const 0 array.get $any drop',
    'ref.null struct array.new_fixed $maybe 1 drop',
    'i32.const 0 i32.const 0 array.new_data $any 0 drop',
    'array.new_fixed $any 0 i32.const 0 i32.const 0 i32.const 0 array.init_data $any 0',
  ]) {
    const invalid = assemble(`(module
      (type $full (array (mut (ref i31))))
      (type $maybe (array (mut i31ref)))
      (type $any (array (mut eqref)))
      (data "")
      (func (export "bad") ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }
}

export function checkReferenceFields(compile, {assemble, recover, recoverAll}) {
  const module = assemble(`(module
    (type $step (func (param i32) (result i32)))
    (type $box (struct (field (mut eqref)) (field arrayref) (field structref)
      (field (mut (ref null $step))) (field funcref) (field exnref)))
    (type $required (struct (field (ref i31)) (field (ref $step))))
    (type $leaf (struct))
    (type $buf (array (mut i8)))
    (func $inc (type $step) local.get 0 i32.const 1 i32.add)
    (elem declare func $inc)
    (func (export "defaults") (result i32) (local (ref $box))
      struct.new_default $box local.tee 0 struct.get $box 0 ref.is_null
      local.get 0 struct.get $box 1 ref.is_null i32.add
      local.get 0 struct.get $box 2 ref.is_null i32.add
      local.get 0 struct.get $box 3 ref.is_null i32.add
      local.get 0 struct.get $box 4 ref.is_null i32.add
      local.get 0 struct.get $box 5 ref.is_null i32.add)
    (func (export "swap") (param eqref eqref) (result eqref) (local (ref $box))
      local.get 0 array.new_fixed $buf 0 struct.new $leaf ref.null $step ref.func $inc ref.null exn
      struct.new $box local.tee 2 struct.get $box 0
      local.get 2 local.get 1 struct.set $box 0)
    (func (export "call") (param i32) (result i32) (local (ref $box))
      struct.new_default $box local.tee 1 ref.func $inc struct.set $box 3
      local.get 0 local.get 1 struct.get $box 3 call_ref $step)
    (func (export "nullCall") (result i32)
      i32.const 0 struct.new_default $box struct.get $box 3 call_ref $step)
    (func (export "present") (result i32) (local (ref $required))
      i32.const 41 ref.i31 ref.func $inc struct.new $required local.tee 0
      struct.get $required 0 i31.get_s local.get 0 struct.get $required 1 call_ref $step))`)
  assert.ok(WebAssembly.validate(module))
  const marker = instance(assemble('(module (type (struct)) (func (export "new") (result eqref) struct.new 0))')).new()
  for (const bytes of [module, compile(recoverAll(module))]) {
    const api = instance(bytes)
    assert.equal(api.defaults(), 6)
    assert.equal(api.swap(marker, null), marker)
    assert.equal(api.swap(null, marker), null)
    assert.equal(api.call(13), 14)
    assert.throws(api.nullCall, WebAssembly.RuntimeError)
    assert.equal(api.present(), 42)
  }
  for (const body of [
    'struct.new_default $box drop',
    'ref.null i31 struct.new $box drop',
    'i32.const 0 ref.i31 struct.new $box ref.null none struct.set $box 0',
    'ref.null array struct.new $maybe drop',
  ]) {
    const invalid = assemble(`(module (type $box (struct (field (mut (ref i31)))))
      (type $maybe (struct (field i31ref))) (func (export "bad") ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false, body)
    assert.equal(recover(invalid, 'bad'), 'invalid', body)
  }
}

export function checkNestedArrays(compile, {assemble, recover, recoverAll}) {
  const source = assemble(`(module
    (type $buf (array (mut i8)))
    (type $row (array (mut (ref $buf))))
    (type $matrix (array (mut (ref null $row))))
    (type $other (array (mut i8)))
    (type $same (array (mut (ref $other))))
    (type $rows (array (mut (ref $same))))
    (type $any (array (mut arrayref)))
    (type $wrapper (struct (field (ref $matrix))))
    (func (export "create") (param i32) (result (ref $matrix))
      local.get 0 array.new_default $matrix)
    (func (export "put") (param (ref $matrix) i32)
      local.get 0 i32.const 0 local.get 1 array.new_fixed $other 1
      array.new_fixed $same 1 array.set $matrix)
    (func (export "read") (param (ref $matrix)) (result i32)
      local.get 0 struct.new $wrapper struct.get $wrapper 0
      i32.const 0 array.get $matrix i32.const 0 array.get $same i32.const 0 array.get_u $buf)
    (func (export "copy") (param (ref $matrix))
      local.get 0 i32.const 0 i32.const 47 array.new_fixed $buf 1 array.new_fixed $row 1
      array.new_fixed $rows 1 i32.const 0 i32.const 1 array.copy $matrix $rows)
    (func (export "row") (param (ref $matrix)) (result arrayref) (local (ref $any))
      i32.const 1 array.new_default $any local.tee 1 i32.const 0
      local.get 0 i32.const 0 i32.const 1 array.copy $any $matrix
      local.get 1 i32.const 0 array.get $any))`)
  assert.ok(WebAssembly.validate(source))
  const dx = recoverAll(source)
  assert.equal((dx.match(/\(type\/alias /g) ?? []).length, 3)
  assert.equal((dx.match(/\(type\/alias\/private /g) ?? []).length, 2)
  const rebuilt = compile(dx)
  const one = instance(compile(recover(source, 'read')))
  for (const bytes of [source, rebuilt]) {
    const matrix = instance(bytes).create(1)
    const api = instance(bytes === source ? rebuilt : source)
    assert.equal(api.row(matrix), null)
    assert.throws(() => api.read(matrix), WebAssembly.RuntimeError)
    api.put(matrix, 511)
    assert.equal(one.read(matrix), 255)
    const old = api.row(matrix)
    assert.equal(api.row(matrix), old)
    api.copy(matrix)
    assert.equal(api.read(matrix), 47)
    assert.notEqual(api.row(matrix), old)
  }

  // Only the outermost index is used directly.
  // Emit short aliases in dependency order even when the chain crosses a LEB128 boundary.
  const rows = Array.from({length: 160}, (_, i) =>
    `(type (array (mut (ref null ${i}))))`).join(' ')
  const deep = assemble(`(module (type (array (mut i32))) ${rows}
    (func (export "depth") (param (ref 160)) (result i32) local.get 0 array.len))`)
  assert.ok(WebAssembly.validate(deep))
  const aliases = recover(deep, 'depth')
  assert.equal((aliases.match(/\(type\/alias /g) ?? []).length, 161)
  assert.match(aliases, /\(type\/alias R0000000160 \(array\/T \(Nullable R0000000159\)\)\)/)
  assert.ok(WebAssembly.validate(compile(aliases)))

  checkRecursiveArrayKinds(compile, assemble, recover, recoverAll)
  const invalid = assemble(`(module
    (type $x (array (mut i31ref))) (type $y (array (mut eqref)))
    (type $xs (array (mut (ref $x)))) (type $ys (array (mut (ref $y))))
    (func (export "bad") array.new_fixed $ys 0 i32.const 0 array.new_fixed $xs 0
      i32.const 0 i32.const 0 array.copy $ys $xs))`)
  assert.equal(WebAssembly.validate(invalid), false)
  assert.equal(recover(invalid, 'bad'), 'invalid')
}

function checkRecursiveArrayKinds(compile, assemble, recover, recoverAll) {
  const kinds = [
    ['mutable', true, true],
    ['required', true, false],
    ['immutable', false, true],
    ['fixed', false, false],
  ]
  // Keep all four types in one module so interning must distinguish both flags.
  const declarations = kinds.map(([name, writable, nullable]) => {
    const type = '$' + name
    const slot = nullable ? `(ref null ${type})` : `(ref ${type})`
    return `
      (type ${type} (array ${writable ? `(mut ${slot})` : slot}))
      (func (export "${name}") (result (ref ${type}))
        array.new_fixed ${type} 0 i32.const 2 array.new ${type})
      (func (export "${name}Head") (param (ref ${type})) (result ${slot})
        local.get 0 i32.const 0 array.get ${type})
      (func (export "${name}Length") (param (ref ${type})) (result i32)
        local.get 0 array.len)
      ${nullable ? `(func (export "${name}Default") (result (ref ${type}))
        i32.const 1 array.new_default ${type})` : ''}
      ${writable ? `(func (export "${name}Set") (param (ref ${type}) ${slot})
        local.get 0 i32.const 0 local.get 1 array.set ${type})` : ''}`
  })
  const producer = assemble(`(module ${declarations.join(' ')})`)
  const source = recoverAll(producer)
  const original = instance(producer)
  const rebuilt = instance(compile(source))
  for (const [name, writable, nullable] of kinds) {
    checkRecursiveElements(compile, assemble, recover, recoverAll, writable, nullable)
    const label = `${writable ? '' : 'immutable-'}recursive-array/${nullable ? 'T' : 'Required'}`
    const selected = recover(producer, name)
    assert.ok(selected.includes(` ${label})`), selected)
    const slot = nullable ? '(ref null $a)' : '(ref $a)'
    const consumer = new WebAssembly.Module(assemble(`(module
      (type $a (array ${writable ? `(mut ${slot})` : slot}))
      (import "p" "make" (func $make (result (ref $a))))
      (func (export "length") (result i32) call $make array.len)
      (func (export "second") (param (ref $a)) (result ${slot})
        local.get 0 i32.const 1 array.get $a))`))
    for (const make of [original[name], rebuilt[name], instance(compile(selected))[name]]) {
      const {length, second} = new WebAssembly.Instance(consumer, {p: {make}}).exports
      assert.equal(length(), 2)
      const root = make()
      const child = second(root)
      assert.notEqual(child, null)
      assert.equal(rebuilt[name + 'Length'](child), 0)
      assert.equal(rebuilt[name + 'Head'](root), child)
      assert.throws(() => second(child), WebAssembly.RuntimeError)
      if (writable) {
        rebuilt[name + 'Set'](root, root)
        assert.equal(original[name + 'Head'](root), root)
        assert.equal(second(root), child)
      }
    }
    if (nullable) assert.equal(original[name + 'Head'](rebuilt[name + 'Default']()), null)
    for (const [other] of kinds) {
      if (name === other) continue
      assert.throws(() => new WebAssembly.Instance(consumer, {p: {make: rebuilt[other]}}), WebAssembly.LinkError)
    }
  }
}

function checkRecursiveElements(compile, assemble, recover, recoverAll, writable, nullable) {
  const slot = nullable ? '(ref null $tree)' : '(ref $tree)'
  const type = `(type $tree (array ${writable ? `(mut ${slot})` : slot}))`
  const lib = instance(assemble(`(module ${type}
    (global (export "seed") (ref $tree) array.new_fixed $tree 0)
    (func (export "fresh") (result (ref $tree))
      array.new_fixed $tree 0 array.new_fixed $tree 1)
    (func (export "head") (param (ref $tree)) (result ${slot})
      local.get 0 i32.const 0 array.get $tree)
    (func (export "size") (param (ref $tree)) (result i32)
      local.get 0 array.len))`))
  const module = assemble(`(module ${type}
    (type $outer (array (mut ${slot})))
    (import "lib" "seed" (global $seed (ref $tree)))
    (elem $entries ${slot} (global.get $seed) ${nullable ? '(ref.null $tree)' : ''} (item (array.new_fixed $tree 0)))
    (func (export "make") (param i32 i32) (result (ref $tree))
      local.get 0 local.get 1 array.new_elem $tree $entries)
    (func (export "outer") (result (ref $outer))
      i32.const 0 i32.const 1 array.new_elem $outer $entries)
    ${writable ? `(func (export "init") (param (ref $tree) i32 i32 i32)
      local.get 0 local.get 1 local.get 2 local.get 3 array.init_elem $tree $entries)` : ''}
    (func (export "discard") elem.drop $entries))`)
  const source = recoverAll(module)
  const constructor = `${writable ? '' : 'immutable-'}recursive-array/from-elements${nullable ? '' : '/required'}`
  assert.ok(source.includes('(' + constructor + ' '), source)
  if (writable) assert.ok(source.includes('(array/init-elements '), source)
  const original = instance(module, {lib})
  const wholeBytes = compile(source)
  const selectedBytes = compile(recover(module, 'make'))
  const rebuilt = instance(wholeBytes, {lib})
  const selected = instance(selectedBytes, {lib})
  if (writable) {
    const {init} = instance(compile(recover(module, 'init')), {lib})
    const target = lib.fresh()
    assert.notEqual(lib.head(target), lib.seed.value)
    init(target, 0, 0, 1)
    assert.equal(lib.head(target), lib.seed.value)
    assert.throws(() => init(target, 0, 0, 2), WebAssembly.RuntimeError)
  }
  const inline = nullable ? 2 : 1
  const end = inline + 1
  for (const [api, bytes] of [[original, module], [rebuilt, wholeBytes], [selected, selectedBytes]]) {
    const first = api.make(inline, 1)
    const next = api.make(inline, 1)
    const child = lib.head(first)
    assert.equal(lib.size(child), 0)
    assert.notEqual(child, lib.seed.value)
    assert.notEqual(first, next)
    assert.equal(lib.head(next), child)
    assert.notEqual(lib.head(instance(bytes, {lib}).make(inline, 1)), child)
    const root = api.make(0, 1)
    assert.equal(lib.head(root), lib.seed.value)
    if (nullable) assert.equal(lib.head(api.make(1, 1)), null)
    assert.equal(lib.size(api.make(end, 0)), 0)
    assert.throws(() => api.make(end, 1), WebAssembly.RuntimeError)
    assert.throws(() => api.make(-1, 0), WebAssembly.RuntimeError)
    if (api === selected) continue
    assert.throws(() => lib.size(api.outer()), TypeError)
    if (writable) {
      const target = lib.fresh()
      if (nullable) {
        api.init(target, 0, 1, 1)
        assert.equal(lib.head(target), null)
      }
      api.init(target, 0, 0, 1)
      assert.equal(lib.head(target), lib.seed.value)
      api.init(target, 1, end, 0)
      assert.throws(() => api.init(target, 1, 0, 1), WebAssembly.RuntimeError)
      assert.throws(() => api.init(target, 0, end, 1), WebAssembly.RuntimeError)
    }
    api.discard()
    assert.equal(lib.size(api.make(0, 0)), 0)
    assert.throws(() => api.make(0, 1), WebAssembly.RuntimeError)
    if (writable) assert.throws(() => api.init(root, 0, 0, 1), WebAssembly.RuntimeError)
    assert.equal(lib.head(root), lib.seed.value)
  }
  // Zero counts cannot hide an unrelated heap, a nullable source or an immutable destination.
  for (const entry of ['(ref $outer)', '(ref null $tree)', '(ref $tree)']) {
    const incompatible = entry === '(ref $outer)' || (!nullable && entry === '(ref null $tree)')
    const bodies = []
    if (incompatible) bodies.push('i32.const 0 i32.const 0 array.new_elem $tree 0 drop')
    if (incompatible || !writable) bodies.push('local.get 0 i32.const 0 i32.const 0 i32.const 0 array.init_elem $tree 0')
    for (const body of bodies) {
      const bad = assemble(`(module ${type} (type $outer (array (mut ${slot})))
        (elem ${entry}) (func (export "bad") (param (ref $tree)) ${body}))`)
      assert.equal(WebAssembly.validate(bad), false, body)
      assert.equal(recover(bad, 'bad'), 'invalid', body)
    }
  }
}
