import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

function assemble(wat) {
  return execFileSync('wasm-tools', ['parse'], {input: wat})
}

function checkExternBoundary(compile, recover, recoverAll) {
  const load = (bytes, imports) => new WebAssembly.Instance(new WebAssembly.Module(bytes), imports).exports
  const token = Object.freeze({})
  for (const type of ['(ref extern)', 'externref']) {
    const provider = assemble(`(module
      (func (export "echo") (param ${type}) (result ${type}) local.get 0))`)
    const client = assemble(`(module
      (import "host" "echo" (func $echo (param ${type}) (result ${type})))
      (func (export "relay") (param ${type}) (result ${type}) local.get 0 call $echo))`)
    const echo = recover(provider, 'echo')
    const relay = recoverAll(client)
    for (const [a, b] of [[provider, compile(relay)], [compile(echo), client]]) {
      const {relay} = load(b, {host: load(a)})
      assert.equal(relay(token), token)
      if (type === 'externref') assert.equal(relay(null), null)
      else assert.throws(() => relay(null), TypeError)
    }
  }
}

// V8 checks JavaScript arguments against the entire declared parent chain.
function checkInheritedArguments(compile, recoverAll) {
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const versions = (name, twice = false) => {
    const original = assemble(inheritedFixture(name + '.wat'))
    const rebuilt = compile(recoverAll(original))
    const modules = [original, rebuilt]
    if (twice) modules.push(compile(recoverAll(rebuilt)))
    return modules.map(load)
  }
  const records = versions('open')
  const child = load(assemble(inheritedFixture('child.wat'))).make()
  for (const [make, use] of [records, records.toReversed()]) {
    const fixed = make.fixed(42)
    const open = make.make(42)
    assert.throws(() => use.get(child), TypeError)
    assert.throws(() => use.read(fixed), TypeError)
    assert.throws(() => use.get(open), TypeError)
  }
  const parents = versions('parent', true)
  const distinct = parents.slice(0, 2).map(api => api.unrelated())
  for (const api of [...parents, load(compile(inheritedFixture('parent-direct.dx')))]) {
    for (const other of distinct) {
      assert.throws(() => api.read(other), TypeError)
      assert.throws(() => api.extra(other), TypeError)
    }
  }
  const ancestors = versions('ancestor', true)
  for (const api of ancestors) for (const maker of ancestors) {
    const unrelated = maker.unrelated()
    assert.throws(() => api.read(unrelated), TypeError)
    assert.throws(() => api.wide(unrelated), TypeError)
    assert.throws(() => api.last(unrelated), TypeError)
  }
}

function loadInherited(bytes) {
  execFileSync('wasm-tools', ['validate'], {input: bytes})
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

// JavaScript callers cannot pass null to a required child slot.
function checkTransferArguments(compile, recoverAll) {
  const template = readFileSync(new URL('./wasm/transfer-recovery/transfer.wat.in', import.meta.url), 'utf8')
  const item = '(struct.new $leaf (i32.const 42) (i32.const 7))'
  const raw = assemble(template.replaceAll('@type@', '$leaf').replaceAll('@slot@', '(ref $leaf)')
    .replaceAll('@item@', item).replace('@initial@', item).replace('@null@', ''))
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  for (const api of modules) for (const other of modules) {
    const child = other.make()
    for (const copy of [api.tables, api.arrays]) {
      assert.equal(copy(child), child)
      assert.throws(() => copy(null), TypeError)
    }
  }
}

function inheritedFixture(name) {
  return readFileSync(new URL('./wasm/inheritance-recovery/' + name, import.meta.url), 'utf8')
}

// JavaScript observes the exact exported function object even after erasure.
function checkInheritedCallbacks(compile, recoverAll) {
  const raw = assemble(inheritedFixture('callback.wat'))
  const rebuilt = compile(recoverAll(raw))
  const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
  for (const writer of modules) for (const reader of modules) {
    const leaf = reader.make(writer.inc)
    assert.equal(reader.first(leaf), writer.inc)
    writer.write(leaf, reader.inc)
    assert.throws(() => writer.write(leaf, writer.make), TypeError)
    writer.erase(leaf, writer.make)
    assert.equal(reader.read(leaf), writer.make)
    writer.erase(leaf, null)
    assert.equal(reader.read(leaf), null)
  }
}

function checkInheritedHandles(compile, recover, recoverAll) {
  const callback = assemble(inheritedFixture('nested.wat'))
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

  const caught = assemble(inheritedFixture('caught.wat'))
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

// A leaf from another element layout cannot be passed to a parent reader.
function checkInheritedArrays(compile, recoverAll) {
  const roots = []
  const template = inheritedFixture('array.wat.in')
  for (const row of inheritedFixture('arrays.txt').trim().split('\n')) {
    const [name, element] = row.split('|')
    const source = template.replace('@element@', element)
    const raw = assemble(name === 'words' ? source.replaceAll(';; words: ', '') : source)
    const rebuilt = compile(recoverAll(raw))
    const modules = [raw, rebuilt, compile(recoverAll(rebuilt))].map(loadInherited)
    for (const writer of modules) {
      for (const other of roots) assert.throws(() => writer.first(other), TypeError)
    }
    roots.push(modules[0].make(modules[0].items()))
  }
}

// V8 preserves JavaScript table and function identities across Wasm module boundaries.
function checkTableBoundary(compile, recover, recoverAll) {
  const fixture = name => assemble(readFileSync(new URL('./wasm/table-recovery/' + name + '.wat', import.meta.url)))
  const provider = fixture('typed-provider')
  const consumer = fixture('typed-client')
  const clients = [consumer, compile(recoverAll(consumer))]
  for (const original of [provider, compile(recoverAll(provider))]) {
    for (const client of clients) {
      const p = new WebAssembly.Instance(new WebAssembly.Module(original)).exports
      const api = new WebAssembly.Instance(new WebAssembly.Module(client), {p}).exports
      assert.equal(api.alias, p.hooks)
      p.install()
      const saved = api.save(2)
      assert.equal(saved(9), -9)
      api.restore(2, saved)
      api.move()
      assert.equal(api.erase(), saved)
    }
  }

  const mismatch = fixture('mismatch')
  const source = recover(mismatch, 'mismatch')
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

  const seed = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports.full.get(0)
  const seeded = fixture('seeded')
  for (const bytes of [seeded, compile(recover(seeded, 'read')), compile(recoverAll(seeded))]) {
    const {read} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {unused: 0, seed}}).exports
    assert.equal(read(0), 13)
    assert.equal(read(1), 13)
  }
  const fromGlobals = fixture('globals')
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
  const erased = fixture('erased')
  for (const bytes of [erased, compile(recover(erased, 'slots'))]) {
    for (const value of [seed, null]) {
      const {slots} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {seed: value}}).exports
      assert.equal(slots.get(0), value)
    }
  }
}

export function checkGcRecovery(compile, recover, recoverAll) {
  checkInheritedArguments(compile, recoverAll)
  checkTransferArguments(compile, recoverAll)
  checkInheritedCallbacks(compile, recoverAll)
  checkInheritedHandles(compile, recover, recoverAll)
  checkInheritedArrays(compile, recoverAll)
  checkTableBoundary(compile, recover, recoverAll)
  checkExternBoundary(compile, recover, recoverAll)
}

export function checkNumericRecords(compile, {recover, recoverAll}) {
  checkRecursiveArguments(compile, recoverAll)
  checkPackedArguments(compile, recoverAll)
  checkPacketArguments(compile, recoverAll)
  checkBoxArguments(compile, recoverAll)
  checkHostFields(compile, recover, recoverAll)
}

// V8 rejects mismatched packed records at the JavaScript call boundary.
function checkPackedArguments(compile, recoverAll) {
  const module = assemble(readFileSync(new URL('./wasm/packed-recovery/fields.wat', import.meta.url)))
  for (const bytes of [module, compile(recoverAll(module))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.throws(() => api.edit8(api.large(0), 1), TypeError)
    assert.throws(() => api.edit16(api.word(0), 1), TypeError)
  }
}

// Exercise JavaScript values across the externref and i31 boundaries.
function checkHostFields(compile, recover, recoverAll) {
  const original = assemble(readFileSync(new URL('./wasm/packed-recovery/abstract.wat', import.meta.url)))
  const load = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const rebuilt = compile(recoverAll(original))
  const versions = [original, rebuilt, compile(recoverAll(rebuilt))].map(load)
  const selected = load(compile(recover(original, 'read')))
  for (const make of versions) {
    const leaf = make.leaf(42)
    for (const use of [selected, ...versions]) {
      for (const value of [null, {}, 'abc']) assert.equal(use.read(make.wrap(value)), value)
      assert.equal(use.read(leaf), 42)
    }
    for (const use of versions) assert.equal(use.is(make.wrap(42)), 0)
  }
}

function checkPacketArguments(compile, recoverAll) {
  const source = readFileSync(new URL('./wasm/packed-recovery/packet.dx', import.meta.url), 'utf8')
  const versions = type => {
    const original = compile(source.replaceAll('immutable-byte-array', type))
    const rebuilt = compile(recoverAll(original))
    return [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  }
  const bytes = versions('immutable-byte-array')
  for (const half of versions('immutable-u16-array')) {
    const packet = half.make(0xabcd)
    for (const byte of bytes) {
      assert.throws(() => byte.read(packet), TypeError)
      assert.throws(() => half.read(byte.make(0)), TypeError)
    }
  }
}

// V8 rejects boxes with different array layouts before entering the writer.
function checkBoxArguments(compile, recoverAll) {
  const fixture = name => readFileSync(new URL('./wasm/boxed-recovery/' + name, import.meta.url), 'utf8')
  const load = (bytes, lib) => new WebAssembly.Instance(new WebAssembly.Module(bytes), {lib}).exports
  const original = assemble(fixture('words.wat'))
  const rebuilt = compile(recoverAll(original))
  const writers = [original, rebuilt, compile(recoverAll(rebuilt))].map(bytes => load(bytes))
  const arrays = load(compile(fixture('check.dx')))
  for (const name of ['flags', 'units', 'frozen', 'floats']) {
    const box = load(assemble(fixture(name + '.wat')), arrays).make(0)
    for (const use of writers) assert.throws(() => use.write(box, 0), TypeError)
  }
}

// JavaScript callers can supply incompatible arrays and records across module boundaries.
function checkRecursiveArguments(compile, recoverAll) {
  const versions = name => {
    const original = assemble(readFileSync(new URL('./wasm/recursive-recovery/' + name + '.wat', import.meta.url)))
    return [original, compile(recoverAll(original))].map(bytes =>
      new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports)
  }
  const modules = versions('links')
  for (const make of modules) for (const use of modules) {
    const node = make.new()
    const full = use.full(node)
    const outer = make.outer(full)
    const rows = use.rows(make.maybe())
    assert.throws(() => use.put(full, null), TypeError)
    assert.throws(() => use.attach(node, rows, outer), TypeError)
  }
  const [original, rebuilt] = versions('twins')
  const left = original.left()
  const right = rebuilt.right()
  rebuilt.put(left, right)
  assert.throws(() => original.put(right, left), TypeError)

  const strict = versions('strict')
  const optional = versions('optional')
  for (const make of strict) for (const use of strict) {
    const node = make.new()
    const edges = use.edges(node)
    make.attach(node, edges)
    make.set(edges, use.new())
    assert.throws(() => use.set(edges, null), TypeError)
  }
  for (const required of strict) for (const nullable of optional) {
    const node = nullable.new()
    const edges = required.edges(required.new())
    assert.throws(() => required.read(node), TypeError)
    assert.throws(() => nullable.get(edges), TypeError)
  }

  const separate = versions('separate')
  for (const [make, use] of [separate, separate.toReversed()]) {
    const member = make.member()
    assert.throws(() => use.length(member), TypeError)
  }

  const records = versions('masks')
  const masks = [0, 1, 2, 3]
  for (const [a, b] of [records, records.toReversed()]) {
    for (const mask of masks) {
      const item = a['make' + mask]()
      const wrapped = b['wrap' + mask](item)
      for (const other of masks) {
        if (other === mask) continue
        assert.throws(() => b['wrap' + other](item), TypeError)
        assert.throws(() => a['get' + other](wrapped), TypeError)
      }
    }
  }
  const [, different] = versions('different')
  const item = different.new()
  assert.throws(() => different.read(item), TypeError)
  const [before, after] = versions('ring')
  const first = before.a()
  assert.throws(() => after.read(first), TypeError)

  const nodes = versions('self')
  for (const make of nodes) for (const use of nodes) {
    const head = make.head(make.new(7))
    assert.throws(() => use.next(head), TypeError)
  }
  const [, links] = versions('required-links')
  const empty = links.empty()
  assert.throws(() => links.required(empty), TypeError)
}

// JavaScript preserves function identity across array operations and export calls.
export function checkFunctionIdentity(compile, {recoverAll}) {
  const module = assemble(readFileSync(new URL('./wasm/function-array-recovery/erased.wat', import.meta.url)))
  for (const bytes of [module, compile(recoverAll(module))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.get(1)(), 1)
    assert.equal(api.widen()(), 2)
    assert.equal(api.copy(), api.get(1))
    assert.equal(api.init(), api.widen())
    assert.equal(api.fixed(), api.widen())
    assert.equal(api.set(api.get(1)), api.get(1))
    assert.equal(api.set(null), null)
  }
}

// Passing a packed byte array to a word reader fails at the JavaScript boundary.
export function checkArrayBoundary(compile, {recoverAll}) {
  const versions = name => {
    const bytes = assemble(readFileSync(new URL('./wasm/array-boundary-recovery/' + name + '.wat', import.meta.url)))
    return [bytes, compile(recoverAll(bytes))].map(binary => new WebAssembly.Module(binary))
  }
  const clients = versions('consumer')
  for (const provider of versions('producer')) {
    const p = new WebAssembly.Instance(provider).exports
    const [buf] = p.make(511)
    for (const client of clients) {
      const api = new WebAssembly.Instance(client, {p}).exports
      assert.throws(() => api.read(buf), TypeError)
    }
  }
}
