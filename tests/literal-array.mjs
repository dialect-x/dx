import assert from 'node:assert/strict'

const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'

/** Checks generated segments, chunk boundaries and reads from fresh arrays. */
export async function checkLiteralArrays(build) {
  await checkReads(build)
  await checkLargeLiterals(build)
}

async function checkLargeLiterals(build) {
  {
    // Generated segments survive startup and a drop of a user-defined segment.
    const count = 10001
    const payload = Array.from({length: count}, (_, i) => i - 513).join(' ')
    const program = await build(`(passive-data seed [42])
(global (mut initial) i32/T 0)
(fn packed [] byte-array/T (byte-array/literal ${payload}))
(fn repeated [] byte-array/T (byte-array/literal ${'511 -1 '.repeat(5001)}))
(fn load [] byte-array/T (byte-array/from-data seed 0 1))
(fn boot [] unit/T
  (do
    (global/set initial (+ (byte-array/get (load) 0) (byte-array/get (packed) 0)))
    (data/drop seed)))
(start boot)
(fn saved [] i32/T (global/get initial))
(fn size [(b byte-array/T)] i32/T (byte-array/length b))
(fn read [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn change [(b byte-array/T)] unit/T (byte-array/set b 0 0))
(export "packed" packed)
(export "repeated" repeated)
(export "load" load)
(export "saved" saved)
(export "size" size)
(export "read" read)
(export "change" change)
(fn main [] unit/T ())`)
    // Allow room for the host interface while excluding a second payload or per-byte stores.
    assert.ok(program.length < count + 2048, `large byte command grew to ${program.length} bytes`)
    const api = (await WebAssembly.instantiate(program)).instance.exports
    assert.equal(api.saved(), 42 + 255)
    assert.throws(() => api.load(), WebAssembly.RuntimeError)
    for (const make of [api.packed, api.repeated]) {
      const first = make()
      const second = make()
      assert.notEqual(first, second)
      api.change(first)
      assert.equal(api.read(first, 0), 0)
      assert.equal(api.read(make(), 0), 255)
      const length = make === api.packed ? count : 10002
      assert.equal(api.size(second), length)
      for (let i = 0; i < length; i++) {
        assert.equal(api.read(second, i), make === api.packed ? (i - 513) & 255 : 255)
      }
    }
  }
  {
    // The first element seeds the destination.
    // Index 10001 starts a second copy.
    const seen = []
    const host = {observe: n => { seen.push(n); return n }}
    const program = await build('(import std/text)\n' + observe + `
(struct Item [(n i32/T)])
(fn items [(x Item)] (array/T Item)
  (array/literal Item (new Item (observe 1)) ${'x '.repeat(9999)}
    (new Item (observe 2)) (new Item (observe 3)) x))
(fn make [] Item (new Item 0))
(fn at [(xs (array/T Item)) (i i32/T)] Item (array/get xs i))
(fn number [(x Item)] i32/T (get x n))
(fn bytes [(n i32/T)] byte-array/T
  (let pack (lambda [(last i32/T)] byte-array/T
    (byte-array/literal (observe -1) ${'0 '.repeat(9999)} (observe 256) (observe last)))
    (pack n)))
(fn byte [(xs byte-array/T) (i i32/T)] i32/T (byte-array/get xs i))
(fn early [] i32/T
  (do (byte-array/literal (observe 4) ${'0 '.repeat(9999)} (return 42) (observe 5)) 0))
(fn formatted [] i32/T (text/code-unit-length (text/format ${'"x" '.repeat(10001)})))
(export "items" items)
(export "make" make)
(export "at" at)
(export "number" number)
(export "bytes" bytes)
(export "byte" byte)
(export "early" early)
(export "formatted" formatted)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program, {host})
    const api = instance.exports
    const x = api.make()
    const items = api.items(x)
    assert.deepEqual(seen.splice(0), [1, 2, 3])
    for (const i of [1, 9999, 10002]) assert.equal(api.at(items, i), x)
    assert.deepEqual([0, 10000, 10001].map(i => api.number(api.at(items, i))), [1, 2, 3])
    const bytes = api.bytes(511)
    assert.deepEqual(seen.splice(0), [-1, 256, 511])
    assert.deepEqual([0, 9999, 10000, 10001].map(i => api.byte(bytes, i)), [255, 0, 0, 255])
    assert.equal(api.early(), 42)
    assert.deepEqual(seen, [4])
    assert.equal(api.formatted(), 10001)
  }
}

async function checkReads(build) {
  {
    const empty = await build('(fn main [] unit/T ())')
    const size = expr => `(fn size [] i32/T ${expr})
(export "size" size)
(fn main [] unit/T ())`
    assert.deepEqual(await build('(import std/source-map) (fn main [] unit/T ())'), empty)
    assert.deepEqual(await build('(import std/base64) (fn main [] unit/T ())'), empty)
    assert.deepEqual(await build('(import std/sha256) (fn main [] unit/T ())'), empty)
    const packed = '(byte-array/literal 0 1 2 3 4 5 6 7 8 9 10 11 255)'
    assert.deepEqual(await build(`(fn dead [] byte-array/T ${packed}) (fn main [] unit/T ())`), empty)
    assert.deepEqual(await build(`(fn main [] unit/T (do ${packed} ()))`), empty)
    assert.deepEqual(await build(size(`(byte-array/length ${packed})`)), await build(size('13')))
    for (const [read, value] of [['byte-array/get', '255'], ['byte-array/get-signed', '-1']]) {
      assert.deepEqual(await build(size(`(${read} ${packed} 12)`)), await build(size(value)))
    }
    const large = `(array/literal i32/T ${'1 '.repeat(10000)} 2)`
    assert.deepEqual(await build(`(fn main [] unit/T (do ${large} ()))`), empty)
    assert.deepEqual(await build(size(`(array/length ${large})`)), await build(size('10001')))
    assert.deepEqual(await build(size(`(array/get ${large} 10000)`)), await build(size('2')))
    const two = await build(size('2'))
    for (const [literal, length] of [
      ['(array/literal i32/T 40 2)', 'array/length'],
      ['(byte-array/literal 40 2)', 'byte-array/length']
    ]) {
      assert.deepEqual(await build(`(fn main [] unit/T (do ${literal} ()))`), empty)
      assert.deepEqual(await build(size(`(${length} ${literal})`)), two)
    }
    assert.deepEqual(await build(size('(array/get (array/literal i32/T 40 2) 1)')), two)
    const reads = await build(observe + `(global (mut value) i32/T 42)
(fn pick [] i32/T
  (array/get (array/literal i32/T (observe 1) (global/get value)
    (do (global/set value 7) (observe 2))) 1))
(fn packed [] i32/T
  (+ (byte-array/get (byte-array/literal -1 (observe 3)) 0)
    (byte-array/get-signed (byte-array/literal (observe 4) 511) 1)))
(fn bounds [(n i32/T)] i32/T (array/get (array/literal i32/T (observe 5)) n))
(fn singleton [(i i32/T)] i32/T
  (let slot (array/literal i32/T (observe 11))
    (do (array/set slot i (observe 12)) (array/get slot 0))))
(fn invalid-singleton [] i32/T
  (let slot (array/literal i32/T (observe 13))
    (do (array/get slot 1) 42)))
(fn overwritten [(n i32/T)] i32/T
  (let slot (array/literal i32/T (i32/div (observe 14) n))
    (do (array/set slot 0 (observe 15)) (array/get slot 0))))
(export "singleton" singleton)
(export "invalidSingleton" invalid-singleton)
(export "overwritten" overwritten)
(fn invalid [] i32/T (byte-array/get (byte-array/literal (observe 6)) 1))
(fn trapped [(n i32/T)] i32/T
  (array/get (array/literal i32/T (observe 7) (i32/div 42 n) (observe 8)) 0))
(fn length [(n i32/T)] i32/T
  (byte-array/length (byte-array/literal (observe 9) (i32/div 1 n) (observe 10))))
(export "length" length)
(fn call [] i32/T
  (apply (array/get (array/literal (-> i32/T) (lambda [] 42) (lambda [] 0)) 0)))
(export "pick" pick)
(export "packed" packed)
(export "bounds" bounds)
(export "invalid" invalid)
(export "trapped" trapped)
(export "call" call)
(fn main [] unit/T ())`)
    const trace = []
    const read = (await WebAssembly.instantiate(reads, {
      host: {observe: n => { trace.push(n); return n }}
    })).instance.exports
    assert.equal(read.pick(), 42)
    assert.equal(read.pick(), 7)
    assert.equal(read.packed(), 254)
    assert.equal(read.bounds(0), 5)
    assert.throws(() => read.bounds(-1), WebAssembly.RuntimeError)
    assert.throws(() => read.invalid(), WebAssembly.RuntimeError)
    assert.throws(() => read.trapped(0), WebAssembly.RuntimeError)
    assert.equal(read.call(), 42)
    assert.equal(read.trapped(1), 7)
    assert.deepEqual(trace.splice(0), [1, 2, 1, 2, 3, 4, 5, 5, 6, 7, 7, 8])
    assert.throws(() => read.length(0), WebAssembly.RuntimeError)
    assert.equal(read.length(1), 3)
    assert.deepEqual(trace.splice(0), [9, 9, 10])
    assert.equal(read.singleton(0), 12)
    assert.throws(() => read.singleton(-1), WebAssembly.RuntimeError)
    assert.throws(() => read.invalidSingleton(), WebAssembly.RuntimeError)
    assert.throws(() => read.overwritten(0), WebAssembly.RuntimeError)
    assert.equal(read.overwritten(1), 15)
    assert.deepEqual(trace, [11, 12, 11, 12, 13, 14, 14, 15])
    const live = await build(`(passive-data seed [1 2 3 4])
(fn check [] bool/T
  (let/* [
    (a (array/literal i32/T 1))
    (b (array/literal i32/T 1))
    (x (byte-array/literal 1))
    (y (byte-array/literal 1))]
    (do (array/set a 0 2) (byte-array/set x 0 3)
      (and (! (ref/same a b)) (! (ref/same x y))
        (= (array/get b 0) 1) (= (byte-array/get y 0) 1)))))
(fn from-array [(n i32/T)] unit/T (do (array/from-data i32/T seed 0 n) ()))
(fn from-bytes [(n i32/T)] unit/T (do (byte-array/from-data seed 0 n) ()))
(fn repeat-array [(n i32/T)] unit/T (do (array/repeat 0 n) ()))
(fn repeat-bytes [(n i32/T)] unit/T (do (byte-array/repeat 0 n) ()))
(export "check" check)
(export "fromArray" from-array)
(export "fromBytes" from-bytes)
(export "repeatArray" repeat-array)
(export "repeatBytes" repeat-bytes)
(fn main [] unit/T ())`)
    const api = (await WebAssembly.instantiate(live)).instance.exports
    assert.equal(api.check(), 1)
    for (const fn of [api.fromArray, api.fromBytes, api.repeatArray, api.repeatBytes]) {
      fn(1)
      assert.throws(() => fn(-1), WebAssembly.RuntimeError)
    }
  }
  {
    for (const [ty, op, value] of [
      ['(array/T i32/T)', 'array/length', '(array/literal i32/T 1)'],
      ['arrayref', 'array/length', '(array/literal i32/T 2)'],
      ['byte-array/T', 'byte-array/length', '(byte-array/literal 3)'],
      ['text/T', 'text/code-unit-length', '"dx"']
    ]) {
      const probe = body => `(fn size [(xs ${ty})] i32/T (${op} xs))
(fn probe [(xs ${ty})] unit/T ${body})
(export "probe" probe)
(fn main [] unit/T ())`
      const program = probe('(do (size xs) ())')
      assert.deepEqual(await build(program), await build(probe('()')))
      const result = ty === 'arrayref' ? '(array/T i32/T)' : ty
      const bytes = await build(program + `
(fn sample [] ${result} ${value})
(export "sample" sample)`)
      const {instance} = await WebAssembly.instantiate(bytes)
      instance.exports.probe(instance.exports.sample())
    }
    const lengths = await build(observe + `(fn checked [(xs (Nullable byte-array/T))] unit/T
  (do (byte-array/length (do (observe 1) (ref/require-non-null xs))) (observe 2) ()))
(fn at [(i i32/T)] unit/T
  (do (text/code-unit-length (array/get (array/literal text/T "a") (observe i))) ()))
(export "checked" checked)
(export "at" at)
(fn main [] unit/T ())`)
    const trace = []
    const api = (await WebAssembly.instantiate(lengths, {
      host: {observe: n => { trace.push(n); return n }}
    })).instance.exports
    assert.throws(() => api.checked(null), WebAssembly.RuntimeError)
    api.at(0)
    assert.throws(() => api.at(3), WebAssembly.RuntimeError)
    assert.deepEqual(trace, [1, 0, 3])
  }
}
