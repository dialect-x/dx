import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

function arrayFixture(name, kind) {
  const path = new URL('./wasm/reference-recovery/array-' + name + '.wat.in', import.meta.url)
  return readFileSync(path, 'utf8').replaceAll('@kind@', kind)
}

function instance(bytes, imports) {
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
}

export function checkReferenceArrayRecovery(compile, {assemble, recoverAll}) {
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
    const provider = assemble(arrayFixture('provider', kind))
    const consumer = assemble(arrayFixture('consumer', kind))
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
        // Check identity and argument conversion across the JavaScript boundary.
        assert.equal(api.swap(values, second), first)
        assert.equal(api.widen(values), second)
        api.copy(values, p.full(first))
        assert.equal(p.read(values, 2), first)
        assert.throws(() => p.read(p.full(first), 0), TypeError)
      }
    }
  }
}

export function checkReferenceFields(compile, {assemble, recoverAll}) {
  const path = new URL('./wasm/reference-recovery/field.wat', import.meta.url)
  const module = assemble(readFileSync(path, 'utf8'))
  const marker = instance(assemble('(module (type (struct)) (func (export "new") (result eqref) struct.new 0))')).new()
  for (const bytes of [module, compile(recoverAll(module))]) {
    const api = instance(bytes)
    assert.equal(api.swap(marker, null), marker)
    assert.equal(api.swap(null, marker), null)
  }
}

function recursiveFixture(name) {
  return readFileSync(new URL('./wasm/recursive-recovery/' + name, import.meta.url), 'utf8')
}

// Keep JavaScript wrapper identity and argument checks on the V8 boundary.
export function checkNestedArrays(compile, {assemble, recover, recoverAll}) {
  const source = assemble(recursiveFixture('matrix.wat'))
  const rebuilt = compile(recoverAll(source))
  for (const bytes of [source, rebuilt]) {
    const matrix = instance(bytes).create(1)
    const api = instance(bytes === source ? rebuilt : source)
    assert.equal(api.row(matrix), null)
    api.put(matrix, 511)
    const old = api.row(matrix)
    assert.equal(api.row(matrix), old)
    api.copy(matrix)
    assert.notEqual(api.row(matrix), old)
  }

  const producer = assemble(recursiveFixture('trees.wat'))
  const before = instance(producer)
  const after = instance(compile(recoverAll(producer)))
  for (const [name, writable, nullable] of [
    ['mutable', true, true],
    ['required', true, false],
    ['immutable', false, true],
    ['fixed', false, false],
  ]) {
    const single = instance(compile(recover(producer, name)))
    for (const make of [before[name], after[name], single[name]]) {
      const root = make()
      const child = after[name + 'Head'](root)
      assert.notEqual(child, null)
      assert.equal(before[name + 'Head'](root), child)
      if (writable) {
        after[name + 'Set'](root, root)
        assert.equal(before[name + 'Head'](root), root)
      }
    }
    checkRecursiveElements(compile, assemble, recover, recoverAll, writable, nullable)
  }
}

function checkRecursiveElements(compile, assemble, recover, recoverAll, writable, nullable) {
  const slot = nullable ? '(ref null $tree)' : '(ref $tree)'
  const storage = writable ? '(mut ' + slot + ')' : slot
  const render = name => recursiveFixture('element-' + name + '.wat.in')
    .replaceAll('@storage@', storage).replaceAll('@slot@', slot)
  const lib = instance(assemble(render('lib')))
  const module = assemble(render('module')
    .replace('@null@', nullable ? '(ref.null $tree)' : '')
    .replace('@init@', writable ? render('init') : ''))
  const inline = nullable ? 2 : 1
  const selected = compile(recover(module, 'make'))
  for (const bytes of [module, compile(recoverAll(module)), selected]) {
    const api = instance(bytes, {lib})
    const first = api.make(inline, 1)
    const next = api.make(inline, 1)
    const child = lib.head(first)
    assert.notEqual(first, next)
    assert.equal(lib.head(next), child)
    assert.notEqual(lib.head(instance(bytes, {lib}).make(inline, 1)), child)
    const root = api.make(0, 1)
    assert.equal(lib.head(root), lib.seed.value)
    if (bytes !== selected) {
      assert.notEqual(api.outer(), null)
      assert.throws(() => lib.size(api.outer()), TypeError)
      if (writable) {
        const target = lib.fresh()
        api.init(target, 0, 0, 1)
        assert.equal(lib.head(target), lib.seed.value)
      }
      api.discard()
      assert.equal(lib.head(root), lib.seed.value)
    }
  }
}
