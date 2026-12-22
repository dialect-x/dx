// Check a pair object and its two-field Wasm calling convention independently.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fixture} from './fixture.mjs'

const work = mkdtempSync(join(tmpdir(), 'dx-generic-records-'))
try {
  const {build, peer, variants: optimizedImages} = fixture(work)
  const compile = source => new WebAssembly.Module(build('(import std/pair :as p) ' + source))
  // The result vector and raw Wasm parameter widths match in all three signatures.
  // Only the dX marker distinguishes the boolean positions.
  const splitTypes = `(type/alias Flag bool/T) (type/alias P (p/T i32/T i64/T))`
  const splitSource = `
    ${splitTypes}
    (fn split [(b Flag) (n i32/T)] P
      (p/make (if b n 0) (i64/literal "9007199254740993")))
    (fn integers [(b i32/T) (n i32/T)] P (split (!= b 0) n))
    (fn swapped [(n i32/T) (b Flag)] P (split b n))
    (export/values "pick" split)
    (export/values "ints" integers)
    (export/values "other" swapped)`
  const clientSource = `
    ${splitTypes}
    (import/values split "p" "pick" [bool/T i32/T] P)
    (export "alias" split)
    (export/values "again" split)
    (fn factory [] non-null-funcref (ref/values split))
    (fn raw [] non-null-funcref (ref/func split))
    (fn direct [(b Flag)] i32/T (get (split b 17) first))
    (fn tail [(b Flag) (n i32/T)] P
      (if (= n 0) (split b 42) (tail b (- n 1))))
    (export/values "loop" tail)
    (table slots funcref 1 :init (ref/values split))
    (export "slots" (table slots))
    (fn indirect [(b Flag)] P (table/call-values slots 0 [Flag i32/T] P b 19))
    (export/values "through" indirect)`
  const splitProvider = new WebAssembly.Instance(compile(splitSource)).exports
  const splitClient = compile(clientSource)
  const link = pick => new WebAssembly.Instance(splitClient, {p: {pick}}).exports
  const split = link(splitProvider.pick)
  const wide = 9007199254740993n
  assert.equal(split.direct(0), 0)
  assert.equal(split.direct(1), 17)
  assert.equal(split.alias, split.again)
  assert.equal(split.alias, split.factory())
  assert.equal(split.alias, split.raw())
  assert.equal(split.alias, split.slots.get(0))
  assert.deepEqual(split.loop(-1, 1000000), [42, wide])
  assert.deepEqual(split.through(2), [19, wide])
  assert.deepEqual(link(split.again).alias(1, -7), [-7, wide])
  for (const wrong of [splitProvider.ints, splitProvider.other]) {
    assert.throws(() => link(wrong), WebAssembly.LinkError)
    split.slots.set(0, wrong)
    assert.throws(() => split.through(1), WebAssembly.RuntimeError)
  }
  const integerClient = compile('(import/values pick "p" "pick" [i32/T i32/T] (p/T i32/T i64/T))')
  assert.throws(() => new WebAssembly.Instance(integerClient, {p: splitProvider}), WebAssembly.LinkError)
  const observed = []
  const js = link((flag, n) => { observed.push([flag, n]); return [n, wide] })
  assert.deepEqual(js.again(-2147483648, 23), [23, wide])
  assert.deepEqual(js.through(0), [19, wide])
  assert.deepEqual(observed, [[1, 23], [0, 19]])
  const provider = new WebAssembly.Instance(compile(`
    (type/alias P (p/T i32/T i64/T))
    (fn make [(x i32/T)] P (p/make x (i64/literal "9007199254740993")))
    (export/values "values" make)`)).exports
  const module = compile(`
    (type/alias P (p/T i32/T i64/T))
    (import/fn make "p" "make" [i32/T] P)
    (import/values split "p" "values" [i32/T] P)
    (export "record" make)
    (export/values "converted" make)
    (export/values "raw" split)
    (fn forward [(x i32/T)] P (make x))
    (fn pack [(x i32/T)] P (split x))
    (export/values "tail" forward)
    (table slots funcref 1 :init (ref/values make))
    (fn indirect [(x i32/T)] P (table/call-values slots 0 [i32/T] P x))
    (fn callback [] (FnRef i32/T P) (ref/func make))
    (fn first [(xs P)] i32/T (get xs first))`)
  const item = provider.make(42)
  let calls = 0
  const {record, converted, raw, forward, pack, tail, first, indirect, callback} = new WebAssembly.Instance(module, {
    p: {make(n) { assert.equal(n, 42); calls++; return item }, values: provider.values},
  }).exports
  assert.equal(record(42), item)
  assert.equal(forward(42), item)
  assert.deepEqual(converted(42), [42, 9007199254740993n])
  assert.deepEqual(tail(42), [42, 9007199254740993n])
  assert.equal(first(indirect(42)), 42)
  assert.equal(callback()(42), item)
  assert.equal(calls, 6)
  assert.deepEqual(raw(17), [17, 9007199254740993n])
  assert.equal(first(pack(31)), 31)
  const instantiate = p => new WebAssembly.Instance(module, {p})
  instantiate({make: provider.make, values: provider.values})
  assert.throws(() => instantiate({make: provider.values, values: provider.values}), WebAssembly.LinkError)
  assert.throws(() => instantiate({make: provider.make, values: provider.make}), WebAssembly.LinkError)

  // Both sides of a single entry need conversion.
  // Preserve the wide neighbor.
  const flagProvider = new WebAssembly.Instance(compile(`
    (fn pick [(b bool/T)] (p/T i64/T bool/T)
      (p/make (i64/literal "9007199254740993") b))
    (export/values "split" pick)`)).exports
  const flagClient = compile(`
    (import/values pick "p" "split" [bool/T] (p/T i64/T bool/T))
    (export/values "pick" pick)`)
  const connectFlags = p => new WebAssembly.Instance(flagClient, {p}).exports
  assert.deepEqual(connectFlags(flagProvider).pick(-7), [wide, 1])
  const flagHost = connectFlags({split(b) {
    assert.equal(b, 1)
    return [wide, -2147483648]
  }})
  assert.deepEqual(flagHost.pick(42), [wide, 1])
  assert.deepEqual(connectFlags({split: flagHost.pick}).pick(1), [wide, 1])

  const cases = [
    ['bool/T i32/T', 'true 42', [1, 42]],
    ['i32/T bool/T', '-7 true', [-7, 1]],
    ['bool/T bool/T', 'true true', [1, 1]],
    ['i32/T i32/T', '-7 42', [-7, 42]],
  ]
  const variants = cases.map(([args, fields]) => new WebAssembly.Instance(compile(`
    (type/alias P (p/T ${args}))
    (fn make [] P (p/make ${fields}))
    (export/values "split" make)
    (fn cast [(x eq/T)] P (ref/cast P x))`)).exports)
  for (const [i, [args, , expected]] of cases.entries()) {
    const [left, right] = args.split(' ')
    const consumer = compile(`
      (type/alias P (p/T ${args}))
      (import/fn make "p" "make" [] P)
      (fn read [] P (make))
      (export/values "unpack" make)`)
    const client = compile(`
      (type/alias P (p/T ${args}))
      (import/values read "p" "split" [] P)
      (export "alias" read)
      (export/values "again" read)
      (fn factory [] non-null-funcref (ref/values read))
      (table slots funcref 1 :init (ref/values read))
      (export "slots" (table slots))
      (fn direct [] P (read))
      (fn indirect [] P (table/call-values slots 0 [] P))
      (export/values "through" indirect)
      (fn tail [(n i32/T)] P (if (= n 0) (read) (tail (- n 1))))
      (export/values "loop" tail)
      (fn first [(v P)] ${left} (get v first))
      (fn second [(v P)] ${right} (get v second))`)
    const connect = p => new WebAssembly.Instance(client, {p}).exports
    let count = 0
    const api = connect({split() { count++; return [-7, 42] }})
    assert.equal(api.alias, api.again)
    assert.equal(api.alias, api.factory())
    assert.equal(api.alias, api.slots.get(0))
    const fields = v => [api.first(v), api.second(v)]
    assert.deepEqual(fields(api.direct()), expected)
    assert.deepEqual(fields(api.indirect()), expected)
    assert.deepEqual(api.through(), expected)
    assert.deepEqual(api.alias(), expected)
    assert.deepEqual(api.loop(1000000), expected)
    assert.equal(count, 5)
    assert.deepEqual(connect({split: () => [0, 0]}).again(), [0, 0])
    for (const [j, p] of variants.entries()) {
      const item = p.make()
      if (i === j) {
        new WebAssembly.Instance(consumer, {p})
        const object = new WebAssembly.Instance(consumer, {p: {make: () => item}}).exports
        assert.equal(object.read(), item)
        assert.deepEqual(object.unpack(), expected)
        assert.equal(variants[i].cast(item), item)
        assert.deepEqual(connect(p).again(), expected)
      } else {
        assert.throws(() => new WebAssembly.Instance(consumer, {p}), WebAssembly.LinkError)
        assert.throws(() => variants[i].cast(item), WebAssembly.RuntimeError)
        assert.throws(() => connect(p), WebAssembly.LinkError)
        api.slots.set(0, p.split)
        assert.throws(() => api.indirect(), WebAssembly.RuntimeError)
      }
    }
    if (left === 'bool/T' && right === 'i32/T') {
      // Bypass the import wrapper to exercise normalization at the table call.
      const binary = execFileSync('wasm-tools', ['parse', '-'], {input: `(module
        (rec (type $s (func (result i32 i32))) (type (func (param i64 i32))))
        (func (export "raw") (type $s) i32.const -7 i32.const 42))`})
      api.slots.set(0, new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.raw)
      assert.deepEqual(fields(api.indirect()), expected)
    }
  }
  const tags = new Map([['app/id', '(struct (Id Tag) [(mut value i32/T)])']])
  const phantom = type => new WebAssembly.Instance(new WebAssembly.Module(build(`
    (import app/id)
    (type/alias Id (id/Id ${type}))
    (fn make [] Id (new Id 5))
    (fn bump [(v eq/T)] i32/T
      (match v
        ((:is Id id) (do (set id value (+ (get id value) 1)) (get id value)))
        (_ -1)))`, tags))).exports
  const ints = phantom('i32/T')
  const flags = phantom('bool/T')
  const id = ints.make()
  assert.equal(flags.bump(id), -1)
  assert.equal(ints.bump(id), 6)
  assert.equal(ints.bump(id), 7)
  // Every outer type below is a one-field record.
  // Its argument never appears in storage, so a successful link cannot rely on the field layout.
  const libs = new Map([
    ['app/a', '(struct Node [(tail (Nullable Node))]) (fn/type Read (FnRef i32/T)) (fn/type Next (FnRef i32/T))'],
    ['app/b', '(struct Node [(tail (Nullable Node))]) (fn/type Read (FnRef i32/T))'],
    ['app/tag', '(struct (Tag A) [(value i32/T)]) (enum (Mark A) (Only))'],
  ])
  function tagged(alias, consumer, compile = build) {
    const refArgs = [
      '(FnRef extern/T)', '(FnRef [])', '(FnRef [i32/T i64/T])',
      'text/T', 'byte-array/T', '(Nullable text/T)', '(array/T text/T)',
      `${alias}/Node`, `(Nullable ${alias}/Node)`, '(Nullable b/Node)',
      `(array/T (Nullable ${alias}/Node))`, `(Nullable (array/T ${alias}/Node))`,
      `(t/Mark ${alias}/Node)`, '(t/Mark b/Node)', `(t/Tag ${alias}/Node)`,
      '(FnRef i32/T bool/T)', '(FnRef bool/T i32/T)', '(-> i32/T bool/T)',
      '(Nullable (FnRef i32/T bool/T))', `(FnRef ${alias}/Node bool/T)`, '(FnRef b/Node bool/T)',
      '(FnRef (FnRef i32/T) bool/T i32/T)', '(FnRef (FnRef i32/T bool/T) i32/T)',
      `${alias}/Read`, `${alias}/Next`, 'b/Read', '(FnRef i32/T)',
      `(Nullable ${alias}/Read)`, '(Nullable b/Read)',
    ]
    const declarations = refArgs.map((arg, i) => {
      const type = `(t/Tag ${arg})`
      return consumer
        ? `(import/fn factory${i} "p" "make${i}" [] ${type})
           (fn make${i} [] ${type} (factory${i}))
           (fn check${i} [(v eq/T)] bool/T (ref/test ${type} v))`
        : `(fn make${i} [] ${type} (new ${type} ${i}))`
    })
    return new WebAssembly.Module(compile(`
      (import app/a :as ${alias}) (import app/b :as b) (import app/tag :as t)
      ${declarations.join('\n')}`, libs))
  }
  const producers = new WebAssembly.Instance(tagged('a', false)).exports
  const clients = tagged('left', true)
  const checks = new WebAssembly.Instance(clients, {p: producers}).exports
  const names = Object.keys(producers)
  if (peer) {
    const reference = source => new WebAssembly.Module(peer('(import std/pair :as p) ' + source))
    const otherFlags = new WebAssembly.Instance(reference(splitSource)).exports
    const otherClient = reference(clientSource)
    for (const [client, provider] of [[splitClient, otherFlags], [otherClient, splitProvider]]) {
      const connect = pick => new WebAssembly.Instance(client, {p: {pick}}).exports
      assert.deepEqual(connect(provider.pick).alias(1, 42), [42, wide])
      for (const wrong of [provider.ints, provider.other]) {
        assert.throws(() => connect(wrong), WebAssembly.LinkError)
      }
    }
    const other = new WebAssembly.Instance(tagged('a', false, peer)).exports
    for (const [client, p] of [[clients, other], [tagged('left', true, peer), producers]]) {
      const linked = new WebAssembly.Instance(client, {p}).exports
      for (const name of names) assert.equal(linked['check' + name.slice(4)](p[name]()), 1)
    }
  }
  for (const [i, name] of names.entries()) {
    const index = Number(name.slice(4))
    for (const field of names) {
      assert.equal(checks[`check${index}`](producers[field]()), Number(name === field))
    }
    assert.equal(checks[`check${index}`](checks[name]()), 1)
    const p = {...producers, [name]: producers[names[(i + 1) % names.length]]}
    assert.throws(() => new WebAssembly.Instance(clients, {p}), WebAssembly.LinkError)
  }
  // Exercise the compact path with phantom arguments whose runtime record layout is identical.
  const chain = (leaf, depth) => '(FnRef i32/T '.repeat(depth) + leaf + ')'.repeat(depth)
  const deepTag = (left, right, consumer) => {
    const long = 'Marker' + 'x'.repeat(64)
    const wideArgs = '(FnRef ' + 'i32/T '.repeat(72)
    const leaves = [
      'i32/T', 'bool/T', left + '/Node', right + '/Node',
      wideArgs + 'i32/T)', wideArgs + 'bool/T)',
      left + '/' + long + 'A', left + '/' + long + 'B',
    ]
    const deepLibs = new Map(libs)
    deepLibs.set('app/a', deepLibs.get('app/a') + ' (struct ' + long + 'A []) (struct ' + long + 'B [])')
    const imports = consumer
      ? '(import app/tag :as t) (import app/b :as ' + right + ') (import app/a :as ' + left + ')'
      : '(import app/a :as ' + left + ') (import app/b :as ' + right + ') (import app/tag :as t)'
    const declarations = leaves.map((leaf, i) => {
      const type = '(t/Tag ' + chain(leaf, 48) + ')'
      return consumer
        ? '(import/fn factory' + i + ' "p" "make' + i + '" [] ' + type + ') ' +
          '(fn read' + i + ' [] i32/T (get (factory' + i + ') value)) ' +
          '(fn check' + i + ' [(x eq/T)] bool/T (ref/test ' + type + ' x)) ' +
          '(fn cast' + i + ' [(x eq/T)] i32/T (get (ref/cast ' + type + ' x) value))'
        : '(fn make' + i + ' [] ' + type + ' (new ' + type + ' ' + (i + 10) + '))'
    })
    const padding = consumer ? '(fn pad [] (array/T bool/T) (array/literal bool/T))' : ''
    if (consumer) declarations.reverse()
    return build([imports, padding, ...declarations].join('\n'), deepLibs)
  }
  const deepProviders = optimizedImages(deepTag('a', 'b', false))
  const deepClients = optimizedImages(deepTag('first', 'second', true))
  for (const provider of deepProviders) {
    const p = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    const objects = Object.keys(p).map(name => p[name]())
    for (const consumer of deepClients) {
      const module = new WebAssembly.Module(consumer)
      const linked = new WebAssembly.Instance(module, {p}).exports
      for (const [i, value] of objects.entries()) {
        assert.equal(linked['read' + i](), i + 10)
        assert.equal(linked['cast' + i](value), i + 10)
        for (const [j, other] of objects.entries()) {
          assert.equal(linked['check' + i](other), Number(i === j))
          if (i !== j) {
            assert.throws(() => linked['cast' + i](other), WebAssembly.RuntimeError)
            assert.throws(() => new WebAssembly.Instance(module, {p: {...p, ['make' + i]: p['make' + j]}}),
              WebAssembly.LinkError)
          }
        }
      }
    }
  }

  const ring = (leaf, consumer) => {
    const declarations = [
      '(struct (Head A) [(tail (Nullable (Tail A))) (value i32/T)])',
      '(struct (Tail A) [(head (Nullable (Head A)))])',
    ]
    const types = new Map([['app/ring', (consumer ? declarations.reverse() : declarations).join(' ')]])
    const argument = chain(leaf, 48)
    const local = '(import app/ring :as ' + (consumer ? 'r' : 'maker') + ')'
    const marker = '(' + (consumer ? 'r' : 'maker') + '/Head ' + argument + ')'
    return build(local + (consumer
      ? '(import/fn make "provider" "make" [] ' + marker + ') ' +
        '(fn read [] i32/T (get (make) value)) ' +
        '(fn accepts [(x eq/T)] bool/T (ref/test ' + marker + ' x))'
      : '(fn make [] ' + marker + ' (new ' + marker + ' (ref/null (maker/Tail ' + argument + ')) 37))'), types)
  }
  const rings = optimizedImages(ring('i32/T', false))
  const otherRings = optimizedImages(ring('bool/T', false))
  for (const client of optimizedImages(ring('i32/T', true))) {
    const module = new WebAssembly.Module(client)
    for (const producer of rings) {
      const provider = new WebAssembly.Instance(new WebAssembly.Module(producer)).exports
      const use = new WebAssembly.Instance(module, {provider}).exports
      assert.equal(use.read(), 37)
      assert.equal(use.accepts(provider.make()), 1)
      for (const other of otherRings) {
        const wrong = new WebAssembly.Instance(new WebAssembly.Module(other)).exports
        assert.equal(use.accepts(wrong.make()), 0)
        assert.throws(() => new WebAssembly.Instance(module, {provider: wrong}), WebAssembly.LinkError)
      }
    }
  }

  // Retaining every wrapper in a callback signature must not duplicate the entire argument chain.
  const nested = '(-> (o/T '.repeat(256) + '(-> i32/T)' + ') i32/T)'.repeat(256)
  const small = build('(import std/option :as o) (fn use [(x ' + nested + ')] unit/T ())')
  assert(small.length < 65536, 'Nested option markers occupied ' + small.length + ' bytes')
  new WebAssembly.Module(small)

  const callbacks = new Map([['app/box', '(struct (T A) [(value A)])']])
  const callbackModule = src => new WebAssembly.Module(build('(import app/box) ' + src, callbacks))
  const producer = new WebAssembly.Instance(callbackModule(`
    (fn positive [(x i32/T)] bool/T (> x 0))
    (fn wrap [] (box/T (FnRef i32/T bool/T)) (new (box/T (FnRef i32/T bool/T)) (ref/func positive)))`)).exports
  const caller = new WebAssembly.Instance(callbackModule(`
    (import/fn wrap "p" "wrap" [] (box/T (FnRef i32/T bool/T)))
    (fn run [(n i32/T)] bool/T (apply (get (wrap) value) n))`), {p: producer}).exports
  assert.equal(caller.run(-1), 0)
  assert.equal(caller.run(7), 1)
  const swapped = callbackModule('(import/fn wrap "p" "wrap" [] (box/T (FnRef bool/T i32/T)))')
  assert.throws(() => new WebAssembly.Instance(swapped, {p: producer}), WebAssembly.LinkError)
  // Use Wasmtime for continuation type declarations; Node lacks stack switching.
  const signatures = ['(cont/T i32/T bool/T)', '(cont/T bool/T i32/T)', '(FnRef i32/T bool/T)', '(-> i32/T bool/T)']
  const continuationSource = signatures.map((sig, i) => `
    (fn tag${i} [] eq/T (eq/of-ref (new (t/Tag ${sig}) 0)))`).join('\n')
  const target = '(t/Tag (cont/T i32/T bool/T))'
  const probeBytes = build(`(import app/tag :as t) ${continuationSource}
    (fn probe [] i32/T (match (tag0)
      ((:is ${target} _) (if (or (ref/test ${target} (tag1))
        (or (ref/test ${target} (tag2)) (ref/test ${target} (tag3)))) -1 42))
      (_ 0)))`, libs)
  const probePath = join(work, 'probe.wasm')
  writeFileSync(probePath, probeBytes, {flag: 'wx'})
  const probe = execFileSync('wasmtime', ['run', '-W', 'stack-switching=y', '--invoke', 'probe', probePath],
    {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']})
  assert.equal(probe.trim(), '42')
  const typeSize = arg => {
    const bytes = build(`
      (import app/a) (import app/tag :as t)
      (fn keep [(x a/Node)] a/Node x)
      (fn make [] (t/Tag ${arg}) (new (t/Tag ${arg}) 1))`, libs)
    return Number(/^\s*types\s*\|[^|]+\|\s*(\d+) bytes/m.exec(
      execFileSync('wasm-tools', ['objdump', '-'], {input: bytes, encoding: 'utf8'}))[1])
  }
  console.log(`Phantom Tag type section: i32 ${typeSize('i32/T')} bytes, nullable app/a Node ${typeSize('(Nullable a/Node)')} bytes.`)
} finally {
  rmSync(work, {recursive: true, force: true})
}
