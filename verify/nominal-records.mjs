// Compare the compiler’s record ABI with independently assembled WasmGC types.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'

function binary(wat) {
  return execFileSync('wasm-tools', ['parse', '-'], {input: wat})
}

function assemble(wat) {
  return new WebAssembly.Module(binary(wat))
}

const layout = '(type $record (struct (field i32)))'
function observer(type) {
  return new WebAssembly.Instance(assemble(`(module ${type}
    (func (export "matches") (param eqref) (result i32)
      (ref.test (ref $record) (local.get 0))))`)).exports.matches
}

// Neither owner separator can occur in UTF-8.
// Each byte maps to four base-4 digits.
// Splitting every 32 bytes bounds each marker at 128 parameters.
function nominalLayout(packagePath, typeName, {record = layout, legacy = false} = {}) {
  assert.ok(packagePath.isWellFormed() && typeName.isWellFormed())
  const utf8 = new TextEncoder()
  const standard = !legacy && packagePath.startsWith('std/')
  const owner = standard ? packagePath.slice(4) : packagePath
  const identity = [...utf8.encode(owner), standard ? 253 : 255, ...utf8.encode(typeName)]
  const digits = ['i32', 'i64', 'f32', 'f64']
  const markers = []
  for (let start = 0; start < identity.length; start += 32) {
    const params = []
    for (const byte of identity.slice(start, start + 32)) {
      for (const shift of [6, 4, 2, 0]) params.push(digits[(byte >> shift) & 3])
    }
    markers.push(`(type (func (param ${params.join(' ')})))`)
  }
  return `(rec ${record} ${markers.join(' ')})`
}

const work = mkdtempSync(join(tmpdir(), 'dx-record-identity-'))
try {
  const {build, variants, directions} = fixture(work)
  const current = build(`
    (struct A [(a i32/T)])
    (struct B [(b i32/T)])
    (fn a [] A (new A 7))
    (fn b [] B (new B 11))`)
  const {a, b} = new WebAssembly.Instance(new WebAssembly.Module(current)).exports
  const structural = observer(layout)
  assert.equal(structural(a()), 1)
  assert.equal(structural(b()), 1)

  const first = nominalLayout('app/a', 'Point')
  const second = nominalLayout('app/b', 'Point')
  const producerWat = type => `(module ${type}
    (func (export "make") (result (ref $record))
      (struct.new $record (i32.const 42))))`
  // Structural declarations keep their raw Wasm layout when a library supplies the name.
  const exposed = directions(compile => {
    const points = new Map([['app/raw', '(struct Point [(x i32/T)] :wasm/structural)']])
    const provider = new WebAssembly.Module(compile(`
      (import app/raw :as p)
      (fn make [] p/Point (new p/Point 42))`, points))
    const client = new WebAssembly.Module(compile(`
      (struct Cell [(value i32/T)] :wasm/structural)
      (fn accepts [(v (Nullable any/T))] bool/T (ref/test Cell v))
      (fn cast [(v any/T)] i32/T (get (ref/cast Cell v) value))`))
    return {provider, client}
  })
  const raw = assemble(`(module ${layout}
    (func (export "make") (result (ref $record)) (struct.new $record (i32.const 37))))`)
  const packed = assemble(`(module (type $byte (struct (field i8)))
    (func (export "make") (result (ref $byte)) (struct.new $byte (i32.const 37))))`)
  const marked = assemble(producerWat(first))
  const reader = assemble(`(module ${layout}
    (import "provider" "make" (func $make (result (ref $record))))
    (func (export "read") (result i32) call $make struct.get $record 0))`)
  for (const [{provider}, {client}] of exposed) {
    for (const [module, expected] of [[provider, 42], [raw, 37]]) {
      const exports = new WebAssembly.Instance(module).exports
      const use = new WebAssembly.Instance(client).exports
      assert.equal(new WebAssembly.Instance(reader, {provider: exports}).exports.read(), expected)
      assert.equal(use.accepts(exports.make()), 1)
      assert.equal(use.cast(exports.make()), expected)
      assert.equal(use.accepts(null), 0)
      for (const other of [marked, packed]) {
        const value = new WebAssembly.Instance(other).exports.make()
        assert.equal(use.accepts(value), 0)
        assert.throws(() => use.cast(value), WebAssembly.RuntimeError)
        assert.throws(() => new WebAssembly.Instance(reader, {provider: new WebAssembly.Instance(other).exports}),
          WebAssembly.LinkError)
      }
    }
  }

  const producer = producerWat(first)
  const consumer = (type, reversed) => {
    const declarations = [
      '(import "producer" "make" (func $make (result (ref $record))))',
      '(import "producer" "noop" (func))',
    ]
    if (reversed) declarations.reverse()
    return assemble(`(module (type (array i32)) ${type} ${declarations.join(' ')}
      (func (export "read") (result i32) (struct.get $record 0 (call $make))))`)
  }
  for (const bytes of variants(binary(producer))) {
    const module = new WebAssembly.Module(bytes)
    const factory = new WebAssembly.Instance(module).exports.make
    const obj = factory()
    assert.equal(observer('(type (array i32)) ' + first)(obj), 1)
    assert.equal(observer(second)(obj), 0)
    assert.equal(structural(obj), 0)
    assert.equal(observer(first)(a()), 0)

    const imports = {producer: {make: factory, noop() {}}}
    for (const reversed of [false, true]) {
      assert.equal(new WebAssembly.Instance(consumer(first, reversed), imports).exports.read(), 42)
      assert.throws(() => new WebAssembly.Instance(consumer(second, reversed), imports), WebAssembly.LinkError)
    }
  }
  for (const [left, right] of [
    [['ab', 'c'], ['a', 'bc']],
    [['mé', 'T'], ['me\u0301', 'T']],
    [['a'.repeat(255), 'TypeA'], ['a'.repeat(255), 'TypeB']],
  ]) {
    const value = new WebAssembly.Instance(assemble(producerWat(nominalLayout(...left)))).exports.make()
    assert.equal(observer(nominalLayout(...left))(value), 1)
    assert.equal(observer(nominalLayout(...right))(value), 0)
  }
  // The same spelling outside std and the legacy full path each describe a different Wasm type.
  const record = '(type $record (struct (field i32 i32)))'
  const standard = nominalLayout('std/line-index', 'Position', {record})
  const local = nominalLayout('line-index', 'Position', {record})
  const legacy = nominalLayout('std/line-index', 'Position', {record, legacy: true})
  const coordinates = new Map([['line-index', '(struct Position [(line i32/T) (column i32/T)])']])
  for (const [path, expected] of [['std/line-index', standard], ['line-index', local]]) {
    const bytes = build(`(import ${path} :as p) (fn make [] p/Position (new p/Position 42 1))`, coordinates)
    for (const version of variants(bytes)) {
      const {make} = new WebAssembly.Instance(new WebAssembly.Module(version)).exports
      const producer = {make, noop() {}}
      for (const shape of [standard, local, legacy]) {
        assert.equal(observer(shape)(make()), Number(shape === expected))
        const link = () => new WebAssembly.Instance(consumer(shape, false), {producer}).exports.read()
        if (shape === expected) assert.equal(link(), 42)
        else assert.throws(link, WebAssembly.LinkError)
      }
    }
  }
  const declaration = '(struct Point [(x i32/T)])'
  const library = new Map([['app/a', declaration], ['app/b', declaration]])
  const dxProducer = (path, x = 42, compile = build, modules = library) => compile(`(import ${path} :as p)
    (fn make [] p/Point (new p/Point ${x}))
    (fn factory [] (FnRef p/Point) (ref/func make))`, modules)
  const matrix = directions(compile => {
    const firstBytes = dxProducer('app/a', 42, compile)
    const own = new WebAssembly.Instance(new WebAssembly.Module(firstBytes)).exports
    const other = new WebAssembly.Instance(new WebAssembly.Module(dxProducer('app/b', 42, compile))).exports
    const wider = new Map([['app/a', '(struct Point [(x i64/T)])']])
    const changed = new WebAssembly.Instance(new WebAssembly.Module(
      dxProducer('app/a', '(i64/literal "42")', compile, wider))).exports
    const clients = [false, true].map(reversed => {
      const declarations = ['(import/fn factory "producer" "factory" [] (FnRef p/Point))', '(import/fn noop "producer" "noop" [] unit/T)']
      if (reversed) declarations.reverse()
      const bytes = compile(`(import app/a :as p) ${declarations.join(' ')}
        (fn read [] i32/T (get (apply (factory)) x))`, library)
      return new WebAssembly.Module(bytes)
    })
    return {firstBytes, own, other, changed, clients}
  })
  for (const [{own, other, changed}, {clients}] of matrix) {
    for (const module of clients) {
      const read = producer => new WebAssembly.Instance(module, {producer: {factory: producer.factory, noop() {}}}).exports.read()
      assert.equal(read(own), 42)
      assert.throws(() => read(other), WebAssembly.LinkError)
      assert.throws(() => read(changed), WebAssembly.LinkError)
    }
  }
  const [[{firstBytes, own, other}]] = matrix
  assert.equal(observer(first)(own.make()), 1)
  assert.equal(observer(first)(other.make()), 0)
  const classifier = build(`
    (import app/a :as a)
    (import app/b :as b)
    (fn classify [(value (Nullable eq/T))] i32/T
      (match value
        ((:is a/Point p) :when (< (get p x) 0) -2)
        ((:is a/Point {x 0}) -3)
        ((:is a/Point {x n}) n)
        ((:is b/Point {x n}) (+ n 1))
        (null -1)
        (_ 0)))`, library)
  const {classify} = new WebAssembly.Instance(new WebAssembly.Module(classifier)).exports
  assert.equal(classify(own.make()), 42)
  assert.equal(classify(other.make()), 43)
  for (const [path, expected] of [['app/a', -3], ['app/b', 1]]) {
    const zero = new WebAssembly.Instance(new WebAssembly.Module(dxProducer(path, 0))).exports
    assert.equal(classify(zero.make()), expected)
  }
  assert.equal(classify(null), -1)
  assert.equal(classify(a()), 0)
  const nested = build(`
    (import app/a :as a)
    (import app/b :as b)
    (enum E (Left (Nullable eq/T)) (Right (Nullable eq/T)))
    (fn read [(v (Nullable eq/T)) (left bool/T) (allow bool/T)] i32/T
      (match (if left (variant E Left v) (variant E Right v))
        ((:or (Left (:is a/Point p)) (Right (:is a/Point p))) :when allow (get p x))
        ((Left (:is a/Point _)) -2)
        ((Right (:is b/Point p)) (+ 1 (get p x)))
        ((:or (Right null) (Left null)) -1)
        (_ 0)))`, library)
  const {read} = new WebAssembly.Instance(new WebAssembly.Module(nested)).exports
  for (const left of [0, 1]) {
    assert.equal(read(own.make(), left, 1), 42)
    assert.equal(read(own.make(), left, 0), left ? -2 : 0)
    assert.equal(read(other.make(), left, 1), left ? 0 : 43)
    assert.equal(read(null, left, 1), -1)
    assert.equal(read(a(), left, 1), 0)
  }
  const node = '(struct Node [(next (Nullable Peer))])'
  const peer = '(struct Peer [(next (Nullable Node))])'
  function recursiveModule(path, declarations, body) {
    return new WebAssembly.Module(build(`(import ${path} :as tree) ${body}`,
      new Map([[path, declarations]])))
  }
  const make = path => new WebAssembly.Instance(recursiveModule(path, node + peer, `
    (fn make [] tree/Node (new tree/Node (ref/null tree/Peer)))
    (fn pass [(v (Nullable tree/Node))] (Nullable tree/Node) v)
    (fn peer [] tree/Peer (new tree/Peer (ref/null tree/Node)))`)).exports
  const matching = make('app/tree')
  const different = make('app/other')
  const client = recursiveModule('app/tree', peer + node, `
    (import/fn make "tree" "make" [] tree/Node)
    (import/fn pass "tree" "pass" [(Nullable tree/Node)] (Nullable tree/Node))
    (fn roundtrip [(v (Nullable tree/Node))] (Nullable tree/Node) (pass v))
    (fn read [] tree/Node (make))
    (fn accepts [(value (Nullable eq/T))] bool/T (ref/test tree/Node value))
    (fn optional [(value (Nullable eq/T))] bool/T (ref/test (Nullable tree/Node) value))
    (fn narrow [(value eq/T)] tree/Node (ref/cast tree/Node value))`)
  const checks = new WebAssembly.Instance(client, {tree: matching}).exports
  const value = checks.read()
  assert.equal(checks.accepts(value), 1)
  assert.equal(checks.narrow(value), value)
  assert.equal(checks.roundtrip(value), value)
  assert.equal(checks.roundtrip(null), null)
  assert.equal(checks.accepts(null), 0)
  assert.equal(checks.optional(null), 1)
  for (const wrong of [matching.peer(), different.make()]) {
    assert.equal(checks.accepts(wrong), 0)
    assert.throws(() => checks.narrow(wrong), WebAssembly.RuntimeError)
  }
  assert.throws(() => new WebAssembly.Instance(client, {tree: different}), WebAssembly.LinkError)
  // Node and its children array share a recursive Wasm type group.
  // Empty arrays still carry the element identity, independent of their contents.
  const tree = '(struct Node [(value i32/T) (children (array/T Node))])'
  const treeCases = []
  for (const path of ['app/tree', 'app/forest']) {
    for (const element of ['tree/Node', '(Nullable tree/Node)', '(array/T tree/Node)', '(Nullable (array/T tree/Node))']) {
      const array = `(array/T ${element})`
      const source = recursiveModule(path, tree, `
        (fn empty [] ${array} (array/literal ${element}))
        (fn count [(xs ${array})] i32/T (array/length xs))`)
      const imports = recursiveModule(path, tree, `
        (import/fn empty "tree" "empty" [] ${array})
        (import/fn count "tree" "count" [${array}] i32/T)
        (fn size [] i32/T (count (empty)))
        (fn cast [(v eq/T)] ${array} (ref/cast ${array} v))
        (fn matches [(v eq/T)] bool/T (ref/test ${array} v))`)
      treeCases.push({provider: new WebAssembly.Instance(source).exports, imports})
    }
  }
  for (const {provider, imports} of treeCases) {
    const {size, cast, matches} = new WebAssembly.Instance(imports, {tree: provider}).exports
    assert.equal(size(), 0)
    for (const {provider: another} of treeCases) {
      const xs = another.empty()
      assert.equal(matches(xs), Number(provider === another))
      if (provider === another) {
        assert.equal(cast(xs), xs)
      } else {
        assert.throws(() => cast(xs), WebAssembly.RuntimeError)
        for (const field of ['empty', 'count']) {
          const treeImports = {...provider, [field]: another[field]}
          assert.throws(() => new WebAssembly.Instance(imports, {tree: treeImports}), WebAssembly.LinkError)
        }
      }
    }
  }
  const mutation = recursiveModule('app/tree', tree, `
    (fn child [] tree/Node (new tree/Node 42 (array/literal tree/Node)))
    (fn required [(n tree/Node)] (array/T tree/Node) (array/literal tree/Node n))
    (fn optional [] (array/T (Nullable tree/Node))
      (array/literal (Nullable tree/Node) (ref/null tree/Node)))
    (fn get-required [(xs (array/T tree/Node))] tree/Node (array/get xs 0))
    (fn get-optional [(xs (array/T (Nullable tree/Node)))] (Nullable tree/Node) (array/get xs 0))
    (fn replace [(v eq/T) (n tree/Node)] tree/Node
      (match v
        ((:is (array/T (Nullable tree/Node)) xs)
          (do (array/set xs 0 (ref/nullable n)) (ref/require-non-null (array/get xs 0))))
        ((:is (array/T tree/Node) xs) (do (array/set xs 0 n) (array/get xs 0)))
        (_ n)))`)
  const m = new WebAssembly.Instance(mutation).exports
  const child = m.child()
  for (const [xs, get] of [[m.required(m.child()), m['get-required']], [m.optional(), m['get-optional']]]) {
    assert.notEqual(get(xs), child)
    assert.equal(m.replace(xs, child), child)
    assert.equal(get(xs), child)
  }
  // Identical program with an entry-local declaration provides the unmarked baseline, including the same compiler-generated debug names.
  const plain = build(declaration + ' (fn make [] Point (new Point 42)) (fn factory [] (FnRef Point) (ref/func make))')
  function typeSectionSize(bytes) {
    const dump = execFileSync('wasm-tools', ['objdump', '-'], {input: bytes, encoding: 'utf8'})
    return Number(/^\s*types\s*\|[^|]+\|\s*(\d+) bytes/m.exec(dump)[1])
  }
  console.log(`app/a + Point: type section ${typeSectionSize(plain)} → ${typeSectionSize(firstBytes)} bytes; binary ${plain.length} → ${firstBytes.length} bytes.`)

} finally {
  rmSync(work, {recursive: true, force: true})
}
