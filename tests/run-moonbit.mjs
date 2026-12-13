import {checkBase64} from './base64.mjs'
import {checkProjectedArrays} from './projected-arrays.mjs'
import {checkReferenceArrays} from './reference-arrays.mjs'
import {checkIterators} from './iterators.mjs'
import {checkTrees} from './trees.mjs'
import {checkProcess} from './process.mjs'
import {checkArgs} from './args.mjs'
import {checkRandom} from './random.mjs'
import assert from 'node:assert/strict'
import {checkDataRuns} from './data-runs.mjs'
import {checkTraitObjects} from './trait-objects.mjs'
import {readdirSync, readFileSync} from 'node:fs'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {fixtureCompiler} from '../tools/moonbit.mjs'
import {checkSimdArithmetic, checkSimdComparisons, checkSimdShifts, checkSimdBits, checkBytePermutations, checkRelaxedLaneSelect, checkSaturatingArithmetic, checkNarrowVectorLoads, checkVectorMemoryLanes, checkVectorWidening, checkVectorNarrowing, checkVectorPairSums, checkFloatUnary, checkFloatMinMax, checkRelaxedMultiplyAdd, checkIntegerUnary, checkVectorConversions, checkRelaxedTruncation, checkRelaxedProducts} from './simd-arithmetic.mjs'
import {checkFunctionInterface, checkFunctionSections, checkTypeSection, checkWasmSections} from './wasm-sections.mjs'
import {checkBinaryEmission} from './binary-emission.mjs'
import {checkStreamingUtf8, checkUtf8} from './utf8.mjs'
import {checkWide, checkNativeWide, checkModuleOperators} from './wide.mjs'
import {checkPackedReferences} from './packed-references.mjs'
import {checkExternReferences} from './extern-references.mjs'
import {checkByteFields} from './byte-fields.mjs'
import {checkElementSegments} from './wasm-elements.mjs'
import {checkCsv} from './csv.mjs'
import {checkJsonRpc} from './jsonrpc.mjs'
import {checkWebSocket} from './websocket.mjs'
import {checkJson} from './json.mjs'
import {checkTextFields} from './text-fields.mjs'
import {checkScopedFile} from './scoped-file.mjs'
import {checkDirectory} from './directory.mjs'
import {checkStdinLines} from "./stdin-lines.mjs"

const work = process.argv[2]
const compile = fixtureCompiler(work)

{
  const source = '(import example :as e) (fn run [] i32/T (e/read))'
  const inputs = body => new Map([['example', body]])
  const run = body => new WebAssembly.Instance(new WebAssembly.Module(compile(source, inputs(body)))).exports.run()
  assert.equal(run('(fn read [] i32/T 10)'), 10)
  assert.throws(() => run('(fn read [] i32/T false)'), /example:1:19: function result expects i32\/T, got bool\/T/)
  assert.equal(run('(fn read [] i32/T 11)'), 11)
}

{
  const wasm = compile(`(import std/ascii :as a)
(fn whitespace [(code i32/T)] bool/T (a/is-whitespace code))
(fn digit [(code i32/T)] bool/T (a/is-digit code))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
  const spaces = new Set([9, 10, 11, 12, 13, 32])
  const digits = new Set(Array.from('0123456789', c => c.charCodeAt(0)))
  for (const code of [...Array(128).keys(), -2147483648, -1, 160, 0x660, 0xff10, 2147483647]) {
    assert.equal(api.whitespace(code), Number(spaces.has(code)), `whitespace ${code}`)
    assert.equal(api.digit(code), Number(digits.has(code)), `digit ${code}`)
  }
}

{
  const source = `(import helpers :as h)
(import/fn visit "m" "visit" [i32/T] i32/T)
(struct (Mapper A B) [(first i32/T) (callback (-> A B)) (seed A) (last i32/T)])
(fn mapper [(bias i32/T)] i32/T
  (let m (new Mapper (visit 1) (lambda [x] (visit (+ x bias))) (visit 40) (visit 3))
    (apply (get m callback) (get m seed))))
(enum (Action A B) (Map (-> A B) A))
(fn action [] i32/T
  (match (variant Action Map h/id (visit 17)) ((Map f x) (f x))))
(fn (invoke T U) [(callback (-> T U)) (item T)] U (callback item))
(fn (id T) [(v T)] T v)
(fn imported [] i32/T (let x (invoke h/id 42) x))
(fn shadow [(bias i32/T)] i32/T
  (let id (lambda [(x i32/T)] (+ x bias))
    (let run (lambda [] (let y (invoke id 41) y)) (run))))`
  const modules = new Map([['helpers', '(fn (id T) [(v T)] T v)']])
  const visits = []
  const {imported, shadow, mapper, action} = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules)), {
    m: {visit(n) { visits.push(n); return n }},
  }).exports
  assert.equal(imported(), 42)
  assert.equal(shadow(3), 44)
  assert.equal(mapper(2), 42)
  assert.deepEqual(visits.splice(0), [1, 40, 3, 42])
  assert.equal(action(), 17)
  assert.deepEqual(visits, [17])
}

{
  const depth = 512
  const nested = '(if flag (variant o/T None) '.repeat(depth) + '(variant o/T Some 42)' + ')'.repeat(depth)
  const source = `(import std/result :as r)
(import std/option :as o)
(fn deep [(flag bool/T)] i32/T
  (match ${nested} ((None) 0) ((Some n) n)))
(import/fn visit "m" "visit" [i32/T] i32/T)
(fn pick [(flag i32/T)] i32/T
  (match (select (variant r/T Ok (visit 10))
      (variant r/T Err (visit 20)) (!= (visit flag) 0))
    ((Ok n) n)
    ((Err e) e)))
(struct (Tagged V Tag) [(value V)])
(fn record [(flag bool/T)] i32/T
  (let existing (new (Tagged i32/T bool/T) 8)
    (get (if flag (new Tagged (visit 17)) existing) value)))
(fn (invoke T U) [(callback (-> T U)) (item T)] U (callback item))
(fn (compose A B C) [(g (-> B C)) (f (-> A B)) (x A)] C (g (f x)))
(fn composed [(bias i32/T)] i32/T
  (compose
    (lambda [b] (if b (visit bias) 0))
    (lambda [a] (= (visit a) 41))
    (visit 41)))
(fn captured-arm [(n i32/T)] i32/T
  (let outcome
    (match (variant o/T Some n)
      ((Some bias) (invoke (lambda [x] (+ bias x)) 41))
      ((None) 0))
    outcome))
(fn closure [(bias i32/T)] i32/T
  (invoke (lambda [x] (visit (+ x bias))) (visit 41)))
(struct (History T) [(first (o/T T)) (second (o/T T)) (seed T)])
(fn history [] i32/T
  (get (new History (empty-after 1) (variant o/T None) (visit 42)) seed))
(fn stop-history [] i32/T
  (get (new History (empty-after 1) (stop-after 2) (visit 42)) seed))
(fn (empty-after T) [(marker i32/T)] (o/T T)
  (do (visit marker) (variant o/T None)))
(fn (last T) [(first (o/T T)) (middle i32/T) (third (o/T T)) (final T)] T final)
(fn operands [] i32/T
  (last (empty-after 1) (visit 2) (empty-after 3) (visit 4)))
(fn (stop-after T) [(marker i32/T)] (o/T T)
  (do (visit marker) (trap)))
(fn stopped [] i32/T
  (last (empty-after 1) (visit 2) (stop-after 3) (visit 4)))
(fn (failure A E) [(code E)] (r/T A E) (variant r/T Err code))
(fn (success A E) [(item A)] (r/T A E) (variant r/T Ok item))
(fn factory [(n i32/T)] i32/T
  (match
    (match (visit n)
      (0 (failure (= (visit 3) 3)))
      (_ (success (visit 42))))
    ((Ok x) x)
    ((Err e) (if e -1 0))))
(fn guarded [(n i32/T)] i32/T
  (match
    (match (variant o/T Some (visit n))
      ((Some x) :when (< 0 (visit x)) (variant r/T Ok (visit (+ x 10))))
      ((Some x) (variant r/T Err (visit (- x 10))))
      ((None) (variant r/T Err (visit 100))))
    ((Ok x) x)
    ((Err e) e)))
(fn branch [(flag i32/T)] i32/T
  (match (if/likely (< (visit flag) 1)
        (if/unlikely (= (visit -1) flag) (variant r/T Err (visit 30)) (variant r/T Err (visit 20)))
        (variant r/T Ok (visit 10)))
    ((Ok n) n)
    ((Err e) e)))`
  const visits = []
  const {pick, branch, deep, guarded, factory, record, operands, stopped, history, "stop-history": stopHistory, closure, composed, "captured-arm": capturedArm} = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    m: {visit(n) { visits.push(n); return n }},
  }).exports
  for (const [input, result] of [[3, 13], [-2, -12]]) {
    assert.equal(guarded(input), result)
    assert.deepEqual(visits.splice(0), [input, input, result])
  }
  for (const [n, expected, trace] of [[0, -1, [0, 3]], [1, 42, [1, 42]]]) {
    assert.equal(factory(n), expected)
    assert.deepEqual(visits.splice(0), trace)
  }
  assert.equal(record(0), 8)
  assert.deepEqual(visits, [])
  assert.equal(record(1), 17)
  assert.deepEqual(visits.splice(0), [17])
  assert.equal(capturedArm(1), 42)
  assert.equal(composed(42), 42)
  assert.deepEqual(visits.splice(0), [41, 41, 42])
  assert.equal(closure(1), 42)
  assert.deepEqual(visits.splice(0), [41, 42])
  assert.equal(history(), 42)
  assert.deepEqual(visits.splice(0), [1, 42])
  assert.throws(stopHistory, WebAssembly.RuntimeError)
  assert.deepEqual(visits.splice(0), [1, 2])
  assert.equal(operands(), 4)
  assert.deepEqual(visits.splice(0), [1, 2, 3, 4])
  assert.throws(stopped, WebAssembly.RuntimeError)
  assert.deepEqual(visits.splice(0), [1, 2, 3])
  assert.equal(deep(0), 42)
  assert.equal(deep(1), 0)
  for (const flag of [0, -1, 1]) {
    assert.equal(pick(flag), flag ? 10 : 20)
    assert.deepEqual(visits.splice(0), [10, 20, flag])
  }
  for (const [flag, expected, trace] of [[1, 10, [1, 10]], [0, 20, [0, -1, 20]], [-1, 30, [-1, -1, 30]]]) {
    assert.equal(branch(flag), expected)
    assert.deepEqual(visits.splice(0), trace)
  }
}

{
  const source = `(import std/map)
(import std/hash)
(import std/equal)
(import std/text)
(fn shows [(value i31/T) (expected i32/T)] bool/T (text/= (text/of value) (text/of-i32 expected)))
(fn key [(bits i32/T)] i31/T (i31/from-i32 bits))
(fn hash [(value i31/T)] i32/T (hash/of value))
(fn same [(left i31/T) (right i31/T)] bool/T (equal/same left right))
(fn make [] (map/T i31/T i32/T) ((map/create i31/T i32/T)))
(fn put [(m (map/T i31/T i32/T)) (k i31/T) (v i32/T)] unit/T (map/put m k v))
(fn lookup [(m (map/T i31/T i32/T)) (k i31/T)] i32/T
  (match (map/get m k) ((Some x) x) ((None) -1)))
(fn keys [(m (map/T i31/T i32/T))] (array/T i31/T) (map/keys m))
(fn at [(keys (array/T i31/T)) (index i32/T)] i31/T (array/get keys index))
(fn length [(keys (array/T i31/T))] i32/T (array/length keys))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const table = api.make()
  for (const n of [0, -1, 1073741823, -1073741824, -7, 12]) {
    const key = api.key(n)
    const alias = api.key(n ^ -2147483648)
    assert.equal(api.shows(alias, n), 1)
    assert.equal(api.same(key, alias), 1)
    assert.equal(api.hash(key), api.hash(alias))
    api.put(table, key, 1)
    api.put(table, alias, 42)
    assert.equal(api.lookup(table, key), 42)
  }
  const keys = api.keys(table)
  assert.deepEqual(Array.from({length: api.length(keys)}, (_, i) => api.at(keys, i)),
    [-1073741824, -7, -1, 0, 12, 1073741823])
}

{
  const label = '計算 "example" \\ 🙂'
  const quoted = JSON.stringify(label)
  const binary = compile(`(module/name ${quoted}) (import sample) (fn answer [] i32/T (sample/value))`,
    new Map([['sample', '(module/name "dependency") (fn value [] i32/T 42)']]))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.answer(), 42)
  const reader = compile(`(import std/wasm)
    (fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
    (fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
    (fn matches [(b byte-array/T)] bool/T
      (match (wasm/module-name b) ((Ok (Some n)) (text/= n ${quoted})) (_ false)))`)
  const {buffer, put, matches} = new WebAssembly.Instance(new WebAssembly.Module(reader)).exports
  const input = buffer(binary.length)
  binary.forEach((byte, i) => put(input, i, byte))
  assert.equal(matches(input), 1)
}

{
  const binary = compile(`
    (memory heap 1)
    (export "heap" (memory heap))
    (data heap 1 [7 (:i16 4660 -2) (:i8) 9])
    (data heap 17 [(:i64 "9007199254740993" "-9223372036854775808")])
    (passive-data seed [(:i32 2309737967) (:i8 -1) (:i64 "18446744073709551615")])
    (fn copy [] unit/T (memory/init heap seed 7 0 13))`)
  const {heap, copy} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const bytes = new Uint8Array(heap.buffer)
  assert.deepEqual([...bytes.slice(1, 8)], [7, 0x34, 0x12, 0xfe, 0xff, 9, 0])
  const words = new DataView(heap.buffer)
  assert.equal(words.getBigUint64(17, true), 9007199254740993n)
  assert.equal(words.getBigInt64(25, true), -(1n << 63n))
  copy()
  assert.equal(words.getBigUint64(12, true), (1n << 64n) - 1n)
  assert.deepEqual([...bytes.slice(7, 12)], [0xef, 0xcd, 0xab, 0x89, 0xff])
}

{
  const source = `(import/fn mark "host" "mark" [i32/T] i32/T)
(struct (Row T) [(mut first T) (second T) (third T)])
(fn (clone T) [(r (Row T))] (Row T) (with r {}))
(fn copy [] i32/T
  (let/* [(r (new Row 1 2 3))
    (c (with (do (mark 1) r) {third (do (set r first 9) (mark 3)) second (mark 2)}))
    (fresh (clone c))]
    (do
      (set fresh first 8)
      (if (or (ref/same r c) (ref/same c fresh)) 0
        (+ (* 1000 (get r first)) (+ (* 100 (get c first)) (+ (* 10 (get c second)) (get c third))))))))
(fn exit [(r (Row i32/T))] (Row i32/T)
  (with r {third (mark 7) second (return r) first (mark 8)}))
(fn early [] i32/T (get (exit (new Row 42 0 0)) first))`
  const visits = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {mark(n) { visits.push(n); return n }},
  }).exports
  assert.equal(api.copy(), 9123)
  assert.deepEqual(visits.splice(0), [1, 3, 2])
  assert.equal(api.early(), 42)
  assert.deepEqual(visits, [7])
}

{
  const source = `(import model :as m)
(import/fn visit "host" "visit" [i32/T] i32/T)
(struct (Mapper T) [(callback (-> T T)) (item T) (ready bool/T)])
(struct Box [(x i32/T)])
(struct Empty [])
(fn/private map [(x i32/T)] i32/T (+ x 1))
(fn order [] i32/T
  (let p (new m/Point {y (visit 3) x (visit 2)})
    (+ (* 10 (get p x)) (get p y))))
(fn infer [] i32/T
  (let m (new Mapper {ready true callback (lambda [x] (+ x 1)) item 41})
    (apply (get m callback) (get m item))))
(fn early [] i32/T
  (get (new m/Point {y (visit 5) x (return 42)}) x))
(fn skip [] i32/T
  (get (new m/Point {y (return 17) x (visit 8)}) x))
(fn positional [] i32/T (get (new Box (map 9)) x))
(fn/private from-result [] m/Point (new {y 9 x 6}))
(fn/private boxed [(b Box)] i32/T (get b x))
(fn contextual [] i32/T (boxed (new {x (get (from-result) x)})))
(fn/private generic-result [] (Mapper i32/T)
  (new {item 21 callback (lambda [x] (+ x x)) ready true}))
(fn contextual-generic [] i32/T
  (let m (generic-result) (apply (get m callback) (get m item))))
(fn fresh [] bool/T (ref/same (new Empty {}) (new Empty {})))`
  const visits = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source,
    new Map([['model', '(struct Point [(x i32/T) (y i32/T)])']]))), {
    host: {visit(n) { visits.push(n); return n }},
  }).exports
  assert.equal(api.order(), 23)
  assert.deepEqual(visits.splice(0), [3, 2])
  assert.equal(api.infer(), 42)
  assert.equal(api.early(), 42)
  assert.equal(api.skip(), 17)
  assert.deepEqual(visits, [5])
  assert.equal(api.positional(), 10)
  assert.equal(api.contextual(), 6)
  assert.equal(api['contextual-generic'](), 42)
  assert.equal(api.fresh(), 0)
}

{
  const source = `(import/fn mark "host" "mark" [i32/T] i32/T)
(struct P [(x i32/T)])
(struct (Box T) [(value T)])
(struct (Pair A) [(left A) (right A)])
(fn/private (keep A) [(left A) (right A)] A left)
(fn call-sibling [] i32/T
  (get (keep (new {x (mark 12)}) (new P (mark 13))) x))
(fn field-sibling [] i32/T
  (get (get (new Pair {right (new {x (mark 14)}) left (new P (mark 15))}) right) x))
(fn first [(flag bool/T)] i32/T
  (get (if flag (new {x (mark 1)}) (new P (mark 2))) x))
(fn second [(flag bool/T)] i32/T
  (let p (new P 3) (get (if flag p (new {x (mark 4)})) x)))
(fn nested [(a bool/T) (b bool/T)] i32/T
  (get (if a (let saved 5 (if b (new {value (mark saved)}) (new {value (mark 6)})))
      (new Box (mark 7))) value))
(fn matched [(flag bool/T)] i32/T
  (get (match flag (true (new {x (mark 8)})) (false (new P (mark 9)))) x))
(fn selected [(flag bool/T)] i32/T
  (get (select (new {x (mark 10)}) (new P (mark 11)) flag) x))`
  const trace = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {mark(n) { trace.push(n); return n }},
  }).exports
  assert.deepEqual([api.first(1), api.first(0), api.second(1), api.second(0)], [1, 2, 3, 4])
  assert.deepEqual([api.nested(1, 1), api.nested(1, 0), api.nested(0, 1)], [5, 6, 7])
  assert.deepEqual([api.matched(1), api.matched(0), api.selected(1)], [8, 9, 10])
  assert.deepEqual([api['call-sibling'](), api['field-sibling']()], [12, 14])
  assert.deepEqual(trace, [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
}

{
  const source = `(import model :as m)
(import/fn mark "host" "mark" [i32/T] i32/T)
(struct (Box A) [(value A)])
(type/alias (Identity X) X)
(type/alias (Input X) (Identity (m/Row bool/T X)))
(fn/private (score A) [(box (Box A))] i32/T 7)
(fn/private (score-row A) [(row (Input A))] bool/T (get row enabled))
(fn run [] i32/T (score (new {value (mark 11)})))
(fn row [] bool/T (score-row (new {item (mark 12) enabled true})))
(struct (Outer T) [(inside (Box T))])
(fn nested [] i32/T (get (get (new Outer {inside (new {value (mark 13)})}) inside) value))
(struct (Token A Tag) [(value A)])
(fn/private (tagged A) [(item (Token A bool/T))] i32/T 42)
(fn phantom [] i32/T (tagged (new {value (mark 14)})))
(fn/private (from-tag A B) [(token (Token A B)) (tag B)] A (get token value))
(fn late [] i32/T (let item (from-tag (new {value (mark 15)}) false) item))
(struct (Stamped A B) [(token (Token A B)) (tag B)])
(fn late-field [] i32/T
  (get (get (new Stamped {token (new {value (mark 16)}) tag true}) token) value))
(type/alias (Layer A) (Box (Input A)))
(fn/private (read-deep A) [(box (Layer A))] bool/T (get (get box value) enabled))
(fn deep [] bool/T
  (read-deep (new {value (new {item (mark 17) enabled true})})))
(fn choose [(flag bool/T)] i32/T
  (score (if flag (new {value (mark 18)}) (new {value (mark 19)}))))
(fn choose-deep [(flag bool/T)] bool/T
  (read-deep (match flag
    (true (let n (mark 20) (new {value (new {enabled true item n})})))
    (false (do (mark 21) (new {value (new {enabled false item 0})}))))))
(fn eager [(flag bool/T)] i32/T
  (score (select (new {value (mark 22)}) (new {value (mark 23)}) flag)))
(fn/private (tag-first A B) [(tag B) (token (Token A B))] A (get token value))
(fn tag-after [(flag bool/T)] i32/T
  (let item (from-tag (if flag (new {value (mark 24)}) (new {value (mark 25)})) (mark 26))
    item))
(fn tag-before [(flag bool/T)] i32/T
  (let item (tag-first (mark 27) (if flag (new {value (mark 28)}) (new {value (mark 29)})))
    item))
(fn tag-field [(flag bool/T)] i32/T
  (get (get (new Stamped {token (match flag
    (true (new {value (mark 30)}))
    (false (new {value (mark 31)}))) tag (mark 32)}) token) value))
(fn tag-select [(flag bool/T)] i32/T
  (let n (from-tag (select (new {value (mark 33)}) (new {value (mark 34)})
      (do (mark 35) flag)) (mark 36))
    n))`
  const trace = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source,
    new Map([['model', '(struct (Row Flag A) [(enabled Flag) (item A)])']]))), {
    host: {mark(n) { trace.push(n); return n }},
  }).exports
  assert.deepEqual([api.run(), api.row(), api.nested(), api.phantom()], [7, 1, 13, 42])
  assert.deepEqual([api.late(), api['late-field']()], [15, 16])
  assert.equal(api.deep(), 1)
  assert.deepEqual([api.choose(1), api.choose(0)], [7, 7])
  assert.deepEqual([api['choose-deep'](1), api['choose-deep'](0)], [1, 0])
  assert.equal(api.eager(1), 7)
  assert.deepEqual(trace.splice(0), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23])
  assert.deepEqual([api['tag-after'](1), api['tag-after'](0), api['tag-before'](1),
    api['tag-before'](0), api['tag-field'](0)], [24, 25, 28, 29, 31])
  assert.equal(api['tag-select'](0), 34)
  assert.deepEqual(trace, [24, 26, 25, 26, 27, 28, 27, 29, 31, 32, 33, 34, 35, 36])
}

{
  const source = `(import std/array :as a)
(import std/list :as l)
(struct Cell [(mut value i32/T)])
(fn snapshot [] bool/T
  (let/* [(one (new Cell 1)) (two (new Cell 2)) (items (a/literal Cell one two one))
    (xs (l/of-array items)) (out (a/of-list xs))]
    (do
      (a/set items 0 two)
      (set (a/get out 0) value 3)
      (a/set out 1 one)
      (let again (a/of-list xs)
        (and (ref/same (a/get again 0) one) (ref/same (a/get again 1) two)
          (ref/same (a/get again 2) one) (= (get one value) 3))))))
(fn roundtrip [(n i32/T)] bool/T
  (let items (a/of-list (l/of-array (a/init n (lambda [i] i))))
    (and (= (a/length items) n)
      (= (a/fold items 0 (lambda [i v] (if (= i v) (+ i 1) -1))) n))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  assert.equal(api.snapshot(), 1)
  for (const size of [0, 1, 37, 20000]) assert.equal(api.roundtrip(size), 1)
}

{
  const binary = compile('(fn roundtrip [(x i64/T)] i64/T (i64/reinterpret-f64 (f64/reinterpret-i64 x)))')
  const {roundtrip} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  for (const bits of [0n, 1n, 0x8000000000000000n, 0x7ff0000000000001n, 0xfff8123456789abcn]) {
    const signed = BigInt.asIntN(64, bits)
    assert.equal(roundtrip(signed), signed)
  }
}

checkTraitObjects(compile)

checkDataRuns(compile)

const std = new URL('../std/', import.meta.url)
for (const name of readdirSync(std).filter(name => name.endsWith('.dx'))) {
  const source = readFileSync(new URL(name, std), 'utf8')
  // A generic function's name is the first item in its type-parameter list.
  assert.doesNotMatch(source, /^\s*\((?:fn(?:\/private)?|import\/fn|import\/values)\s+\(?\s*to-/m,
    `std/${name}: put conversions on the destination module as of-source`)
}

{
  const visits = []
  const source = `
(import std/result :as r)
(import/fn mark "host" "mark" [i32/T] i32/T)
(fn/private choose [(n i32/T)] (r/T bool/T i32/T)
  (let x (try/result (let/* [(arg (mark n)) (flag (= arg 0))]
    (do (mark 10)
      (if/likely flag (variant r/T Err (mark 20))
        (if/unlikely (= (mark 2) arg) (variant r/T Ok (mark 40)) (variant r/T Err (mark 30)))))))
    (variant r/T Ok (= x 40))))
(enum Input (Value i32/T) (Empty))
(fn/private (fail Item E) [(error E)] (r/T Item E) (variant r/T Err error))
(fn/private guarded [(v Input)] (r/T bool/T i32/T)
  (let x (try/result (match v
    ((Value n) :when (< (mark n) 0)
      (if (= (mark n) -1)
        (return (variant r/T Err (mark 8)))
        (match (mark n)
          (-2 (variant r/T Err (mark 9)))
          (_ (let/* [(p (mark (- 0 n))) (q (mark (+ p 1)))]
            (do (mark 11) (fail (mark q))))))))
    ((Value n) (variant r/T Ok (mark n)))
    ((Empty) (variant r/T Err (mark 17)))))
    (variant r/T Ok (= x 4))))
(fn run-match [(n i32/T)] i32/T
  (match (guarded (if (= (mark n) 0) (variant Input Empty) (variant Input Value n)))
    ((Ok b) (if b 1 0)) ((Err e) e)))
(fn run [(n i32/T)] i32/T
  (match (choose n) ((Ok b) (if b 1 0)) ((Err e) e)))`
  const {run, "run-match": runMatch} = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {mark(n) { visits.push(n); return n }},
  }).exports
  for (const [n, expected, trace] of [[0, 20, [0, 10, 20]], [1, 30, [1, 10, 2, 30]], [2, 1, [2, 10, 2, 40]]]) {
    assert.equal(run(n), expected)
    assert.deepEqual(visits.splice(0), trace)
  }
  for (const [n, expected, trace] of [[-3, 4, [-3, -3, -3, -3, 3, 4, 11, 4]], [-2, 9, [-2, -2, -2, -2, 9]], [-1, 8, [-1, -1, -1, 8]], [4, 1, [4, 4, 4]], [0, 17, [0, 17]]]) {
    assert.equal(runMatch(n), expected)
    assert.deepEqual(visits.splice(0), trace)
  }

}

{
  const source = `
(import std/equal :as e)
(import std/order :as o)
(import/fn observe "host" "observe" [i32/T] unit/T)
(struct Item [(value i32/T)] :derive [e/Eq])
(fn/private by-value [(a Item) (b Item)] o/T
  (do (observe (get a value)) (o/compare (get a value) (get b value))))
(impl o/Ord Item (compare by-value))
(enum (Tree A) (Zero) (Leaf A A) (Branch (Tree A) (Tree A)) (End) :derive [o/Ord e/Eq])
(fn zero [] (Tree Item) (variant Tree Zero))
(fn leaf [(a i32/T) (b i32/T)] (Tree Item) (variant Tree Leaf (new Item a) (new Item b)))
(fn branch [(a (Tree Item)) (b (Tree Item))] (Tree Item) (variant Tree Branch a b))
(fn end [] (Tree Item) (variant Tree End))
(fn compare-tree [(a (Tree Item)) (b (Tree Item))] i32/T (score (o/compare a b)))
(struct (Row A) [(a A) (b A) (c A)] :derive [o/Ord e/Eq])
(struct Empty [] :derive [e/Eq o/Ord])
(fn/private score [(v o/T)] i32/T (match v ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn row [(a i32/T) (b i32/T) (c i32/T)] (Row Item)
  (new Row (new Item a) (new Item b) (new Item c)))
(fn cmp [(a (Row Item)) (b (Row Item))] i32/T (score (o/compare a b)))
(fn empty [] i32/T (score (o/compare (new Empty) (new Empty))))`
  const trace = []
  const {row, cmp, empty, zero, leaf, branch, end, "compare-tree": compareTree} = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {observe: n => trace.push(n)},
  }).exports
  assert.equal(empty(), 0)
  const left = row(1, 2, 3)
  for (const [right, result, calls] of [
    [row(2, 0, 0), -1, [1]], [row(1, 0, 9), 1, [1, 2]],
    [row(1, 2, 4), -1, [1, 2, 3]], [left, 0, [1, 2, 3]],
  ]) {
    assert.equal(cmp(left, right), result)
    assert.deepEqual(trace.splice(0), calls)
  }
  const constructors = [zero(), leaf(7, 8), branch(zero(), end()), end()]
  for (const [i, a] of constructors.entries()) {
    for (const [j, b] of constructors.entries()) {
      assert.equal(compareTree(a, b), Math.sign(i - j))
      assert.deepEqual(trace.splice(0), i === 1 && j === 1 ? [7, 8] : [])
    }
  }
  const tree = branch(leaf(1, 2), leaf(3, 4))
  for (const [other, result, calls] of [
    [branch(leaf(0, 9), zero()), 1, [1]],
    [branch(leaf(1, 2), leaf(3, 5)), -1, [1, 2, 3, 4]],
    [branch(leaf(1, 2), leaf(3, 4)), 0, [1, 2, 3, 4]],
  ]) {
    assert.equal(compareTree(tree, other), result)
    assert.deepEqual(trace.splice(0), calls)
  }
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/hash :as h)
(import std/equal :as e)
(import std/map)
(import std/option)
(enum (Tree A) (Empty) (Leaf A A) (Node (Tree A) (Tree A)) :derive [e/Eq h/Hash])
(fn empty [] (Tree i32/T) (variant Tree Empty))
(fn leaf [(a i32/T) (b i32/T)] (Tree i32/T) (variant Tree Leaf a b))
(fn node [(a (Tree i32/T)) (b (Tree i32/T))] (Tree i32/T) (variant Tree Node a b))
(fn code [(v (Tree i32/T))] i32/T (h/of v))
(fn create [] (map/T (Tree i32/T) i32/T) (map/create))
(fn put [(m (map/T (Tree i32/T) i32/T)) (k (Tree i32/T)) (v i32/T)] unit/T (map/put m k v))
(fn read [(m (map/T (Tree i32/T) i32/T)) (k (Tree i32/T))] i32/T
  (option/value-or (map/get m k) -1))`))).exports
  const {empty, leaf, node, code, create, put, read} = api
  assert.equal(code(empty()), 0)
  assert.equal(code(leaf(3, 4)), (31 + 3) * 31 + 4)
  assert.equal(code(node(empty(), empty())), 2 * 31 * 31)
  const tree = () => node(leaf(3, 4), empty())
  const m = create()
  put(m, tree(), 42)
  assert.equal(read(m, tree()), 42)
  const collision = leaf(0, -961)
  assert.equal(code(collision), code(empty()))
  put(m, collision, 9)
  put(m, empty(), 7)
  assert.equal(read(m, leaf(0, -961)), 9)
  assert.equal(read(m, empty()), 7)
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/hash :as h)
(import std/equal :as e)
(import std/map)
(import std/option)
(struct Key [(first i32/T) (second i32/T)] :derive [h/Hash e/Eq])
(struct Empty [] :derive [e/Eq h/Hash])
(fn empty [] i32/T (h/of (new Empty)))
(fn code [(a i32/T) (b i32/T)] i32/T (h/of (new Key a b)))
(fn use-map [] i32/T
  (let m ((map/create Key i32/T))
    (do
      (map/put m (new Key 1 0) 10)
      (map/put m (new Key 0 31) 20)
      (map/put m (new Key 1 0) 22)
      (+ (option/value-or (map/get m (new Key 1 0)) 0)
        (option/value-or (map/get m (new Key 0 31)) 0)))))`))).exports
  assert.equal(api.empty(), 0)
  assert.equal(api.code(-2147483648, 7), (Math.imul(31, -2147483648) + 7) | 0)
  assert.equal(api.code(1, 0), api.code(0, 31))
  assert.equal(api['use-map'](), 42)
}

{
  const source = `
(import std/equal :as e)
(struct Key [(id i32/T)])
(import/fn observe "host" "observe" [i32/T] unit/T)
(fn/private same-key [(a Key) (b Key)] bool/T
  (do (observe (get a id)) (= (get a id) (get b id))))
(impl e/Eq Key (equal same-key))
(enum (Tree A) (Empty) (Leaf A A) (Node (Tree A) (Tree A)) :derive [e/Eq])
(fn empty [] (Tree Key) (variant Tree Empty))
(fn leaf [(x i32/T) (y i32/T)] (Tree Key) (variant Tree Leaf (new Key x) (new Key y)))
(fn node [(x (Tree Key)) (y (Tree Key))] (Tree Key) (variant Tree Node x y))
(fn same [(x (Tree Key)) (y (Tree Key))] bool/T (e/same x y))`
  const trace = []
  const {empty, leaf, node, same} = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {observe: id => trace.push(id)},
  }).exports
  assert.equal(same(empty(), empty()), 1)
  assert.equal(same(leaf(1, 2), empty()), 0)
  assert.deepEqual(trace, [])
  assert.equal(same(leaf(1, 2), leaf(9, 2)), 0)
  assert.deepEqual(trace.splice(0), [1])
  assert.equal(same(node(leaf(1, 2), leaf(3, 4)), node(leaf(1, 2), leaf(3, 5))), 0)
  assert.deepEqual(trace.splice(0), [1, 2, 3, 4])
  assert.equal(same(node(leaf(1, 2), empty()), node(leaf(1, 2), empty())), 1)
  assert.deepEqual(trace, [1, 2])
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/equal :as e)
(import std/option :as opt)
(struct Marker [])
(struct (Link Item Phantom) [(value Item) (rest (opt/T (Link Item Phantom)))] :derive [e/Eq])
(fn/private chain [(n i32/T)] (Link i32/T Marker)
  (new Link 1 (variant opt/T Some (new Link n (variant opt/T None)))))
(fn same [(x i32/T) (y i32/T)] bool/T (e/same (chain x) (chain y)))`))).exports
  assert.equal(api.same(7, 7), 1)
  assert.equal(api.same(7, 8), 0)
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/equal :as e)
(struct Key [(n i32/T)])
(global (mut visits) i32/T 0)
(fn/private same-key [(a Key) (b Key)] bool/T
  (do (global/set visits (+ 1 (global/get visits)))
    (= (i32/% (get a n) 10) (i32/% (get b n) 10))))
(impl e/Eq Key (equal same-key))
(struct Row [(mut flag bool/T) (key Key)] :derive [e/Eq])
(struct Empty [] :derive [e/Eq])
(fn row [(flag bool/T) (n i32/T)] Row (new Row flag (new Key n)))
(fn change [(r Row)] unit/T (set r flag false))
(fn same [(a Row) (b Row)] bool/T (e/same a b))
(fn calls [] i32/T (global/get visits))
(fn empty [] bool/T (e/same (new Empty) (new Empty)))`))).exports
  const a = api.row(1, 12), b = api.row(1, 22)
  assert.equal(api.same(a, b), 1)
  assert.equal(api.same(a, api.row(1, 21)), 0)
  assert.equal(api.calls(), 2)
  api.change(b)
  assert.equal(api.same(a, b), 0)
  assert.equal(api.calls(), 2)
  assert.equal(api.empty(), 1)
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/bool :as b)
(fn same [(x b/T) (y b/T)] b/T (b/= x y))
(fn different [(x b/T) (y b/T)] b/T (b/!= x y))
(fn lazy [(x b/T)] b/T
  (b/&& (b/&&) (b/! (b/||)) (b/|| x (trap))))`))).exports
  for (const x of [0, 1, 7]) for (const y of [0, 1, -2]) {
    assert.equal(api.same(x, y), Number(Boolean(x) === Boolean(y)))
    assert.equal(api.different(x, y), Number(Boolean(x) !== Boolean(y)))
  }
  assert.equal(api.lazy(1), 1)
  assert.throws(() => api.lazy(0), WebAssembly.RuntimeError)
}

{
  const source = `
(import/fn observe "host" "observe" [] unit/T)
(struct (Row A) [(mut active bool/T) (value A)])
(fn/private (subject A) [(row (Row A))] (Row A) (do (observe) row))
(fn (read A) [(row (Row A)) (fallback A)] A
  (match (subject row)
    ({active true value v} v)
    ({} :when (do (set row active true) false) fallback)
    ({active false} fallback)
    ({active true value v} v)))
(fn run [(active bool/T)] i32/T (read (new Row active 42) 0))`
  let reads = 0
  const {run} = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    host: {observe() { reads++ }},
  }).exports
  assert.equal(run(0), 42)
  assert.equal(run(1), 42)
  assert.equal(reads, 2)
}

{
  const source = `
(import std/option)
(struct Switch [(mut on bool/T)])
(enum Event (Changed Switch))
(fn mutate [] i32/T
  (let r (new Switch false)
    (match (variant Event Changed r)
      ((Changed {on true}) 1)
      ((Changed {}) :when (do (set r on true) false) 2)
      ((Changed {on false}) 3)
      ((Changed {on true}) 4))))
(struct Flags [(active bool/T) (ready bool/T)])
(fn choose [(active bool/T) (ready bool/T) (present bool/T)] i32/T
  (let (entry (option/T Flags))
    (if present (variant option/T Some (new Flags active ready)) (variant option/T None))
    (match entry
      ((None) 0)
      ((Some {ready true active true}) 1)
      ((Some {active false ready true}) 2)
      ((Some {ready false}) 3))))`
  const {choose, mutate} = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  assert.equal(mutate(), 4)
  for (const active of [0, 1]) for (const ready of [0, 1]) {
    assert.equal(choose(active, ready, 0), 0)
    assert.equal(choose(active, ready, 1), ready ? (active ? 1 : 2) : 3)
  }
}

{
  const source = `
(import std/option)
(import std/pair)
(struct Box [(n i32/T)])
(struct Row [(mut item Box) (coordinates (pair/T i32/T i32/T))])
(fn box [(n i32/T)] Box (new Box n))
(fn guarded [(first Box) (replacement Box) (take bool/T)] Box
  (let row (new Row first (pair/make 7 9))
    (match (as (option/T Row) (variant option/T Some row))
      ((Some {item saved coordinates [x _]})
        :when (do (set row item replacement) (and (= x 7) take))
        saved)
      ((Some {item current}) current)
      ((None) (trap)))))
(enum Choice (Left Row) (Right Row))
(fn choose [(right bool/T)] i32/T
  (let row (new Row (box 0) (pair/make 7 9))
    (match (if right (variant Choice Right row) (variant Choice Left row))
      ((:or (Left {coordinates [n _]}) (Right {coordinates [_ n]})) n))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const first = api.box(42)
  const replacement = api.box(42)
  assert.notEqual(first, replacement)
  assert.equal(api.guarded(first, replacement, 1), first)
  assert.equal(api.guarded(first, replacement, 0), replacement)
  assert.equal(api.choose(0), 7)
  assert.equal(api.choose(1), 9)
}

{
  const modules = new Map([['model', `
(struct (Row T) [(mut count i32/T) (item T)])
(fn (read T) [({item value} (Row T))] T value)`]])
  const source = `
(import model)
(import std/pair)
(import/fn observe "host" "observe" [] unit/T)
(struct Box [(value i32/T)])
(fn box [] Box (new Box 42))
(fn/private (observe-row T) [(row (model/Row T))] (model/Row T)
  (do (observe) row))
(fn snapshot [(n i32/T)] i32/T
  (let/* [(row (new model/Row n (pair/make 3 5)))
    ({item [first _] count old} (observe-row row))
    (saved (lambda [] (+ old first)))]
    (do (set row count 99) (apply saved))))
(fn read [(b Box)] Box
  (model/read (new model/Row 1 b)))
(fn ignore-fields [] unit/T
  (let {} (observe-row (new model/Row 0 1)) ()))
(fn captured [(b Box)] Box
  (let f (as (-> (model/Row Box) (-> Box)) (lambda [{item x}] (lambda [] x)))
    (apply (apply f (new model/Row 0 b)))))`
  let visits = 0
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules)), {
    host: {observe() { visits++ }},
  }).exports
  assert.equal(api.snapshot(39), 42)
  assert.equal(visits, 1)
  api['ignore-fields']()
  assert.equal(visits, 2)
  const box = api.box()
  assert.equal(api.read(box), box)
  assert.equal(api.captured(box), box)
}

{
  const modules = new Map([['lib/project', `
(import std/pair)
(type/alias (P A B) (pair/T A B))
(fn/private (select-first A B) [([[first _] _] (P (P A B) B))] (-> A)
  (lambda [] first))
(fn (selected A B) [(p (P (P A B) B))] A (apply (select-first p)))
(fn (capture T) [(p (P (P i32/T T) T))] (-> T)
  (let pick (as (-> (P (P i32/T T) T) (-> T))
    (lambda [[[_ first] _]] (lambda [] first)))
    (apply pick p)))`]])
  const source = `
(import std/iter)
(import std/option)
(import std/pair)
(import lib/project :as project)
(struct Box [(n i32/T)])
(fn box [(n i32/T)] Box (new Box n))
(fn capture [(a Box) (b Box)] Box
  (apply (project/capture (pair/make (pair/make 7 a) b))))
(fn integer-pair [(a i32/T) (b i32/T)] (pair/T i32/T i32/T) (pair/make a b))
(fn pair-sum [([a b] (pair/T i32/T i32/T))] i32/T (+ a b))
(fn selected [(a Box)] Box (project/selected (pair/make (pair/make a 8) 9)))
(fn sum [] i32/T
  (let/* [(left (iter/of-array (array/literal i32/T 2 3)))
    (right (iter/of-array (array/literal i32/T 10 20)))
    (sums (iter/map (iter/zip left right) (lambda [[a b]] (+ a b))))]
    (iter/fold sums 0 (lambda [sum item] (+ sum item)))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules))).exports
  const first = api.box(42)
  assert.equal(api.capture(first, api.box(42)), first)
  assert.equal(api.selected(first), first)
  assert.equal(api['pair-sum'].length, 1)
  assert.equal(api['pair-sum'](api['integer-pair'](13, 29)), 42)
  assert.equal(api.sum(), 35)
}

{
  const source = `
(import std/list)
(struct Box [(value i32/T)])
(fn (first A) [(item A) (items (list/T A))] A
  (match (list/head (list/prepend item items))
    ((Some value) value)
    ((None) (trap))))
(fn integer [(n i32/T)] i32/T (first n (list/prepend 7 (list/empty))))
(fn box [(n i32/T)] Box (new Box n))
(fn empty [] (list/T Box) (list/empty))
(fn prepend [(item Box) (items (list/T Box))] (list/T Box)
  (list/prepend item items))
(fn selected [(item Box) (items (list/T Box))] Box (first item items))
(fn rest [(item Box) (items (list/T Box))] (list/T Box)
  (list/tail (list/prepend item items)))`
  const list = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  for (const n of [-2147483648, 0, 2147483647]) assert.equal(list.integer(n), n)
  const item = list.box(42)
  const empty = list.empty()
  const other = list.box(42)
  assert.notEqual(item, other)
  for (const items of [empty, list.prepend(other, empty)]) {
    assert.equal(list.selected(item, items), item)
    assert.equal(list.rest(item, items), items)
  }
}

{
  const plain = '(fn choose [(b bool/T)] i32/T (if (if b false true) 1 2))'
  const hinted = '(fn choose [(b bool/T)] i32/T (if/likely (if/unlikely b false true) 1 2))'
  const base = new WebAssembly.Module(compile(plain))
  const mod = new WebAssembly.Module(compile(hinted))
  const section = 'metadata.code.branch_hint'
  assert.equal(WebAssembly.Module.customSections(base, section).length, 0)
  const annotations = WebAssembly.Module.customSections(mod, section)
  assert.equal(annotations.length, 1)
  // Function 0 has two if opcodes at body offsets 3 and 11.
  assert.deepEqual([...new Uint8Array(annotations[0])], [1, 0, 2, 3, 1, 0, 11, 1, 1])
  for (const module of [base, mod]) {
    const {choose} = new WebAssembly.Instance(module).exports
    assert.equal(choose(0), 1)
    assert.equal(choose(1), 2)
  }
}

{
  const event = new WebAssembly.Tag({parameters: []})
  const observed = []
  const {run, ordinary} = new WebAssembly.Instance(new WebAssembly.Module(compile(`
    (import/tag event "env" "event" [])
    (import/fn signal-event "env" "raise" [] unit/T)
    (import/fn observe "env" "observe" [i32/T] unit/T)
    (fn ordinary [(n i32/T)] unit/T
      (try (return (signal-event)) (catch event [] (observe n))))
    (export/values "run" ordinary)`)), {env: {
    event, raise() { throw new WebAssembly.Exception(event, []) },
    observe(n) { observed.push(n) },
  }}).exports
  assert.equal(run(41), undefined)
  assert.equal(ordinary(42), 0)
  assert.deepEqual(observed, [41, 42])
}

{
  const source = `
(import std/queue)
(import std/result)
(import std/pair)
(import std/iter)
(import std/option)
(global (mut calls) i32/T 0)
(fn unfold-calls [] i32/T (global/get calls))
(fn countdown [(start i32/T)] (iter/T i32/T)
  (iter/unfold start (lambda [n]
    (do
      (global/set calls (+ (global/get calls) 1))
      (if (= n 0) (variant option/T None)
        (variant option/T Some (pair/make (* 2 n) (- n 1))))))))
(global (mut steps) i32/T 0)
(fn step-count [] i32/T (global/get steps))
(fn fold-until [(xs (iter/T i32/T)) (stop i32/T)] i64/T
  (match (iter/try-fold xs (i64/from-i32 7)
    (lambda [(acc i64/T) (item i32/T)] (result/T i64/T text/T)
      (do (global/set steps (+ (global/get steps) 1))
        (if (= stop item) (variant result/T Err "stop")
          (variant result/T Ok (i64/+ acc (i64/from-i32 item)))))))
    ((Ok acc) acc)
    ((Err message) (if (text/= message "stop") (i64/from-i32 -1) (trap)))))
(fn items [(q (queue/T i32/T))] (iter/T i32/T) (iter/of-queue q))
(fn pull [(xs (iter/T i32/T))] i32/T
  (match (iter/next xs) ((Some x) x) ((None) -1)))
(fn empty [] (queue/T i32/T) (queue/empty))
(fn push [(q (queue/T i32/T)) (x i32/T)] (queue/T i32/T) (queue/push q x))
(fn peek [(q (queue/T i32/T))] i32/T
  (match (queue/peek q) ((Some x) x) ((None) -1)))
(fn/private pop [(q (queue/T i32/T))] (pair/T i32/T (queue/T i32/T))
  (match (queue/pop q)
    ((Some entry) entry)
    ((None) (pair/make -1 q))))
(export/values "pop" pop)
(fn/private optional [(q (queue/T i32/T)) (present bool/T)] (pair/T (Nullable (queue/T i32/T)) i32/T)
  (pair/make (if present (ref/nullable q) (ref/null (queue/T i32/T))) 17))
(export/values "optional" optional)`
  const binary = compile(source)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const empty = api.empty()
  assert.equal(api.peek(empty), -1)
  assert.equal(api.pop(empty)[0], -1)
  let full = empty
  for (let i = 0; i < 20000; i++) full = api.push(full, i)
  const countdown = api.countdown(2)
  assert.equal(api['unfold-calls'](), 0)
  assert.deepEqual([api.pull(countdown), api.pull(countdown)], [4, 2])
  assert.equal(api['unfold-calls'](), 2)
  assert.deepEqual([api.pull(countdown), api.pull(countdown)], [-1, -1])
  assert.equal(api['unfold-calls'](), 3)
  const interrupted = api.countdown(4)
  const before = api['unfold-calls']()
  assert.equal(api['fold-until'](interrupted, 6), -1n)
  assert.equal(api['unfold-calls']() - before, 2)
  assert.equal(api['step-count'](), 2)
  assert.equal(api.pull(interrupted), 4)
  assert.equal(api['fold-until'](interrupted, -1), 9n)
  assert.equal(api['fold-until'](interrupted, -1), 7n)
  assert.equal(api['step-count'](), 3)
  assert.equal(api['fold-until'](api.countdown(50000), -1), 2500050007n)
  const a = api.items(full), b = api.items(full)
  for (let i = 0; i < 20000; i++) assert.equal(api.pull(a), i)
  assert.equal(api.pull(a), -1)
  assert.equal(api.pull(b), 0)
  assert.equal(api.pull(api.items(empty)), -1)
  const branch = api.push(api.pop(full)[1], 20000)
  let rest = branch
  for (let i = 1; i <= 20000; i++) {
    const [first, next] = api.pop(rest)
    assert.equal(first, i)
    rest = next
  }
  assert.equal(api.peek(rest), -1)
  assert.equal(api.peek(full), 0)
  assert.equal(api.peek(branch), 1)
  assert.deepEqual(api.optional(branch, 0), [null, 17])
  const [present, number] = api.optional(branch, 1)
  assert.equal(api.peek(present), 1)
  assert.equal(number, 17)
  assert.equal(api.peek(empty), -1)
}

{
  const library = n => `
(struct/private Cell [(value i32/T)])
(trait/private Read (read [Self] Cell))
(trait/private More :extends Read)
(impl Read i32/T (read box))
(impl More i32/T)
(fn/private box [(x i32/T)] Cell (new Cell (+ x ${n})))
(fn/private (read-local (T More)) [(x T)] i32/T (get (method More read x) value))
(fn run [(n i32/T)] i32/T (read-local n))`
  const source = `
(import demo/first :as a)
(import demo/second :as b)
(trait/private Read (read [Self] i32/T))
(impl Read i32/T (read twice))
(fn/private twice [(x i32/T)] i32/T (* x 2))
(fn run [] i32/T (+ (method Read read 5) (+ (a/run 1) (b/run 2))))`
  const modules = new Map([['demo/first', library(11)], ['demo/second', library(19)]])
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules))).exports
  assert.equal(api.run(), 43)
}

{
  const first = `
(struct/private (Box A) [(value A)])
(type/alias/private (Local A) (Box A))
(fn/private (pack A) [(x A)] (Local A) (new (Local A) x))
(fn run [(n i32/T)] i32/T (get (pack n) value))`
  const second = `
(type/alias/private (Local A) (array/T A))
(fn/private head [(xs (Local i32/T))] i32/T (array/get xs 0))
(fn run [(n i32/T)] i32/T (head (array/literal i32/T n)))`
  const source = `
(import demo/first :as a)
(import demo/second :as b)
(fn run [] i32/T (+ (a/run 11) (b/run 31)))`
  const modules = new Map([['demo/first', first], ['demo/second', second]])
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, modules))).exports
  assert.equal(api.run(), 42)
}

{
  const vault = `
(struct/private (Cell A) [(value A)])
(enum/opaque (T A) (Empty) (Held (Cell A)))
(fn (empty A) [] (T A) (variant T Empty))
(fn (make A) [(value A)] (T A) (variant T Held (new (Cell A) value)))
(fn (reader A) [(fallback A)] (-> (T A) A)
  (lambda [item]
    (match item
      ((Held cell) (get cell value))
      ((Empty) fallback))))`
  const client = `
(import data/vault :as v)
(type/alias Ticket (v/T i32/T))
(enum Envelope (Wrap Ticket))
(fn read [(packet Envelope)] i32/T
  (match packet ((Wrap ticket) (apply (v/reader -1) ticket))))
(fn roundtrip [(n i32/T)] i32/T (read (variant Envelope Wrap (v/make n))))
(fn fallback [] i32/T (read (variant Envelope Wrap (v/empty))))
(fn flag [] bool/T (apply (v/reader false) (v/make true)))
(fn ignore-ticket [(ticket Ticket)] i32/T (match ticket (_ 42)))`
  const binary = compile(client, new Map([['data/vault', vault]]))
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.roundtrip(73), 73)
  assert.equal(api.fallback(), -1)
  assert.equal(api.flag(), 1)
}

{
  const types = `
(type/alias T Box)
(type/alias Items (array/T Count))
(struct Box [(n Count)])
(type/alias Count i32/T)
(fn box [(n Count)] T (new T n))
(fn size [(b T)] Count (get b n))`
  const source = `
(import data/numbers :as n)
(type/alias Local n/T)
(fn (identity Local) [(x Local)] Local x)
(fn count [(n-value n/Count)] i32/T
  (let items (as n/Items (array/literal i32/T n-value))
    (n/size (as Local (n/box (array/get items 0))))))
(fn flag [] bool/T (identity true))`
  const binary = compile(source, new Map([['data/numbers', types]]))
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.count(42), 42)
  assert.equal(api.flag(), 1)
}

{
  const types = `
(import std/pair)
(type/alias Count i32/T)
(type/alias Wide i64/T)
(type/alias Done unit/T)
(type/alias Callback funcref)
(type/alias Parts (pair/T Count Wide))`
  const bridge = `
(import data/types :as t)
(type/alias Local t/Count)
(import/fn widen "host" "widen" [Local] t/Wide)
(import/fn note "host" "note" [t/Wide] t/Done)
(import/values split "host" "split" [Local] t/Parts)
(import/tag signal "host" "signal" [Local t/Wide])
(import/global (mut total) "host" "total" t/Wide)
(global initial Local 3)
(global callback t/Callback (ref/func widen))
(fn store [(n Local)] t/Wide
  (do
    (table/set calls 0 (global/get callback))
    (global/set total (table/call calls 0 [Local] t/Wide (+ n (global/get initial))))
    (global/get total)))
(table calls funcref 2)
(elements calls 0 [widen split])
(fn direct [(n Local)] t/Wide (get (split n) second))
(fn indirect [(n Local)] t/Wide
  (do
    (note (table/call calls 0 [Local] t/Wide n))
    (get (table/call-values calls 1 [Local] t/Parts n) second)))
(fn send [(n Local)] unit/T (throw signal n (widen n)))`
  const modules = new Map([['data/types', types], ['app/bridge', bridge]])
  const binary = compile('(import app/bridge)', modules)
  const signal = new WebAssembly.Tag({parameters: ['i32', 'i64']})
  const seen = []
  const host = {
    total: new WebAssembly.Global({value: 'i64', mutable: true}, 0n),
    widen: n => BigInt(n) << 40n,
    note: n => seen.push(n),
    split: n => [n, BigInt(n) + 100n],
    signal,
  }
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {host}).exports
  assert.equal(api['app/bridge/store'](2), 5n << 40n)
  assert.equal(host.total.value, 5n << 40n)
  assert.equal(api['app/bridge/direct'](5), 105n)
  assert.equal(api['app/bridge/indirect'](-7), 93n)
  assert.deepEqual(seen, [-7n << 40n])
  assert.throws(() => api['app/bridge/send'](9), e =>
    e instanceof WebAssembly.Exception && e.is(signal) &&
    e.getArg(signal, 0) === 9 && e.getArg(signal, 1) === 9n << 40n)
}

{
  const library = `
(import std/pair)
(type/alias (Items A) (array/T A))
(type/alias (Swap A B) (pair/T B A))
(type/alias (Callback A B) (-> A B))
(type/alias (Id T) T)
(type/alias (Forward T) (Id T))
(type/alias (Maybe T) (Choice T))
(enum (Choice T) (No) (Yes T))
(fn (first A) [(xs (Items A))] A (array/get xs 0))
(fn (second A B) [(p (Swap A B))] A (get p second))
(fn (convert A B) [(x A) (f (Forward (Callback A B)))] B (apply f x))`
  const source = `
(import data/aliases :as a)
(type/alias (Numbered T) (a/Swap Count T))
(type/alias Count i32/T)
(fn (number Count) [(x (Numbered Count))] i32/T (get x second))
(fn run [] i32/T
  (let/* [(items (as (a/Items i32/T) (array/literal i32/T 41)))
    (p (new (Numbered bool/T) true (a/first items)))
    (v (variant (a/Maybe i32/T) Yes (number p)))]
    (match v
      ((Yes n) (a/convert n (lambda [x] (+ x 1))))
      ((No) 0))))
(fn other [] bool/T (a/second (new (a/Swap bool/T i32/T) 7 true)))`
  const binary = compile(source, new Map([['data/aliases', library]]))
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.run(), 42)
  assert.equal(api.other(), 1)
}

{
  const traits = new Map([
    ['traits/base', '(trait Base (level [Self] i32/T))'],
    ['traits/refined', `
(import traits/base :as b)
(trait Leaf :extends Mid Side (leaf [Self] i32/T))
(trait Side (side [Self] i32/T))
(trait Mid :extends b/Base (middle [Self] i32/T))`],
  ])
  const binary = compile(`
(import traits/refined :as r)
(import traits/base :as b)
(struct (Box T) [(value T)])
(impl r/Leaf i32/T (leaf id))
(impl r/Mid i32/T (middle id))
(impl r/Side i32/T (side id))
(impl b/Base i32/T (level id))
(fn/private id [(x i32/T)] i32/T x)
(impl r/Leaf Box (leaf box-leaf))
(impl r/Mid Box (middle box-mid))
(impl r/Side Box (side box-side))
(impl b/Base Box (level box-base))
(fn/private (box-leaf (T r/Leaf)) [(x (Box T))] i32/T (method r/Leaf leaf (get x value)))
(fn/private (box-side (T r/Side)) [(x (Box T))] i32/T (method r/Side side (get x value)))
(fn/private (box-mid (T r/Mid)) [(x (Box T))] i32/T (method r/Mid middle (get x value)))
(fn/private (box-base (T b/Base)) [(x (Box T))] i32/T (method b/Base level (get x value)))
(fn/private (level (T b/Base)) [(x T)] i32/T (method b/Base level x))
(fn/private (total (T r/Leaf)) [(x T)] i32/T (+ (level x) (method r/Leaf side x)))
(fn run [(n i32/T)] i32/T (total (new Box n)))`, traits)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.run(21), 42)
}

{
  const graph = `
(import traits/root :as r)
(trait Diamond :extends Left Right)
(trait Flipped :extends Right Left)
(trait Refined :extends Redefined Right)
(trait Colliding :extends Redefined Other)
(trait Left :extends r/Base)
(trait Right :extends r/Base)
(trait Redefined :extends r/Base (code [Self] i32/T))
(trait Other (code [Self] i32/T))`
  const binary = compile(`
(import traits/graph :as g)
(import traits/root :as r)
(impl g/Diamond i32/T)
(impl g/Flipped i32/T)
(impl g/Refined i32/T)
(impl g/Colliding i32/T)
(impl g/Left i32/T)
(impl g/Right i32/T)
(impl g/Redefined i32/T (code two))
(impl g/Other i32/T (code three))
(impl r/Base i32/T (code one))
(fn/private one [(x i32/T)] i32/T 1)
(fn/private two [(x i32/T)] i32/T 2)
(fn/private three [(x i32/T)] i32/T 3)
(fn/private (resolve (T g/Colliding)) [(x T)] i32/T
  (+ (method g/Redefined code x) (method g/Other code x)))
(fn shared [] i32/T (+ (method g/Diamond code 0) (method g/Flipped code 0)))
(fn refined [] i32/T (method g/Refined code 0))
(fn separate [] i32/T (resolve 0))`, new Map([
    ['traits/graph', graph], ['traits/root', '(trait Base (code [Self] i32/T))'],
  ]))
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.shared(), 2)
  assert.equal(api.refined(), 2)
  assert.equal(api.separate(), 5)
}

{
  const modules = new Map([['data/metric', `
(trait Metric
  (raw [Self] i32/T)
  (score [Self i32/T] i32/T :default default-score))
(fn/private (default-score (T Metric)) [(value T) (offset i32/T)] i32/T
  (+ (method Metric raw value) offset))
(trait Ranked :extends Metric)`]])
  const binary = compile(`
(import data/metric :as m)
(import std/order)
(struct (Box A) [(item A)])
(impl m/Metric i32/T (raw int-raw))
(impl m/Ranked i32/T)
(fn/private int-raw [(x i32/T)] i32/T (* x 2))
(impl m/Metric bool/T (raw bool-raw) (score custom))
(impl m/Ranked bool/T)
(fn/private bool-raw [(x bool/T)] i32/T (if x 1 0))
(fn/private custom [(x bool/T) (offset i32/T)] i32/T (if x (- 0 offset) offset))
(impl m/Metric Box (raw box-raw))
(fn/private (box-raw (A m/Metric)) [(box (Box A))] i32/T
  (method m/Metric raw (get box item)))
(fn direct [] i32/T (method m/Ranked score 20 2))
(fn overridden [] i32/T (method m/Ranked score true 7))
(fn boxed [] i32/T (method m/Metric score (new Box 20) 2))
(fn low [(a i32/T) (b i32/T)] i32/T (order/min a b))
(fn high [(a i64/T) (b i64/T)] i64/T (order/max a b))`, modules)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  assert.equal(api.direct(), 42)
  assert.equal(api.overridden(), -7)
  assert.equal(api.boxed(), 42)
  assert.equal(api.low(-4, 7), -4)
  assert.equal(api.high(-4n, 7n), 7n)
}

{
  const binary = compile(`
(import std/array :as a)
(import std/order :as o)
(import std/equal :as e)
(struct Ticket [(key i32/T) (serial i32/T)])
(global (mut calls) i32/T 0)
(fn compare-ticket [(x Ticket) (y Ticket)] o/T
  (do (global/set calls (+ (global/get calls) 1))
    (o/compare (get y key) (get x key))))
(fn equal-ticket [(x Ticket) (y Ticket)] bool/T (= (get x key) (get y key)))
(impl o/Ord Ticket (compare compare-ticket))
(impl e/Eq Ticket (equal equal-ticket))
(fn create [(n i32/T)] (array/T Ticket)
  (a/init n (lambda [i] (new Ticket 0 i))))
(fn put [(items (array/T Ticket)) (i i32/T) (key i32/T)] unit/T
  (array/set items i (new Ticket key i)))
(fn sorted [(items (array/T Ticket))] (array/T Ticket)
  (do (global/set calls 0) (a/sorted items)))
(fn sort-in-place [(items (array/T Ticket))] unit/T (a/sort items))
(fn comparisons [] i32/T (global/get calls))
(fn serial [(items (array/T Ticket)) (i i32/T)] i32/T (get (array/get items i) serial))
(fn element [(items (array/T Ticket)) (i i32/T)] Ticket (array/get items i))
(fn lower [(items (array/T Ticket)) (key i32/T)] i32/T
  (a/lower-bound items (new Ticket key -1)))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  for (const size of [0, 1, 2, 3, 31, 32, 33, 8193]) {
    const input = api.create(size)
    const keys = Array.from({length: size}, (_, i) => (i * 59) % 37 - 18)
    keys.forEach((key, i) => api.put(input, i, key))
    const expected = keys.map((_, i) => i).sort((a, b) => keys[b] - keys[a])
    const output = api.sorted(input)
    assert.notEqual(input, output)
    assert.ok(api.comparisons() <= size * Math.ceil(Math.log2(Math.max(size, 1))))
    for (const [i, original] of expected.entries()) {
      assert.equal(api.serial(input, i), i)
      assert.equal(api.element(output, i), api.element(input, original))
    }
    for (const key of [20, 7, 0, -12, -20]) {
      const index = expected.findIndex(i => keys[i] <= key)
      assert.equal(api.lower(output, key), index < 0 ? size : index)
    }
    api['sort-in-place'](input)
    for (let i = 0; i < size; i++) {
      assert.equal(api.element(input, i), api.element(output, i))
    }
  }
}

checkProjectedArrays(compile)
checkReferenceArrays(compile)

{
  const binary = compile(`
(import std/order)
(import std/array :as a)
(fn units [(length i32/T)] (array/T i32/T) (array/new-default i32/T length))
(fn put [(buffer (array/T i32/T)) (at i32/T) (value i32/T)] unit/T (array/set buffer at value))
(fn as-text [(buffer (array/T i32/T))] text/T (text/from-code-units buffer 0 (array/length buffer)))
(fn rank [(left text/T) (right text/T)] i32/T
  (match (order/compare left right) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn sort-index [(a text/T) (b text/T) (c text/T)] i32/T
  (let/* [(names (array/literal text/T a b c))
    (indices (a/sorted-by (array/literal i32/T 0 1 2) (lambda [i] (array/get names i))))]
    (+ (* 100 (array/get indices 0)) (+ (* 10 (array/get indices 1)) (array/get indices 2)))))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const encode = text => {
    const units = api.units(text.length)
    for (let i = 0; i < text.length; i++) api.put(units, i, text.charCodeAt(i))
    return api['as-text'](units)
  }
  const samples = ['', '\0', 'A', 'AA', 'Z', 'a', 'e\u0301', 'é', '\u{10000}', '\u{10ffff}', '😀', '\ue000']
  const texts = samples.map(encode)
  for (const [i, a] of samples.entries()) {
    for (const [j, b] of samples.entries()) {
      assert.equal(api.rank(texts[i], texts[j]), a < b ? -1 : a > b ? 1 : 0)
    }
  }
  assert.equal(api['sort-index'](encode('z'), encode('a'), encode('a')), 120)
  const prefix = 'x'.repeat(32768)
  assert.equal(api.rank(encode(prefix), encode(prefix)), 0)
  assert.equal(api.rank(encode(prefix + 'z'), encode(prefix + 'a')), 1)
}

{
  const binary = compile(`
(import std/map)
(import std/equal)
(import std/hash)
(import std/option)
(import std/pair)
(import std/iter)
(import std/set)
(struct Key [(id i32/T)])
(fn same [(left Key) (right Key)] bool/T (= (get left id) (get right id)))
(import/fn collide "host" "code" [i32/T] i32/T)
(fn code [(key Key)] i32/T (collide (get key id)))
(impl equal/Eq Key (equal same))
(impl hash/Hash Key (hash code))
(fn cursor [(n i32/T)] (iter/T i32/T) (iter/range 0 n))
(fn pull [(xs (iter/T i32/T))] i32/T (option/value-or (iter/next xs) -1))
(fn key [(id i32/T)] Key (new Key id))
(fn key-map [] (map/T Key Key) (map/create))
(fn store [(m (map/T Key Key)) (k Key) (v Key)] unit/T (map/put m k v))
(fn erase [(m (map/T Key Key)) (k Key)] bool/T (map/remove m k))
(fn pairs [(m (map/T Key Key))] (iter/T (pair/T Key Key)) (iter/of-map m))
(fn group [] (set/T Key) (set/create))
(fn add [(s (set/T Key)) (k Key)] bool/T (set/insert s k))
(fn discard [(s (set/T Key)) (k Key)] bool/T (set/remove s k))
(fn items [(s (set/T Key))] (iter/T Key) (iter/of-set s))
(fn take-entry [(xs (iter/T (pair/T Key Key))) (k Key) (v Key)] bool/T
  (match (iter/next xs)
    ((Some p) (and (ref/same (get p first) k) (ref/same (get p second) v)))
    (_ false)))
(fn take-key [(xs (iter/T Key)) (k Key)] bool/T
  (match (iter/next xs) ((Some value) (ref/same value k)) (_ false)))
(fn entry-count [(xs (iter/T (pair/T Key Key)))] i32/T
  (iter/fold xs 0 (lambda [n _] (+ n 1))))
(fn key-count [(xs (iter/T Key))] i32/T
  (iter/fold xs 0 (lambda [n _] (+ n 1))))
(fn collect-map [(xs (iter/T i32/T))] (map/T Key i32/T)
  (map/of-iter (iter/map xs (lambda [n] (pair/make (new Key (i32/% n 3)) n)))))
(fn collect-set [(xs (iter/T i32/T))] (set/T Key)
  (set/of-iter (iter/map xs (lambda [n] (new Key (i32/% n 3))))))
(fn members [(s (set/T Key))] i32/T (set/size s))
(fn has [(s (set/T Key)) (n i32/T)] bool/T (set/contains s (new Key n)))
(fn make [] (map/T Key i32/T) (map/create))
(fn put [(m (map/T Key i32/T)) (n i32/T) (value i32/T)] unit/T (map/put m (new Key n) value))
(fn find [(m (map/T Key i32/T)) (n i32/T)] i32/T (option/value-or (map/get m (new Key n)) -1))
(fn take [(m (map/T Key i32/T)) (n i32/T)] i32/T (option/value-or (map/take m (new Key n)) -1))
(fn remove [(m (map/T Key i32/T)) (n i32/T)] bool/T (map/remove m (new Key n)))
(fn size [(m (map/T Key i32/T))] i32/T (array/length (map/keys-unsorted m)))
(fn entries [(m (map/T Key i32/T))] (array/T (pair/T Key i32/T)) (map/entries-unsorted m))
(fn length [(xs (array/T (pair/T Key i32/T)))] i32/T (array/length xs))
(fn id [(xs (array/T (pair/T Key i32/T))) (i i32/T)] i32/T (get (get (array/get xs i) first) id))
(fn value [(xs (array/T (pair/T Key i32/T))) (i i32/T)] i32/T (get (array/get xs i) second))
(fn sorted [] (array/T i32/T)
  (let m ((map/create i32/T bool/T))
    (do (map/put m 2147483647 true) (map/put m -2147483648 false)
      (map/put m 0 false) (map/keys m))))
(fn at [(keys (array/T i32/T)) (i i32/T)] i32/T (array/get keys i))`)
  let hashes = 0
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    host: {code() { hashes++; return -1 }},
  }).exports
  const table = api.make()
  assert.equal(api.size(table), 0)
  assert.equal(api.length(api.entries(table)), 0)
  for (let n = 0; n < 257; n++) api.put(table, n, n)
  const snapshot = api.entries(table)
  assert.equal(hashes, 257)
  for (let n = 0; n < 257; n++) api.put(table, n, n + 1)
  assert.equal(api.size(table), 257)
  for (let n = 0; n < 257; n++) {
    assert.equal(api.find(table, n), n + 1)
    assert.equal(api.remove(table, n), 1)
    assert.equal(api.find(table, n), -1)
  }
  assert.equal(api.size(table), 0)
  for (let n = 0; n < 257; n++) api.put(table, n, n + 1)
  for (let i = 0; i < 257; i++) {
    const key = i * 31 % 257
    const before = hashes
    assert.equal(api.take(table, key), key + 1)
    assert.equal(api.take(table, key), -1)
    assert.equal(hashes - before, 2)
  }
  assert.equal(api.size(table), 0)
  const ids = Array.from({length: api.length(snapshot)}, (_, i) => {
    const id = api.id(snapshot, i)
    assert.equal(api.value(snapshot, i), id)
    return id
  })
  assert.deepEqual(ids.sort((a, b) => a - b), Array.from({length: 257}, (_, i) => i))
  const remaining = api.cursor(5)
  assert.equal(api.pull(remaining), 0)
  const collected = api['collect-map'](remaining)
  assert.equal(api.size(collected), 3)
  assert.deepEqual([0, 1, 2].map(k => api.find(collected, k)), [3, 4, 2])
  assert.equal(api.pull(remaining), -1)
  assert.equal(api.size(api['collect-map'](remaining)), 0)
  const setCursor = api.cursor(5)
  assert.equal(api.pull(setCursor), 0)
  assert.equal(api.pull(setCursor), 1)
  assert.equal(api.pull(setCursor), 2)
  const members = api['collect-set'](setCursor)
  assert.equal(api.members(members), 2)
  assert.deepEqual([0, 1, 2].map(k => api.has(members, k)), [1, 1, 0])
  assert.equal(api.members(api['collect-set'](setCursor)), 0)
  assert.equal(api.members(api['collect-set'](api.cursor(20))), 3)
  const map = api['key-map'](), set = api.group()
  const emptyMap = api.pairs(map), emptySet = api.items(set)
  const first = api.key(1), second = api.key(2), value = api.key(3)
  api.store(map, first, value)
  api.add(set, first)
  const beforeUpdate = api.pairs(map), independent = api.pairs(map), beforeRemoval = api.items(set)
  api.store(map, api.key(1), second)
  const updated = api.pairs(map)
  api.erase(map, first)
  api.discard(set, first)
  api.store(map, second, first)
  api.add(set, second)
  assert.equal(api['entry-count'](emptyMap), 0)
  assert.equal(api['key-count'](emptySet), 0)
  for (const cursor of [beforeUpdate, independent]) {
    assert.equal(api['take-entry'](cursor, first, value), 1)
    assert.equal(api['entry-count'](cursor), 0)
  }
  assert.equal(api['take-entry'](updated, first, second), 1)
  assert.equal(api['take-key'](beforeRemoval, first), 1)
  assert.equal(api['key-count'](beforeRemoval), 0)
  assert.equal(api['take-entry'](api.pairs(map), second, first), 1)
  assert.equal(api['take-key'](api.items(set), second), 1)
  api.store(map, first, value)
  api.add(set, first)
  const beforeSnapshot = hashes
  assert.equal(api['entry-count'](api.pairs(map)), 2)
  assert.equal(api['key-count'](api.items(set)), 2)
  assert.equal(hashes, beforeSnapshot)
  const sorted = api.sorted()
  assert.deepEqual([0, 1, 2].map(i => api.at(sorted, i)), [-2147483648, 0, 2147483647])
}

{
  const binary = compile(`
(import std/map)
(import std/hash)
(import std/option)
(fn hash-text [(s text/T)] i32/T (hash/of s))
(fn hash-int [(n i32/T)] i32/T (hash/of n))
(fn size [(m (map/T text/T i64/T))] i32/T (map/size m))
(fn lookup [(m (map/T text/T i64/T)) (k text/T)] i64/T (option/value-or (map/get m k) (i64/from-i32 -2)))
(fn make [] (map/T text/T i64/T) ((map/create text/T i64/T)))
(fn put [(m (map/T text/T i64/T)) (k text/T) (v i64/T)] unit/T (map/put m k v))
(fn remove [(m (map/T text/T i64/T)) (k text/T)] bool/T (map/remove m k))
(fn keys [(m (map/T text/T i64/T))] (array/T text/T) (map/keys m))
(fn count [(keys (array/T text/T))] i32/T (array/length keys))
(fn key [(keys (array/T text/T)) (i i32/T)] text/T (array/get keys i))
(fn replace [(keys (array/T text/T)) (i i32/T) (k text/T)] unit/T (array/set keys i k))
(fn units [(n i32/T)] (array/T i32/T) (array/new-default i32/T n))
(fn write-unit [(buf (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set buf i v))
(fn encode [(buf (array/T i32/T))] text/T (text/from-code-units buf 0 (array/length buf)))
(fn length [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  function encode(s) {
    const buf = api.units(s.length)
    for (let i = 0; i < s.length; i++) api['write-unit'](buf, i, s.charCodeAt(i))
    return api.encode(buf)
  }
  function snapshot(keys) {
    return Array.from({length: api.count(keys)}, (_, i) => {
      const key = api.key(keys, i)
      return String.fromCharCode(...Array.from({length: api.length(key)}, (_, j) => api['unit-at'](key, j)))
    })
  }
  const table = api.make()
  const names = ['BB', 'Aa', '', '😀', '\ue000', 'é', 'e\u0301',
    ...Array.from({length: 73}, (_, i) => 'k' + (37 * i % 73))]
  for (const n of [0, 1, -1, -2147483648, 2147483647]) assert.equal(api['hash-int'](n), n)
  for (const s of names) assert.equal(api['hash-text'](encode(s)), api['hash-text'](encode(s)))
  assert.equal(api['hash-text'](encode('Aa')), api['hash-text'](encode('BB')))
  const empty = api.keys(table)
  names.forEach((s, i) => api.put(table, encode(s), BigInt(i)))
  const ordered = [...names].sort()
  const before = api.keys(table)
  assert.deepEqual(snapshot(before), ordered)
  const reversed = api.make()
  for (const s of [...names].reverse()) api.put(reversed, encode(s), 0n)
  assert.deepEqual(snapshot(api.keys(reversed)), ordered)
  for (const s of names) api.put(table, encode(s), -1n)
  assert.equal(api.size(table), names.length)
  for (const s of names) assert.equal(api.lookup(table, encode(s)), -1n)
  api.put(table, encode('Aa'), 42n)
  assert.equal(api.lookup(table, encode('Aa')), 42n)
  assert.equal(api.lookup(table, encode('BB')), -1n)
  const remaining = new Set(names)
  for (const s of names.filter((_, i) => i % 3 === 0)) {
    assert.equal(api.remove(table, encode(s)), 1)
    remaining.delete(s)
  }
  assert.deepEqual(snapshot(api.keys(table)), [...remaining].sort())
  api.put(table, encode('BB'), 9n)
  remaining.add('BB')
  assert.deepEqual(snapshot(empty), [])
  assert.deepEqual(snapshot(before), ordered)
  const current = api.keys(table)
  assert.deepEqual(snapshot(current), [...remaining].sort())
  api.replace(current, 0, encode('changed'))
  assert.deepEqual(snapshot(api.keys(table)), [...remaining].sort())
  for (const s of remaining) api.remove(table, encode(s))
  assert.deepEqual(snapshot(api.keys(table)), [])
}

for (const keyDefinition of [
  `(type/alias Key text/T)
   (fn key [(i i32/T)] Key (match i (0 "Aa") (1 "BB") (2 "") (_ "new")))`,
  `(import std/pair)
   (type/alias Key (pair/T text/T (pair/T i32/T i32/T)))
   (fn key [(i i32/T)] Key (pair/make "group" (pair/make i (- 0 (* i 31)))))`,
  `(import std/hash)
   (struct Key [(id i32/T)])
   (fn key [(i i32/T)] Key (new Key i))
   (fn same-id [(a Key) (b Key)] bool/T (= (get a id) (get b id)))
   (fn collide [(k Key)] i32/T -1)
   (impl equal/Eq Key (equal same-id))
   (impl hash/Hash Key (hash collide))`,
]) {
  const binary = compile(`
(import std/set :as s)
(import std/equal)
${keyDefinition}
(fn (equivalent (Item equal/Eq)) [(left Item) (right Item)] bool/T (equal/same left right))
(fn same [(left (s/T Key)) (right (s/T Key))] bool/T (equivalent left right))
(fn subset [(left (s/T Key)) (right (s/T Key))] bool/T (s/is-subset left right))
(fn create [] (s/T Key) (s/create))

(fn insert [(xs (s/T Key)) (index i32/T)] bool/T (s/insert xs (key index)))
(fn members [(xs (s/T Key))] i32/T
  (+ (if (s/contains xs (key 0)) 1 0)
    (+ (if (s/contains xs (key 1)) 2 0) (if (s/contains xs (key 2)) 4 0))))
(fn merge [(x (s/T Key)) (y (s/T Key))] (s/T Key) (s/union x y))
(fn common [(x (s/T Key)) (y (s/T Key))] (s/T Key) (s/intersection x y))
(fn subtract [(x (s/T Key)) (y (s/T Key))] (s/T Key) (s/difference x y))
(fn mark [(xs (s/T Key))] bool/T (s/insert xs (key 3)))
(fn marked [(xs (s/T Key))] bool/T (s/contains xs (key 3)))
(fn count [(xs (s/T Key))] i32/T (array/length (s/values-unsorted xs)))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const sets = Array.from({length: 8}, (_, bits) => {
    const xs = api.create()
    for (let i = 0; i < 3; i++) if (bits & (1 << i)) api.insert(xs, i)
    return xs
  })
  const reversed = api.create()
  for (const key of [2, 1, 0]) api.insert(reversed, key)
  assert.equal(api.same(sets[7], reversed), 1)
  api.mark(reversed)
  assert.equal(api.same(sets[7], reversed), 0)
  for (const [a, left] of sets.entries()) {
    for (const [b, right] of sets.entries()) {
      assert.equal(api.subset(left, right), Number((a & ~b) === 0))
      assert.equal(api.same(left, right), Number(a === b))
      for (const [op, expected] of [['merge', a | b], ['common', a & b], ['subtract', a & ~b]]) {
        const result = api[op](left, right)
        assert.equal(api.members(result), expected, op)
        assert.equal(api.count(result), [1, 2, 4].filter(bit => bit & expected).length, op)
        assert.equal(api.mark(result), 1, op)
        assert.equal(api.marked(left), 0, op)
        assert.equal(api.marked(right), 0, op)
        assert.equal(api.members(left), a, op)
        assert.equal(api.members(right), b, op)
      }
    }
  }
}

{
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(fn first [] i32/T 11)
(fn second [] i32/T 22)
(global seed non-null-funcref (ref/func first))
(table slots non-null-funcref 3 5 :init (ref/func first))
(elements slots 1 [second])
(export "slots" (table slots))
(export "seed" (global seed))`))).exports
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import/table slots "p" "slots" non-null-funcref 3 5)
(import/global seed "p" "seed" non-null-funcref)
(fn other [] i32/T 33)
(table local non-null-funcref 3 :init (global/get seed))
(table nullable funcref 3)
(passive-elements entries [other])
(fn read [(i i32/T)] i32/T (table/call slots i [] i32/T))
(fn copied [] i32/T (table/call nullable 0 [] i32/T))
(fn update [] unit/T
  (let f (ref/func other)
    (do
      (table/init local entries 0 0 1)
      (table/copy slots local 1 0 1)
      (table/copy nullable slots 0 1 1)
      (table/set slots 0 f)
      (table/fill slots 2 (table/get slots 0) 1))))
(fn grow [] i32/T (table/grow slots (global/get seed) 1))
(fn write [(x funcref)] unit/T (table/set slots 0 (ref/require-non-null x)))
(fn widened [] funcref (table/get slots 0))`)), {p: provider}).exports
  assert.deepEqual([0, 1, 2].map(api.read), [11, 22, 11])
  api.update()
  assert.deepEqual([0, 1, 2].map(api.read), [33, 33, 33])
  assert.equal(api.copied(), 33)
  assert.equal(api.widened()(), 33)
  assert.equal(api.grow(), 3)
  assert.equal(api.read(3), 11)
  assert.throws(() => api.write(null), WebAssembly.RuntimeError)
  assert.equal(api.read(0), 33)
  api.write(provider.seed.value)
  assert.equal(api.read(0), 11)
}

{
  const events = []
  const source = `
(import/fn track "env" "track" [i32/T] i32/T)
(type/alias Unary (FnRef i32/T i32/T))
(fn plus-one [(x i32/T)] i32/T (+ x 1))
(fn choose [] Unary (do (track 1) (ref/func plus-one)))
(fn ordered [] i32/T (+ 10 (apply (choose) (track 2))))
(fn (invoke A B) [(callee (FnRef A B)) (x A)] B (callee x))
(fn through-import [] i32/T (invoke (ref/func track) 42))
(fn countdown [(n i32/T)] i32/T
  (if (= n 0) 42 (invoke (ref/func countdown) (- n 1))))
(fn higher [(factory (FnRef Unary))] i32/T (apply (apply factory) 41))
(fn nested [] i32/T (higher (ref/func choose)))
(fn untyped [] funcref (ref/func plus-one))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    env: {track(x) { events.push(x); return x }},
  }).exports
  assert.equal(api.ordered(), 13)
  assert.deepEqual(events, [1, 2])
  assert.equal(api['through-import'](), 42)
  assert.equal(api.countdown(100000), 42)
  assert.equal(api.nested(), 42)
  assert.equal(api.untyped(), api['plus-one'])
}

{
  const library = `
(struct (Box T) [(item T) (read (FnRef (Box T) (array/T T)))])
(fn unpack [(box (Box i32/T))] (array/T i32/T) (array/literal i32/T (get box item)))
(fn reader [] (FnRef (Box i32/T) (array/T i32/T)) (ref/func unpack))
(fn make [(item i32/T)] (Box i32/T) (new (Box i32/T) item (reader)))`
  const source = `
(import pkg/boxes :as b)
(type/alias Read (FnRef (b/Box i32/T) (array/T i32/T)))
(fn (call A B) [(f (FnRef A B)) (arg A)] B (f arg))
(fn unpack-with [(factory (FnRef Read)) (box (b/Box i32/T))] i32/T
  (array/get (call (apply factory) box) 0))
(fn through-factory [(n i32/T)] i32/T (unpack-with (ref/func b/reader) (b/make n)))
(fn through-field [(n i32/T)] i32/T
  (let box (b/make n) (array/get (call (get box read) box) 0)))
(enum Verdict (Keep i32/T) (Skip))
(fn decide [(predicate (-> i32/T bool/T)) (n i32/T)] Verdict
  (if (predicate n) (variant Verdict Keep n) (variant Verdict Skip)))
(fn decide-with [(f (FnRef (-> i32/T bool/T) i32/T Verdict)) (n i32/T)] i32/T
  (match (f (lambda [(x i32/T)] bool/T (> x 0)) n) ((Keep x) x) ((Skip) 0)))
(fn decide-positive [(n i32/T)] i32/T (decide-with (ref/func decide) n))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['pkg/boxes', library]])))).exports
  for (const n of [-9, 0, 42]) {
    assert.equal(api['through-field'](n), n)
    assert.equal(api['through-factory'](n), n)
    assert.equal(api['decide-positive'](n), Math.max(n, 0))
  }
}

{
  const library = `
(struct Box [(n i32/T)])
(type/alias Reader (FnRef Box i32/T))
(fn first [(b Box)] i32/T (get b n))
(fn/private twice [(b Box)] i32/T (* 2 (get b n)))
(table slots Reader 2 :init (ref/func first))
(elements slots 1 [twice])
(passive-elements patch Reader [twice])`
  const source = `
(import lib/callbacks :as cb)
(table copy cb/Reader 2 :init (ref/func cb/first))
(table erased funcref 2)
(fn run [(n i32/T)] i32/T
  (let b (new cb/Box n)
    (do
      (table/init cb/slots cb/patch 0 0 1)
      (table/copy copy cb/slots 0 0 2)
      (table/copy erased copy 0 0 2)
      (+ (apply (table/get copy 1) b) (table/call copy 0 [cb/Box] i32/T b)))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['lib/callbacks', library]])))).exports
  assert.equal(api.run(11), 44)

  const producer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(fn add [(n i32/T)] i32/T (+ n 1))
(table slots (FnRef i32/T i32/T) 1 2 :init (ref/func add))
(export "slots" (table slots))`))).exports
  const consumer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias F (FnRef i32/T i32/T))
(import/table slots "p" "slots" F 1 2)
(fn twice [(n i32/T)] i32/T (* n 2))
(fn run [(n i32/T)] i32/T (apply (table/get slots 0) n))
(fn grow [] i32/T (table/grow slots (ref/func twice) 1))
(fn update [] unit/T (table/fill slots 0 (table/get slots 1) 1))`)), {p: producer}).exports
  assert.equal(consumer.run(5), 6)
  assert.equal(consumer.grow(), 1)
  consumer.update()
  assert.equal(consumer.run(5), 10)
  assert.equal(producer.slots.get(0)(5), 10)
}

{
  const library = `
(type/alias F (FnRef i32/T i32/T))
(fn/private inc [(n i32/T)] i32/T (+ n 1))
(global seed F (as F (ref/func inc)))
(global (mut cell) F (global/get seed))
(struct Box [(value i32/T) (read (FnRef Box i32/T))])
(fn/private unpack [(b Box)] i32/T (get b value))
(global reader (FnRef Box i32/T) (ref/func unpack))
(fn (through A) [(unused A) (b Box)] i32/T (apply (global/get reader) b))
(fn from-record [(n i32/T)] i32/T (through true (new Box n (global/get reader))))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import pkg/callback :as cb)
(export "from-record" cb/from-record)
(export "seed" (global cb/seed))
(export "cell" (global cb/cell))`, new Map([['pkg/callback', library]])))).exports
  const consumer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias F (FnRef i32/T i32/T))
(import/global seed "p" "seed" F)
(import/global (mut cell) "p" "cell" F)
(export "cell" (global cell))
(export "seed" (global seed))
(table slots F 1 :init (global/get seed))
(fn twice [(n i32/T)] i32/T (* 2 n))
(fn update [] unit/T (global/set cell (ref/func twice)))
(fn from-table [(n i32/T)] i32/T (apply (table/get slots 0) n))
(fn from-cell [(n i32/T)] i32/T (apply (global/get cell) n))`)), {p: provider}).exports
  assert.equal(provider['from-record'](37), 37)
  assert.equal(consumer.seed, provider.seed)
  assert.equal(consumer.cell, provider.cell)
  assert.equal(consumer['from-cell'](20), 21)
  consumer.update()
  assert.equal(provider.cell.value(20), 40)
  assert.equal(consumer['from-table'](20), 21)
}

{
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias Unary (FnRef i32/T i32/T))
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn choose [(f Unary) (n i32/T)] Unary (if (< n 0) (ref/func inc) f))`))).exports
  const consumer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias Unary (FnRef i32/T i32/T))
(type/alias Choose (FnRef Unary i32/T Unary))
(import/fn choose "p" "choose" [Unary i32/T] Unary)
(fn twice [(x i32/T)] i32/T (* x 2))
(fn pick [] Choose (ref/func choose))
(fn direct [(n i32/T)] i32/T (apply (choose (ref/func twice) n) 20))
(fn indirect [(n i32/T)] i32/T (apply (apply (pick) (ref/func twice) n) 20))`)), {p: provider}).exports
  for (const run of [consumer.direct, consumer.indirect]) {
    assert.equal(run(-1), 21)
    assert.equal(run(0), 40)
  }

  const incompatible = new WebAssembly.Module(compile(`
(type/alias Wide (FnRef i64/T i64/T))
(import/fn choose "p" "choose" [Wide i32/T] Wide)`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)

  const sharedTypes = `
(struct Box [(n i32/T) (read (FnRef Box i32/T))])
(type/alias Read (FnRef Box i32/T))`
  const recursiveProvider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${sharedTypes}
(struct ProviderOnly [(n i64/T)])
(fn forward [(read Read)] Read read)`))).exports
  const direct = new WebAssembly.Module(compile(`
(struct ConsumerOnly [(names (array/T text/T))])
${sharedTypes}
(import/fn forward "p" "forward" [Read] Read)
(fn unbox [(b Box)] i32/T (get b n))
(fn run [(n i32/T)] i32/T
  (let read (forward (ref/func unbox))
    (apply read (new Box n read))))`))
  assert.equal(new WebAssembly.Instance(direct, {p: recursiveProvider}).exports.run(38), 38)

  const recursive = new WebAssembly.Module(compile(`
${sharedTypes}
(import/fn forward "env" "forward" [Read] Read)
(global forwarder (FnRef Read Read) (ref/func forward))
(fn unbox [(b Box)] i32/T (get b n))
(fn run [(n i32/T)] i32/T
  (let read (apply (global/get forwarder) (ref/func unbox))
    (apply read (new Box n read))))`))
  const api = new WebAssembly.Instance(recursive, {env: {forward: f => f}}).exports
  assert.equal(api.run(42), 42)
}

{
  // Reverse declaration order in a cycle spanning records, an array and a callback.
  const left = '(struct Left [(right (array/T Right))])'
  const right = '(struct Right [(n i32/T) (f (FnRef Left i32/T))])'
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${left}
${right}
(fn read [(l Left)] i32/T (get (array/get (get l right) 0) n))
(fn forward [(ignored (FnRef Left i32/T))] (FnRef Left i32/T) (ref/func read))`))).exports
  const linked = new WebAssembly.Module(compile(`
${right}
${left}
(import/fn forward "p" "forward" [(FnRef Left i32/T)] (FnRef Left i32/T))
(fn zero [(l Left)] i32/T 0)
(fn run [(n i32/T)] i32/T
  (apply (forward (ref/func zero)) (new Left (array/literal Right (new Right n (ref/func zero))))))`))
  assert.equal(new WebAssembly.Instance(linked, {p: provider}).exports.run(53), 53)
  const incompatible = new WebAssembly.Module(compile(`
${left}
${right.replace('(n i32/T)', '(n i64/T)')}
(import/fn forward "p" "forward" [(FnRef Left i32/T)] (FnRef Left i32/T))`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)
}

{
  const task = '(enum Task (Done i32/T) (Step (-> i32/T Task)))'
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${task}
(fn evaluate [(task Task)] i32/T
  (match task
    ((Done n) n)
    ((Step f) (evaluate (f 2)))))
(fn evaluator [] (FnRef Task i32/T) (ref/func evaluate))`))).exports
  const consumer = new WebAssembly.Module(compile(`
(struct Noise [(f (-> i64/T i64/T))])
${task}
(import/fn evaluator "p" "evaluator" [] (FnRef Task i32/T))
(fn run [(n i32/T)] i32/T
  (apply (evaluator)
    (variant Task Step (lambda [(x i32/T)] Task (variant Task Done (+ x n))))))`))
  assert.equal(new WebAssembly.Instance(consumer, {p: provider}).exports.run(40), 42)
  const incompatible = new WebAssembly.Module(compile(`
(enum Task (Done i64/T) (Step (-> i32/T Task)))
(import/fn evaluator "p" "evaluator" [] (FnRef Task i32/T))`))
  assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)
}

{
  const types = `
(import std/pair)
(type/alias Step (FnRef i32/T i32/T))
(type/alias Wide (FnRef i32/T i64/T))
(type/alias Callbacks (pair/T Step Wide))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(global (mut count) i32/T 0)
(fn count-calls [] i32/T (global/get count))
(fn/private widen [(n i32/T)] i64/T (i64/from-i32 n))
(fn/private choose [(step Step)] Callbacks
  (do
    (global/set count (+ (global/get count) 1))
    (new Callbacks step (ref/func widen))))
(export/values "choose" choose)`))).exports
  const receiver = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(import/values choose "p" "choose" [Step] Callbacks)
(export/values "again" choose)
(table selectors funcref 1)
(elements selectors 0 [choose])
(fn twice [(x i32/T)] i32/T (* x 2))
(fn direct [(n i32/T)] i64/T
  (let [step wide] (choose (ref/func twice))
    (apply wide (apply step n))))
(fn indirect [(n i32/T)] i64/T
  (let [step wide] (table/call-values selectors 0 [Step] Callbacks (ref/func twice))
    (apply wide (apply step n))))`)), {p: provider}).exports
  assert.equal(receiver.direct(-7), -14n)
  assert.equal(receiver.indirect(21), 42n)
  assert.equal(receiver.again, provider.choose)
  const [step, wide] = receiver.again(receiver.twice)
  assert.equal(step, receiver.twice)
  assert.equal(wide(step(9)), 18n)
  assert.equal(provider['count-calls'](), 3)
  const reversed = new WebAssembly.Module(compile(`
${types}
(import/values choose "p" "choose" [Step] (pair/T Wide Step))`))
  assert.throws(() => new WebAssembly.Instance(reversed, {p: provider}), WebAssembly.LinkError)
}

{
  const types = `
(struct Box [(n i32/T) (read (FnRef Box i32/T))])
(type/alias Read (FnRef Box i32/T))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(tag visit [v128/T Read funcref non-null-funcref])
(export "visit" (tag visit))
(fn/private unbox [(b Box)] i32/T (get b n))
(fn/private (signal A) [(unused A) (n i32/T)] i32/T
  (throw visit (i32x4/splat n) (ref/func unbox) (ref/null-func) (ref/func unbox)))
(fn fire [(n i32/T)] i32/T (signal true n))`))).exports
  const consumer = new WebAssembly.Module(compile(`
(struct Other [(f (FnRef bool/T i32/T))])
${types}
(import/tag visit "p" "visit" [v128/T Read funcref non-null-funcref])
(import/fn fire "p" "fire" [i32/T] i32/T)
(export "shared" (tag visit))
(enum Recovery (Retry Read non-null-funcref))
(fn/private recover [(plan Recovery) (b Box)] i32/T
  (match plan
    ((Retry read present) :when (> (read b) 0)
      (if (ref/is-null present) 0 (read b)))
    (_ -1)))
(fn/private (handle A) [(unused A) (n i32/T)] i32/T
  (try (fire n)
    (catch/ref visit [lanes read missing present original]
      (if (< n 0) (rethrow original)
        (if (ref/is-null missing)
          (recover (variant Recovery Retry read present) (new Box (i32x4/extract-lane lanes 1) read))
          0)))))
(fn run [(n i32/T)] i32/T (handle true n))`))
  const api = new WebAssembly.Instance(consumer, {p: provider}).exports
  assert.equal(api.run(0), -1)
  assert.equal(api.shared, provider.visit)
  assert.equal(api.run(42), 42)
  assert.throws(() => api.run(-7), error =>
    error instanceof WebAssembly.Exception && error.is(provider.visit))
  const mismatch = new WebAssembly.Module(compile(`
(import/tag visit "p" "visit" [v128/T (FnRef i32/T i64/T) funcref non-null-funcref])`))
  assert.throws(() => new WebAssembly.Instance(mismatch, {p: provider}), WebAssembly.LinkError)
}

{
  const optional = `
(type/alias (Callback A B) (Nullable (FnRef A B)))
(fn (invoke A B) [(f (Callback A B)) (x A) (fallback B)] B
  (match f
    (null fallback)
    ((non-null step) (step x))))`
  const source = `
(import lib/optional :as o)
(type/alias Step (FnRef i32/T i32/T))
(type/alias MaybeStep (o/Callback i32/T i32/T))
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn choose [(present bool/T)] MaybeStep
  (if present (ref/nullable (ref/func inc)) (ref/null Step)))
(fn run [(f MaybeStep)] i32/T (o/invoke f 41 -1))
(fn infer-first [(present bool/T)] i32/T
  (let callback (if present (ref/func inc) (ref/null Step))
    (match callback (null -1) ((non-null step) (step 41)))))
(fn infer-last [(present bool/T)] i32/T
  (let callback (if present (ref/null Step) (ref/func inc))
    (match callback (null -1) ((non-null step) (step 41)))))
(fn other [] i32/T 0)
(fn require-callback [(f non-null-funcref)] non-null-funcref f)
(fn infer-erased [(first bool/T)] non-null-funcref
  (let callback (if first (ref/func inc) (ref/func other))
    (require-callback callback)))
(fn merge [(flag bool/T) (left MaybeStep) (right (Nullable (FnRef i32/T)))] funcref
  (let cb (if flag left right) cb))
(fn merge-reversed [(flag bool/T) (left MaybeStep) (right (Nullable (FnRef i32/T)))] funcref
  (let cb (if flag right left) cb))
(fn select-mixed [(flag bool/T) (left MaybeStep)] funcref
  (let cb (select (ref/func other) left flag) cb))
(fn merge-abstract [(flag bool/T) (left non-null-funcref) (right MaybeStep)] funcref
  (let cb (if flag left right) cb))
(enum Slot (Callback funcref))
(fn present [(slot funcref)] funcref
  (match slot
    ((non-null cb) (require-callback cb))
    (null (ref/null-func))))
(fn nested [(slot funcref)] funcref
  (match (variant Slot Callback slot)
    ((Callback null) (ref/null-func))
    ((Callback (non-null cb)) :when false (trap))
    ((Callback (non-null cb)) (require-callback cb))))
(fn force [(f MaybeStep)] i32/T (apply (ref/require-non-null f) 41))
(fn erase [(f MaybeStep)] funcref f)
(struct Entry [(n i32/T) (reader (Nullable (FnRef Entry i32/T)))])
(fn read-entry [(e Entry)] i32/T (get e n))
(fn from-entry [(present bool/T) (n i32/T)] i32/T
  (let e (new Entry n
    (if present (ref/nullable (ref/func read-entry)) (ref/null (FnRef Entry i32/T))))
    (o/invoke (get e reader) e -1)))
(fn guarded [(f MaybeStep)] i32/T
  (match f
    ((non-null step) :when (> (step 0) 0) (step 41))
    (_ -1)))
(fn from-array [(slot i32/T)] i32/T
  (let entries (array/new-default MaybeStep 2)
    (do
      (array/set entries 1 (choose true))
      (run (array/get entries slot)))))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['lib/optional', optional]])))).exports
  assert.equal(api.choose(0), null)
  assert.equal(api.choose(1), api.inc)
  assert.deepEqual([api['infer-first'](0), api['infer-first'](1)], [-1, 42])
  assert.deepEqual([api['infer-last'](0), api['infer-last'](1)], [42, -1])
  assert.equal(api['infer-erased'](1), api.inc)
  assert.equal(api['infer-erased'](0), api.other)
  for (const left of [null, api.inc]) {
    for (const right of [null, api.other]) {
      assert.equal(api.merge(1, left, right), left)
      assert.equal(api.merge(0, left, right), right)
      assert.equal(api['merge-reversed'](1, left, right), right)
      assert.equal(api['merge-reversed'](0, left, right), left)
    }
    assert.equal(api['select-mixed'](1, left), api.other)
    assert.equal(api['select-mixed'](0, left), left)
    assert.equal(api['merge-abstract'](1, api.other, left), api.other)
    assert.equal(api['merge-abstract'](0, api.other, left), left)
  }
  for (const slot of [null, api.inc, api.other]) {
    assert.equal(api.present(slot), slot)
    assert.equal(api.nested(slot), slot)
  }
  for (const call of [api.run, api.guarded]) {
    assert.equal(call(api.inc), 42)
    assert.equal(call(null), -1)
  }
  assert.equal(api.force(api.inc), 42)
  assert.throws(() => api.force(null), WebAssembly.RuntimeError)
  assert.equal(api.erase(api.inc), api.inc)
  assert.equal(api.erase(null), null)
  assert.equal(api['from-entry'](0, 56), -1)
  assert.equal(api['from-entry'](1, 56), 56)
  assert.equal(api['from-array'](0), -1)
  assert.equal(api['from-array'](1), 42)
}

{
  const library = `
(type/alias Step (FnRef i32/T i32/T))
(type/alias Slot (Nullable Step))
(fn/private inc [(n i32/T)] i32/T (+ n 1))
(table slots Slot 3 4)
(elements slots 0 [inc (ref/null Step)])
(passive-elements patch Slot [(ref/null Step) inc])
(fn patch-slots [] unit/T (table/init slots patch 0 0 2))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import pkg/hooks :as h)
(export "slots" (table h/slots))
(export "patch" h/patch-slots)`, new Map([['pkg/hooks', library]])))).exports
  const consumer = new WebAssembly.Module(compile(`
(type/alias F (FnRef i32/T i32/T))
(type/alias Slot (Nullable F))
(import/table slots "p" "slots" Slot 3 4)
(table empty Slot 1 :init (ref/null F))
(table ready F 1 :init (ref/func twice))
(fn twice [(n i32/T)] i32/T (* n 2))
(fn read [(i i32/T)] i32/T
  (match (table/get slots i) (null -1) ((non-null f) (f 20))))
(fn indirect [(i i32/T)] i32/T (table/call slots i [i32/T] i32/T 20))
(fn install [] unit/T (table/set slots 2 (ref/func twice)))
(fn clear [] unit/T (table/fill slots 0 (ref/null F) 3))
(fn grow [] i32/T (table/grow slots (ref/func twice) 1))
(fn copy [] unit/T (table/copy slots ready 0 0 1))
(fn reset [] unit/T (table/copy slots empty 0 0 1))`))
  const api = new WebAssembly.Instance(consumer, {p: provider}).exports
  assert.deepEqual([0, 1, 2].map(api.read), [21, -1, -1])
  assert.throws(() => api.indirect(1), WebAssembly.RuntimeError)
  provider.patch()
  assert.deepEqual([0, 1].map(api.read), [-1, 21])
  api.install()
  assert.equal(provider.slots.get(2), api.twice)
  assert.equal(api.indirect(2), 40)
  assert.equal(api.grow(), 3)
  api.clear()
  assert.deepEqual([0, 1, 2, 3].map(api.read), [-1, -1, -1, 40])
  api.copy()
  assert.equal(api.read(0), 40)
  api.reset()
  assert.equal(provider.slots.get(0), null)
  for (const type of ['(Nullable (FnRef i32/T i64/T))', '(FnRef i32/T i32/T)']) {
    const wrong = new WebAssembly.Module(compile(`(import/table slots "p" "slots" ${type} 3 4)`))
    assert.throws(() => new WebAssembly.Instance(wrong, {p: provider}), WebAssembly.LinkError)
  }
}

{
  const types = `
(import std/pair)
(type/alias F (FnRef i32/T i32/T))
(type/alias Slot (Nullable F))`
  const library = `
${types}
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(global seed Slot (as Slot (ref/nullable (as F (ref/func inc)))))
(global (mut slot) Slot (ref/null F))
(fn snapshots [(next Slot)] (pair/T Slot Slot) (pair/make (global/get slot) next))
(fn exchange [(next Slot)] Slot
  (let previous (global/get slot)
    (do (global/set slot next) previous)))`
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import pkg/register :as r)
(export "seed" (global r/seed))
(export "slot" (global r/slot))
(export/values "snapshots" r/snapshots)
(export "exchange" r/exchange)`, new Map([['pkg/register', library]])))).exports
  const consumer = new WebAssembly.Module(compile(`
${types}
(import/global seed "p" "seed" Slot)
(import/global (mut slot) "p" "slot" Slot)
(import/fn exchange "p" "exchange" [Slot] Slot)
(import/values snapshots "p" "snapshots" [Slot] (pair/T Slot Slot))
(tag snapshot [Slot])
(fn captured [] i32/T
  (let [previous _] (snapshots (ref/null F))
    (try (throw snapshot previous)
      (catch snapshot [value] (match value (null -1) ((non-null f) (f 20)))))))
(global backup Slot (global/get seed))
(table cached Slot 1 :init (global/get seed))
(export "slot" (global slot))
(fn twice [(n i32/T)] i32/T (* n 2))
(fn install [] Slot (exchange (ref/func twice)))
(fn reset [] Slot (apply (ref/func exchange) (ref/null F)))
(fn read [] i32/T
  (match (global/get slot) (null -1) ((non-null f) (f 20))))
(fn restore [] unit/T (global/set slot (global/get backup)))
(fn cached-read [] i32/T (table/call cached 0 [i32/T] i32/T 20))`))
  const api = new WebAssembly.Instance(consumer, {p: provider}).exports
  assert.equal(api.slot, provider.slot)
  assert.equal(api.read(), -1)
  assert.equal(api.captured(), -1)
  assert.equal(api.install(), null)
  assert.equal(provider.slot.value, api.twice)
  assert.equal(api.read(), 40)
  assert.equal(api.captured(), 40)
  assert.equal(api.reset(), api.twice)
  assert.equal(provider.slot.value, null)
  api.restore()
  assert.equal(api.read(), 21)
  assert.equal(api['cached-read'](), 21)
  for (const ty of ['F', '(Nullable (FnRef i64/T i32/T))']) {
    const incompatible = new WebAssembly.Module(compile(`
${types}
(import/global (mut slot) "p" "slot" ${ty})`))
    assert.throws(() => new WebAssembly.Instance(incompatible, {p: provider}), WebAssembly.LinkError)
  }
}

const atomicUpdates = ['sub', 'and', 'or', 'xor', 'exchange']
const packedAtomics = [
  [32, 8, 'load-byte', 'store-byte'], [32, 16, 'load-u16', 'store-i16'],
  [64, 8, 'load-u8-as-i64', 'store-i64-as-i8'],
  [64, 16, 'load-u16-as-i64', 'store-i64-as-i16'],
  [64, 32, 'load-u32-as-i64', 'store-i64-as-i32'],
]
for (const width of ['i32', 'i64']) {
  const provider = compile(`
(memory heap ${width}/T 1 2 :shared)
(export "heap" (memory heap))`)
  const {heap} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  assert.ok(heap.buffer instanceof SharedArrayBuffer)
  const updates = atomicUpdates.flatMap(op => [32, 64].map(bits =>
    `(fn ${op}${bits} [(p ${width}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-${op}-i${bits} c/heap p n))`))
  const packed = packedAtomics.map(([bits, storage, load, store]) => `
(fn read${bits}x${storage} [(p ${width}/T)] i${bits}/T (memory/atomic-${load} c/heap p))
(fn write${bits}x${storage} [(p ${width}/T) (x i${bits}/T)] unit/T (memory/atomic-${store} c/heap p x))`)
  const packedUpdates = packedAtomics.flatMap(([bits, storage]) => {
    const suffix = `u${storage}-as-i${bits}`
    const cell = `${bits}x${storage}`
    return [
      ...['add', ...atomicUpdates].map(op =>
        `(fn ${op}${cell} [(p ${width}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-${op}-${suffix} c/heap p n))`),
      `(fn compare${cell} [(p ${width}/T) (e i${bits}/T) (n i${bits}/T)] i${bits}/T (memory/atomic-compare-exchange-${suffix} c/heap p e n))`,
    ]
  })
  const client = new WebAssembly.Module(compile(`
(import shared/cells :as c)
${updates.join('\n')}
${packed.join('\n')}
${packedUpdates.join('\n')}
(fn wait32 [(p ${width}/T) (e i32/T) (t i64/T)] i32/T (memory/atomic-wait-i32 c/heap p e t))
(fn wait64 [(p ${width}/T) (e i64/T) (t i64/T)] i32/T (memory/atomic-wait-i64 c/heap p e t))
(fn signal [(p ${width}/T) (n i32/T)] i32/T (memory/atomic-notify c/heap p n))
(fn fence [] unit/T (atomic/fence))
(fn add32 [(p ${width}/T) (n i32/T)] i32/T (memory/atomic-add-i32 c/heap p n))
(fn add64 [(p ${width}/T) (n i64/T)] i64/T (memory/atomic-add-i64 c/heap p n))
(fn compare32 [(p ${width}/T) (old i32/T) (n i32/T)] i32/T (memory/atomic-compare-exchange-i32 c/heap p old n))
(fn compare64 [(p ${width}/T) (old i64/T) (n i64/T)] i64/T (memory/atomic-compare-exchange-i64 c/heap p old n))
(fn write32 [(p ${width}/T) (x i32/T)] unit/T (memory/atomic-store-i32 c/heap p x))
(fn read32 [(p ${width}/T)] i32/T (memory/atomic-load-i32 c/heap p))
(fn write64 [(p ${width}/T) (x i64/T)] unit/T (memory/atomic-store-i64 c/heap p x))
(fn read64 [(p ${width}/T)] i64/T (memory/atomic-load-i64 c/heap p))`,
    new Map([['shared/cells', `(import/memory heap "env" "heap" ${width}/T 1 2 :shared)`]])))
  const writer = new WebAssembly.Instance(client, {env: {heap}}).exports
  const reader = new WebAssembly.Instance(client, {env: {heap}}).exports
  const address = width === 'i64' ? BigInt : Number
  reader.fence()
  assert.equal(reader.signal(address(0), 1), 0)
  for (const [wait, zero, other] of [['wait32', 0, 1], ['wait64', 0n, 1n]]) {
    assert.equal(reader[wait](address(0), other, 0n), 1)
    assert.equal(reader[wait](address(0), zero, 0n), 2)
    assert.throws(() => reader[wait](address(1), zero, 0n), WebAssembly.RuntimeError)
    const worker = new Worker(`
      const {workerData, parentPort} = require('node:worker_threads')
      const {client, heap, wait, pointer, zero} = workerData
      const api = new WebAssembly.Instance(client, {env: {heap}}).exports
      parentPort.postMessage('ready')
      require('node:assert/strict').equal(api[wait](pointer, zero, 5000000000n), 0)
    `, {eval: true, execArgv: [], workerData: {client, heap, wait, pointer: address(0), zero}})
    try {
      await Promise.all([
        once(worker, 'exit').then(([code]) => assert.equal(code, 0)),
        (async () => {
          await once(worker, 'message')
          const deadline = Date.now() + 5000
          while (reader.signal(address(0), 1) === 0) {
            assert.ok(Date.now() < deadline, 'worker did not enter the wait')
            await delay(1)
          }
        })(),
      ])
    } finally {
      await worker.terminate()
    }
  }
  for (const [bits, value, replacement, View] of [
    [32, -123456789, 42, Int32Array], [64, 9007199254740993n, -42n, BigInt64Array],
  ]) {
    const span = bits / 8
    const pos = heap.buffer.byteLength - span
    const cells = new View(heap.buffer)
    writer['write' + bits](address(pos), value)
    assert.equal(reader['read' + bits](address(pos)), value)
    assert.equal(Atomics.load(cells, pos / span), value)
    Atomics.store(cells, pos / span, replacement)
    assert.equal(reader['read' + bits](address(pos)), replacement)
    const one = bits === 32 ? 1 : 1n
    const maximum = bits === 32 ? 2147483647 : 9223372036854775807n
    const minimum = -maximum - one
    const p = address(pos)
    assert.equal(writer['compare' + bits](p, value, maximum), replacement)
    assert.equal(reader['compare' + bits](p, replacement, maximum), replacement)
    assert.equal(writer['add' + bits](p, one), maximum)
    assert.equal(Atomics.load(cells, pos / span), minimum)
    assert.equal(reader['compare' + bits](p, minimum, replacement), minimum)
    const reference = new View(new SharedArrayBuffer(span))
    for (const op of atomicUpdates) {
      for (const [before, operand] of [[minimum, one], [value, replacement], [maximum, value]]) {
        Atomics.store(reference, 0, before)
        writer['write' + bits](p, before)
        const old = Atomics[op](reference, 0, operand)
        assert.equal(reader[op + bits](p, operand), old, op)
        assert.equal(writer['read' + bits](p), Atomics.load(reference, 0), op)
      }
    }
    writer['write' + bits](p, replacement)
    for (const bad of [pos - 1, pos + span]) {
      assert.throws(() => writer['add' + bits](address(bad), one), WebAssembly.RuntimeError)
      assert.throws(() => reader['compare' + bits](address(bad), value, replacement), WebAssembly.RuntimeError)
      assert.throws(() => writer['write' + bits](address(bad), value), WebAssembly.RuntimeError)
      assert.throws(() => reader['read' + bits](address(bad)), WebAssembly.RuntimeError)
    }
    assert.equal(Atomics.load(cells, pos / span), replacement)
  }
  for (const [bits, storage] of packedAtomics) {
    const span = storage / 8
    const offset = 3 * span
    const data = new Uint8Array(heap.buffer, 0, 32)
    data.fill(0xa5)
    const write = writer[`write${bits}x${storage}`]
    const read = reader[`read${bits}x${storage}`]
    const pattern = 0x12345678fedcba98n
    write(address(offset), bits === 64 ? pattern : Number(BigInt.asIntN(32, pattern)))
    const low = BigInt.asUintN(storage, pattern)
    assert.equal(read(address(offset)), bits === 64 ? low : Number(low))
    const expected = new Uint8Array(32).fill(0xa5)
    for (let i = 0; i < span; i++) expected[offset + i] = Number((low >> BigInt(8 * i)) & 255n)
    assert.deepEqual(data, expected)
    const View = {8: Uint8Array, 16: Uint16Array, 32: Uint32Array}[storage]
    const reference = new View(new SharedArrayBuffer(span))
    const wide = bits === 64 ? BigInt : Number
    const value = 2 ** storage - 2
    const operand = 0x1_0000_0003
    for (const op of ['add', ...atomicUpdates, 'compare']) {
      const fn = writer[`${op}${bits}x${storage}`]
      const inputs = op === 'compare'
        ? [[value + 2 ** storage, operand], [value - 1, operand]]
        : [[operand], [-1]]
      for (const args of inputs) {
        data.fill(0xa5)
        write(address(offset), wide(value))
        Atomics.store(reference, 0, value)
        const old = Atomics[op === 'compare' ? 'compareExchange' : op](reference, 0, ...args)
        assert.equal(fn(address(offset), ...args.map(wide)), wide(old))
        expected.fill(0xa5)
        expected.set(new Uint8Array(reference.buffer), offset)
        assert.deepEqual(data, expected)
      }
      const invalid = span > 1 ? offset + 1 : heap.buffer.byteLength
      assert.throws(() => fn(address(invalid), ...inputs[0].map(wide)), WebAssembly.RuntimeError)
      assert.deepEqual(data, expected)
    }
    if (span > 1) {
      assert.throws(() => write(address(offset + 1), bits === 64 ? 0n : 0), WebAssembly.RuntimeError)
      assert.throws(() => read(address(offset + 1)), WebAssembly.RuntimeError)
      assert.deepEqual(data, expected)
    }
  }
  if (width === 'i32') {
    assert.throws(() => new WebAssembly.Instance(client, {
      env: {heap: new WebAssembly.Memory({initial: 1, maximum: 2})},
    }), WebAssembly.LinkError)
  }
}

for (const width of ['i32', 'i64']) {
  const source = `(import/memory heap "host" "heap" ${width}/T 1)
(fn put [(p ${width}/T) (x i64/T)] unit/T (memory/store-i64 heap :offset 3 :align 8 p x))
(fn get-word [(p ${width}/T)] i64/T (memory/load-i64 heap :align 1 :offset 3 p))
(fn get-half [(p ${width}/T)] i64/T (memory/load-i16-as-i64 heap :align 2 :offset 3 p))
(fn get-half-u [(p ${width}/T)] i64/T (memory/load-u16-as-i64 heap :offset 3 p))
(fn put-byte [(p ${width}/T) (x i64/T)] unit/T (memory/store-i64-as-i8 heap :offset 5 p x))
(fn put-single [(p ${width}/T) (x f32/T)] unit/T (memory/store-f32 heap :offset 1 p x))
(fn get-single [(p ${width}/T)] f32/T (memory/load-f32 heap :offset 1 p))
(fn put-double [(p ${width}/T) (x f64/T)] unit/T (memory/store-f64 heap :offset 9 p x))
(fn get-double [(p ${width}/T)] f64/T (memory/load-f64 heap :offset 9 p))`
  const heap = new WebAssembly.Memory(width === 'i32' ? {initial: 1} : {address: 'i64', initial: 1n})
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {host: {heap}}).exports
  const addr = width === 'i32' ? Number : BigInt
  const bytes = new DataView(heap.buffer)
  api.put(addr(2), 0x123456789abcff80n)
  assert.equal(bytes.getBigInt64(5, true), 0x123456789abcff80n)
  assert.equal(api['get-word'](addr(2)), 0x123456789abcff80n)
  assert.equal(api['get-half'](addr(2)), -128n)
  assert.equal(api['get-half-u'](addr(2)), 65408n)
  api['put-byte'](addr(0), 257n)
  assert.equal(bytes.getUint8(5), 1)
  api['put-single'](addr(22), -1.25)
  assert.equal(bytes.getFloat32(23, true), -1.25)
  assert.equal(api['get-single'](addr(22)), -1.25)
  api['put-double'](addr(32), -0)
  assert.ok(Object.is(bytes.getFloat64(41, true), -0))
  assert.ok(Object.is(api['get-double'](addr(32)), -0))
  assert.throws(() => api.put(addr(65526), 1n), WebAssembly.RuntimeError)
}

const wideMemoryProvider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(memory heap i64/T 1 2)
(export "heap" (memory heap))
(data heap (i64/literal "7") [42])`))).exports
const mixedMemory = new WebAssembly.Module(compile(`
(import mem/wide :as w)
(memory small i32/T 1)
(data small 4 [19])
(passive-data segment [21 22])
(fn pages [] i64/T (memory/size w/heap))
(fn grow [(count i64/T)] i64/T (memory/grow w/heap count))
(fn read-wide [(p i64/T)] i32/T (memory/load-byte w/heap p))
(fn read-small [(p i32/T)] i32/T (memory/load-byte small p))
(fn store-wide [(p i64/T) (v i32/T)] unit/T (memory/store-byte w/heap p v))
(fn copy-wide [(dst i64/T) (src i64/T) (n i64/T)] unit/T (memory/copy w/heap w/heap dst src n))
(fn from-small [(dst i64/T) (src i32/T) (n i32/T)] unit/T (memory/copy w/heap small dst src n))
(fn copy-to-small [(dst i32/T) (src i64/T) (n i32/T)] unit/T (memory/copy small w/heap dst src n))
(fn fill [(p i64/T) (n i64/T)] unit/T (memory/fill w/heap p 255 n))
(fn init [(p i64/T) (n i32/T)] unit/T (memory/init w/heap segment p 0 n))
(fn lane [(p i64/T)] i32/T
  (i8x16/extract-lane-unsigned (memory/load8-lane w/heap p (i8x16/splat 0) 13) 13))`,
  new Map([['mem/wide', '(import/memory heap "env" "heap" i64/T 1 2)']])))
const mixed = new WebAssembly.Instance(mixedMemory, {env: wideMemoryProvider}).exports
assert.equal(mixed.pages(), 1n)
assert.equal(mixed['read-wide'](7n), 42)
assert.equal(mixed.grow(1n), 1n)
assert.equal(mixed.pages(), 2n)
assert.equal(mixed.grow(1n), -1n)
mixed['from-small'](65536n, 4, 1)
assert.equal(mixed.lane(65536n), 19)
mixed['store-wide'](8n, 129)
mixed['copy-wide'](65537n, 8n, 1n)
mixed['copy-to-small'](5, 65537n, 1)
assert.equal(mixed['read-small'](5), 129)
mixed.fill(100n, 3n)
mixed.init(101n, 2)
assert.deepEqual([100n, 101n, 102n].map(mixed['read-wide']), [255, 21, 22])
assert.throws(() => mixed['read-wide'](4294967303n), WebAssembly.RuntimeError)
assert.throws(() => new WebAssembly.Instance(mixedMemory, {
  env: {heap: new WebAssembly.Memory({initial: 1, maximum: 2})},
}), WebAssembly.LinkError)

const listModule = compile(`
(import std/list)
(import std/pair)
(import std/option)
(import/fn classify "host" "classify" [i32/T] i32/T)
(import/fn emit "host" "emit" [i32/T i32/T] unit/T)
(fn/private build [(n i32/T) (items (list/T i32/T))] (list/T i32/T)
  (if (= n 0) items (build (- n 1) (list/prepend n items))))
(fn/private convert [(x i32/T)] (option/T i64/T)
  (if (= (classify x) 0) (variant option/T None)
    (variant option/T Some (i64/+ (i64/literal "9007199254740993") (i64/from-i32 x)))))
(import/fn wide "host" "wide" [i64/T] unit/T)
(fn collect [(n i32/T)] unit/T
  (list/fold (list/filter-map (build n (list/empty)) convert) ()
    (lambda [_ x] (wide x))))
(fn first [(n i32/T)] i64/T
  (option/value-or (list/find-map (build n (list/empty)) convert) (i64/literal "-1")))
(fn run [(n i32/T)] unit/T
  (let [matched remaining] (list/partition (build n (list/empty))
    (lambda [x] (!= (classify x) 0)))
    (do
      (list/fold matched () (lambda [_ x] (emit 0 x)))
      (list/fold remaining () (lambda [_ x] (emit 1 x))))))`)
for (const [size, keep] of [
  [0, () => true], [5, () => false], [5, () => true], [50000, x => x % 3 === 2],
]) {
  const visited = []
  const outputs = [[], []]
  const transformed = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(listModule), {host: {
    classify(x) { visited.push(x); return Number(keep(x)) },
    wide(x) { transformed.push(x) },
    emit(group, x) { outputs[group].push(x) },
  }}).exports
  api.run(size)
  const input = Array.from({length: size}, (_, i) => i + 1)
  assert.deepEqual(visited, input)
  assert.deepEqual(outputs, [input.filter(keep), input.filter(x => !keep(x))])
  visited.length = 0
  api.collect(size)
  const expected = input.filter(keep).map(x => 9007199254740993n + BigInt(x))
  assert.deepEqual(visited, input)
  assert.deepEqual(transformed, expected)
  visited.length = 0
  assert.equal(api.first(size), expected[0] ?? -1n)
  const first = input.findIndex(keep)
  assert.deepEqual(visited, first < 0 ? input : input.slice(0, first + 1))
}

const iteratorModule = compile(`
(import std/iter :as it)
(import std/list)
(import std/option)
(struct Box [(value i32/T)])
(fn box [(n i32/T)] Box (new Box n))
(import/fn observe "host" "observe" [i32/T] unit/T)
(fn/private build [(n i32/T) (items (list/T i32/T))] (list/T i32/T)
  (if (= n 0) items (build (- n 1) (list/prepend n items))))
(fn numbers [(n i32/T)] (it/T i32/T) (it/of-list (build n (list/empty))))
(fn pipeline [(source (it/T i32/T)) (minimum i32/T)] (it/T Box)
  (it/map
    (it/filter source (lambda [n] (do (observe n) (>= n minimum))))
    (lambda [n] (do (observe (- 0 n)) (box n)))))
(fn value [(item Box)] i32/T (get item value))
(fn limit [(items (it/T Box)) (n i32/T)] (it/T Box) (it/take items n))
(fn collect [(items (it/T Box))] (list/T Box) (list/of-iter items))
(fn boxes [(a Box) (b Box)] (array/T Box) (array/literal Box a b))
(fn array-cursor [(items (array/T Box))] (it/T Box) (it/of-array items))
(fn change [(items (array/T Box)) (index i32/T) (value Box)] unit/T (array/set items index value))
(fn zip-difference [(left (it/T i32/T)) (right (it/T Box))] (it/T i32/T)
  (it/zip-with left right (lambda [a b] (do (observe a) (- (value b) a)))))
(fn zipped-box [(left (it/T i32/T)) (right (it/T Box))] Box
  (match (it/next (it/zip left right))
    ((None) (trap))
    ((Some p) (get p second))))
(fn read-number [(source (it/T i32/T))] i32/T (option/value-or (it/next source) -1))
(fn seek [(source (it/T i32/T)) (target i32/T)] i32/T
  (option/value-or (it/find source (lambda [n] (do (observe n) (= n target)))) -1))
(fn sum [(source (it/T i32/T)) (initial i64/T)] i64/T
  (it/fold source initial
    (lambda [acc n] (do (observe n) (i64/+ acc (i64/from-i32 n))))))
(fn empty [] (list/T Box) (list/empty))
(fn prepend [(item Box) (items (list/T Box))] (list/T Box) (list/prepend item items))
(fn cursor [(items (list/T Box))] (it/T Box) (it/of-list items))
(fn take [(items (it/T Box)) (fallback Box)] Box (option/value-or (it/next items) fallback))`)
const visits = []
const iter = new WebAssembly.Instance(new WebAssembly.Module(iteratorModule), {
  host: {observe(n) { visits.push(n) }},
}).exports
const missing = iter.box(-1)
const a = iter.box(10)
const b = iter.box(20)
const items = iter.prepend(a, iter.prepend(b, iter.empty()))
const left = iter.cursor(items)
const right = iter.cursor(items)
assert.equal(iter.take(left, missing), a)
assert.equal(iter.take(left, missing), b)
assert.equal(iter.take(right, missing), a)
assert.equal(iter.take(left, missing), missing)
assert.equal(iter.take(right, missing), b)
assert.equal(iter.take(left, missing), missing)
assert.equal(iter.take(iter.cursor(iter.empty()), missing), missing)

const cursorItems = iter.boxes(a, b)
const firstReader = iter['array-cursor'](cursorItems)
const secondReader = iter['array-cursor'](cursorItems)
assert.equal(iter.take(firstReader, missing), a)
iter.change(cursorItems, 0, b)
iter.change(cursorItems, 1, a)
assert.equal(iter.take(firstReader, missing), a)
assert.equal(iter.take(secondReader, missing), b)
assert.equal(iter.take(secondReader, missing), a)
assert.equal(iter.take(firstReader, missing), missing)
assert.equal(iter.take(firstReader, missing), missing)

{
  const left = iter.numbers(4)
  const right = iter['array-cursor'](iter.boxes(a, b))
  const zipped = iter['zip-difference'](left, right)
  assert.deepEqual(visits, [])
  assert.equal(iter['read-number'](zipped), 9)
  assert.equal(iter['read-number'](zipped), 18)
  assert.equal(iter['read-number'](zipped), -1)
  assert.equal(iter['read-number'](zipped), -1)
  assert.equal(iter['read-number'](left), 4)
  assert.deepEqual(visits.splice(0), [1, 2])

  const untouched = iter['array-cursor'](iter.boxes(a, b))
  const exhausted = iter['zip-difference'](iter.numbers(0), untouched)
  assert.equal(iter['read-number'](exhausted), -1)
  assert.equal(iter['zipped-box'](iter.numbers(1), untouched), a)
  assert.equal(iter.take(untouched, missing), b)
}

const sourceCursor = iter.numbers(50002)
const mappedCursor = iter.pipeline(sourceCursor, 50000)
assert.deepEqual(visits, [])
assert.equal(iter.value(iter.take(mappedCursor, missing)), 50000)
assert.deepEqual(visits, [...Array.from({length: 50000}, (_, i) => i + 1), -50000])
visits.length = 0
assert.equal(iter['read-number'](sourceCursor), 50001)
assert.equal(iter.value(iter.take(mappedCursor, missing)), 50002)
assert.deepEqual(visits, [50002, -50002])
visits.length = 0
assert.equal(iter.take(mappedCursor, missing), missing)
assert.equal(iter.take(mappedCursor, missing), missing)
assert.deepEqual(visits, [])

const remaining = iter.numbers(50000)
assert.equal(iter['read-number'](remaining), 1)
assert.equal(iter.seek(remaining, 4), 4)
assert.deepEqual(visits, [2, 3, 4])
visits.length = 0
const initial = 9007199254740993n
assert.equal(iter.sum(remaining, initial), initial + 50000n * 50001n / 2n - 10n)
assert.deepEqual(visits, Array.from({length: 49996}, (_, i) => i + 5))
visits.length = 0
assert.equal(iter.sum(remaining, initial), initial)
assert.equal(iter.seek(remaining, 10), -1)
assert.deepEqual(visits, [])
const noMatch = iter.numbers(3)
assert.equal(iter.seek(noMatch, 10), -1)
assert.equal(iter['read-number'](noMatch), -1)
assert.deepEqual(visits, [1, 2, 3])

for (const [size, minimum, limit, firstUnread, expected] of [
  [4, 2, -2147483648, 1, []], [4, 2, 0, 1, []], [6, 2, 3, 5, [2, 3, 4]],
  [3, 2, 99, -1, [2, 3]], [0, 1, 2, -1, []],
]) {
  visits.length = 0
  const source = iter.numbers(size)
  const prefix = iter.limit(iter.pipeline(source, minimum), limit)
  assert.deepEqual(visits, [])
  const collected = iter.cursor(iter.collect(prefix))
  for (const n of expected) assert.equal(iter.value(iter.take(collected, missing)), n)
  assert.equal(iter.take(collected, missing), missing)
  assert.equal(iter.take(prefix, missing), missing)
  assert.equal(iter['read-number'](source), firstUnread)
  if (limit <= 0) assert.deepEqual(visits, [])
}
const collectedBoxes = iter.cursor(iter.collect(iter.limit(iter.cursor(items), 2)))
assert.equal(iter.take(collectedBoxes, missing), a)
assert.equal(iter.take(collectedBoxes, missing), b)

const callbackModule = compile(`
(import math/core :as m)
(import std/equal)
(import std/list)
(import std/option)
(fn (identity T) [(x T)] T x)
(fn (identity-for T) [] (-> T T) identity)
(fn (equal-for (T equal/Eq)) [] (-> T T bool/T) equal/same)
(fn generic-int [(n i32/T)] i32/T (apply ((identity-for i32/T)) n))
(fn generic-i64 [(n i64/T)] i64/T (apply ((identity-for i64/T)) n))
(fn compare [(x i32/T) (y i32/T)] bool/T (apply ((equal-for i32/T)) x y))
(fn mapped [(n i32/T)] i32/T
  (let values (list/map (list/prepend n (list/empty)) identity)
    (option/value-or (list/head values) -1)))
(fn direct [(n i32/T)] i32/T (apply m/twice n))
(fn capture [(n i32/T)] i32/T
  (let m/twice (lambda [(_ i32/T)] i32/T n)
    (apply (lambda [] i32/T (m/twice 0)))))
(fn from-module [(n i32/T)] i32/T (apply (m/pick) n))
(fn pass [(n i32/T)] i32/T (invoke m/twice n))
(fn/private shuttle [(n i32/T)] i32/T
  (if (= n 0) 42 (let next (factory) (next (- n 1)))))
(fn/private factory [] (-> i32/T i32/T) (lambda [n] (shuttle n)))
(fn bounce [(n i32/T)] i32/T (shuttle n))
(fn (invoke T) [(f (-> T T)) (n T)] T (f n))`,
  new Map([['math/core', `
(fn twice [(n i32/T)] i32/T (+ n n))
(fn pick [] (-> i32/T i32/T) increment)
(fn/private increment [(n i32/T)] i32/T (+ n 1))`]]))
const namedCallbacks = new WebAssembly.Instance(new WebAssembly.Module(callbackModule)).exports
assert.equal(namedCallbacks['generic-int'](-42), -42)
assert.equal(namedCallbacks['generic-i64'](9007199254740993n), 9007199254740993n)
assert.equal(namedCallbacks.compare(7, 7), 1)
assert.equal(namedCallbacks.compare(7, 8), 0)
assert.equal(namedCallbacks.mapped(42), 42)
assert.equal(namedCallbacks.bounce(100000), 42)
assert.equal(namedCallbacks.direct(21), 42)
assert.equal(namedCallbacks.capture(27), 27)
assert.equal(namedCallbacks['from-module'](41), 42)
assert.equal(namedCallbacks.pass(21), 42)

const directionModule = compile(`
(enum Direction (North) (South) (East) (West))
(global (mut visits) i32/T 0)
(fn/private visit [] i32/T
  (do (global/set visits (+ (global/get visits) 1)) (global/get visits)))
(fn/private direction [(n i32/T)] Direction
  (match n (0 (variant Direction North)) (1 (variant Direction South))
    (2 (variant Direction East)) (_ (variant Direction West))))
(fn classify [(n i32/T)] i32/T
  (match (direction n)
    ((:or (North) (South)) (visit))
    ((East) 30)
    ((West) 40)))
(fn guarded [(n i32/T) (allow bool/T)] i32/T
  (match (direction n)
    ((:or (North) (South)) :when allow (visit))
    (_ 0)))`)
const directions = new WebAssembly.Instance(new WebAssembly.Module(directionModule)).exports
assert.deepEqual([0, 1, 2, 3].map(n => directions.classify(n)), [1, 2, 30, 40])
assert.deepEqual([0, 1, 2, 3].map(n => directions.guarded(n, false)), [0, 0, 0, 0])
assert.deepEqual([0, 1, 2, 3].map(n => directions.guarded(n, true)), [3, 4, 0, 0])

const payloadModule = compile(`
(struct Box [(value i32/T)])
(enum Event (First Box i32/T) (Second i32/T Box) (Third Box bool/T i32/T) (Empty))
(fn evaluate [(tag i32/T) (n i32/T)] i32/T
  (let box (new Box 40)
    (let event (match tag
      (0 (variant Event First box n))
      (1 (variant Event Second n box))
      (2 (variant Event Third box true n))
      (_ (variant Event Empty)))
      (match event
        ((:or (First item delta) (Second delta item) (Third item _ delta))
          :when (> delta 0)
          (apply (lambda [] i32/T (+ (get item value) delta))))
        (_ -1)))))`)
const events = new WebAssembly.Instance(new WebAssembly.Module(payloadModule)).exports
assert.deepEqual([0, 1, 2, 3].map(tag => events.evaluate(tag, 2)), [42, 42, 42, -1])
assert.deepEqual([0, 1, 2, 3].map(tag => events.evaluate(tag, 0)), [-1, -1, -1, -1])

const nestedAlternatives = compile(`
(enum Value (Number i32/T) (Empty))
(enum Message (Left Value) (Right bool/T Value) (Stop))
(global (mut visits) i32/T 0)
(fn/private positive [(n i32/T)] bool/T
  (do (global/set visits (+ (global/get visits) 1)) (> n 0)))
(fn count [] i32/T (global/get visits))
(fn run [(side i32/T) (empty bool/T) (n i32/T)] i32/T
  (let/* [(v (if empty (variant Value Empty) (variant Value Number n)))
      (m (match side (0 (variant Message Left v)) (1 (variant Message Right true v))
        (2 (variant Message Right false v)) (_ (variant Message Stop))))]
    (match m
      ((:or (Left (Number x)) (Right true (Number x))) :when (positive x) x)
      ((:or (Left (Number _)) (Right true (Number _))) -1)
      ((:or (Left (Empty)) (Right true (Empty))) -2)
      ((Right false _) -3)
      ((Stop) -4))))`)
const nested = new WebAssembly.Instance(new WebAssembly.Module(nestedAlternatives)).exports
for (const [side, empty, n, expected] of [
  [0, false, 42, 42], [1, false, 17, 17], [1, false, -5, -1], [0, true, 0, -2],
  [1, true, 0, -2], [2, false, 42, -3], [2, true, 0, -3], [3, false, 42, -4],
]) {
  assert.equal(nested.run(side, empty, n), expected)
}
assert.equal(nested.count(), 3)

const sameConstructor = compile(`
(enum Row (Entry bool/T i32/T bool/T i32/T))
(global (mut calls) i32/T 0)
(fn/private positive [(n i32/T)] bool/T
  (do (global/set calls (+ (global/get calls) 1)) (> n 0)))
(fn count [] i32/T (global/get calls))
(fn choose [(left bool/T) (a i32/T) (right bool/T) (b i32/T)] i32/T
  (match (variant Row Entry left a right b)
    ((:or (Entry true x _ _) (Entry _ _ true x)) :when (positive x) x)
    (_ -1)))`)
const rows = new WebAssembly.Instance(new WebAssembly.Module(sameConstructor)).exports
assert.equal(rows.choose(true, 7, true, 9), 7)
assert.equal(rows.choose(true, 0, true, 9), -1)
assert.equal(rows.choose(false, 7, true, 9), 9)
assert.equal(rows.choose(false, 7, false, 9), -1)
assert.equal(rows.count(), 3)

const scalarAliases = compile(`
(import/fn mark "host" "mark" [i32/T] i32/T)
(fn range [(n i32/T) (allow bool/T)] i32/T
  (match (mark n)
    ((:as (:range 1 9) x) :when (do (mark (+ 10 x)) allow) (mark (+ 20 x)))
    ((:or (:as 2 x) (:as 8 x)) (mark (+ 30 x)))
    ((:as _ rest) (mark (- 0 rest)))))
(fn boolean [(flag bool/T) (allow bool/T)] i32/T
  (match (do (mark 1) flag)
    ((:as (:or false true) b) :when (do (mark 2) allow) (if b 3 4))
    ((:as _ b) (if b 5 6))))
(fn wide [(n i64/T)] i64/T
  (match n
    ((:as (:range (i64/literal "9007199254740992") (i64/literal "9007199254740994")) x) (i64/+ x (i64/literal "1")))
    ((:as _ x) x)))
(fn text-alias [] i32/T
  (match "hello"
    ((:as (:or "hi" "hello") word) (text/code-unit-length word))
    (_ 0)))`)
const scalarVisits = []
const scalar = new WebAssembly.Instance(new WebAssembly.Module(scalarAliases), {
  host: {mark(n) { scalarVisits.push(n); return n }},
}).exports
for (const [n, allow, result, trace] of [
  [2, 1, 22, [2, 12, 22]], [8, 0, 38, [8, 18, 38]], [10, 1, -10, [10, -10]],
]) {
  assert.equal(scalar.range(n, allow), result)
  assert.deepEqual(scalarVisits.splice(0), trace)
}
for (const [flag, allow, result] of [[1, 1, 3], [0, 1, 4], [1, 0, 5], [0, 0, 6]]) {
  assert.equal(scalar.boolean(flag, allow), result)
  assert.deepEqual(scalarVisits.splice(0), [1, 2])
}
assert.equal(scalar.wide(9007199254740993n), 9007199254740994n)
assert.equal(scalar.wide(-7n), -7n)
assert.equal(scalar['text-alias'](), 5)

const groupedBools = compile(`
(import/fn visit "test" "visit" [i32/T] i32/T)
(fn run [(subject bool/T) (enabled bool/T)] i32/T
  (match (do (visit 1) subject)
    ((:or true false) :when (do (visit 2) enabled) (visit 3))
    (true (visit 4))
    (false (visit 5))))
(fn both [(b bool/T)] i32/T (match b ((:or false true) 42)))`)
const boolVisits = []
const boolChoices = new WebAssembly.Instance(new WebAssembly.Module(groupedBools), {
  test: {visit(n) { boolVisits.push(n); return n }},
}).exports
for (const subject of [0, 1]) {
  assert.equal(boolChoices.both(subject), 42)
  for (const enabled of [0, 1]) {
    const expected = enabled ? 3 : subject ? 4 : 5
    assert.equal(boolChoices.run(subject, enabled), expected)
    assert.deepEqual(boolVisits.splice(0), [1, 2, expected])
  }
}

const nestedChoices = compile(`
(enum Row (Entry bool/T i32/T bool/T i32/T))
(enum P (Pair Row Row) (Absent))
(import/fn visit "test" "visit" [i32/T] i32/T)
(fn/private pick [(v P)] i32/T
  (match v
    ((Pair (:or (Entry true x _ _) (Entry _ _ true x))
        (:or (Entry true y _ _) (Entry _ _ true y)))
      :when (> (visit (+ x y)) 0) (+ x y))
    (_ -1)))
(fn run [(a i32/T) (take-first bool/T)] i32/T
  (pick (variant P Pair (variant Row Entry take-first a true 7) (variant Row Entry false 0 true 3))))
(fn absent [] i32/T (pick (variant P Absent)))`)
const visited = []
const choices = new WebAssembly.Instance(new WebAssembly.Module(nestedChoices), {
  test: {visit(n) { visited.push(n); return n }},
}).exports
assert.equal(choices.run(2, true), 5)
assert.equal(choices.run(-4, true), -1)
assert.equal(choices.run(-4, false), 10)
assert.equal(choices.absent(), -1)
assert.deepEqual(visited, [5, -1, 10])

const wholePatterns = compile(`
(enum E (Left i32/T) (Right i32/T) (Empty))
(struct R [(mut n i32/T)])
(import/fn visit "host" "visit" [i32/T] i32/T)
(fn inspect [(e E)] i32/T (match e ((Left x) x) ((Right x) (- 0 x)) ((Empty) 0)))
(fn choice [(e E)] i32/T
  (match (do (visit 1) e)
    ((:or (:as (Left x) item) (:as (Right x) item))
      :when (> (visit x) 0) (inspect item))
    ((:as _ other) (+ 100 (inspect other)))))
(fn left [(n i32/T)] i32/T (choice (variant E Left n)))
(fn right [(n i32/T)] i32/T (choice (variant E Right n)))
(fn empty [] i32/T (choice (variant E Empty)))
(fn record [(n i32/T)] i32/T
  (let r (new R n)
    (match r
      ((:as (:or {n 0} {n 1}) saved) (do (set saved n 42) (get r n)))
      ((:as {} saved) (get saved n)))))`)
const wholeVisits = []
const whole = new WebAssembly.Instance(new WebAssembly.Module(wholePatterns), {
  host: {visit(n) { wholeVisits.push(n); return n }},
}).exports
assert.equal(whole.left(7), 7)
assert.equal(whole.right(7), -7)
assert.equal(whole.right(-4), 104)
assert.equal(whole.empty(), 100)
assert.deepEqual(wholeVisits, [1, 7, 1, 7, 1, -4, 1])
assert.deepEqual([whole.record(0), whole.record(1), whole.record(9)], [42, 42, 9])

const refAliases = compile(`
(struct R [(n i32/T)])
(fn/private read [(r (Nullable R))] i32/T
  (match r
    ((:as null original) (if (ref/is-null original) -1 0))
    ((:as (non-null item) original)
      (+ (get item n) (get (ref/require-non-null original) n)))))
(fn run [(present bool/T)] i32/T
  (read (if present (ref/nullable (new R 21)) (ref/null R))))
(fn classify [(v eq/T)] i32/T
  (match v
    ((:as (i31 item) original) :when (> (i32/from-i31 item) 0)
      (if (ref/test i31/T original) (i32/from-i31 item) 0))
    ((:as _ original) (if (ref/test i31/T original) -1 -2))))`)
const refsWithAliases = new WebAssembly.Instance(new WebAssembly.Module(refAliases)).exports
assert.equal(refsWithAliases.run(true), 42)
assert.equal(refsWithAliases.run(false), -1)
assert.equal(refsWithAliases.classify(9), 9)
assert.equal(refsWithAliases.classify(-4), -1)

const capturedPattern = compile(`
(struct Cell [(mut n i32/T)])
(enum Value (Present Cell) (Absent))
(struct Holder [(mut item Value)])
(fn run [(accept bool/T)] i32/T
  (let/* [(cell (new Cell 7))
    (holder (new Holder (variant Value Present cell)))]
    (match holder
      ({item (:as (Present current) whole)}
        :when (do (set holder item (variant Value Absent)) (set current n 42) accept)
        (match whole ((Present original) (get original n)) ((Absent) -1)))
      ({item (Absent)} 10)
      (_ 0))))`)
const capturedValue = new WebAssembly.Instance(new WebAssembly.Module(capturedPattern)).exports
assert.equal(capturedValue.run(true), 42)
assert.equal(capturedValue.run(false), 10)

const mutableChoice = compile(`
(enum Kind (Small i32/T) (Large i32/T) (Absent))
(struct Box [(mut kind Kind)])
(fn run [(n i32/T) (accept bool/T)] i32/T
  (let box (new Box (variant Kind Large n))
    (match box
      ({kind (:or (Small x) (Large x))}
        :when (do (set box kind (variant Kind Small (+ x 10))) accept) x)
      ({kind (Small x)} x)
      (_ -1))))`)
const mutableField = new WebAssembly.Instance(new WebAssembly.Module(mutableChoice)).exports
assert.equal(mutableField.run(7, true), 7)
assert.equal(mutableField.run(7, false), 17)

const modules = new Map([
  ['v1.2/local', '(memory bytes 1 2) (data bytes 4 [7]) (passive-data seed [11])'],
  ['platform/host', '(import/memory bytes "host" "buffer" 1 3) (data bytes 4 [21]) (passive-data seed [31])'],
])
const source = `
(import v1.2/local :as a)
(import platform/host :as b)
(export "owned" (memory a/bytes))
(export "shared" (memory b/bytes))
(fn put [] unit/T (memory/store-i64 a/bytes 8 (i64/literal "9007199254740993")))
(fn read [] i64/T (memory/load-i64 b/bytes 8))
(fn copy [] unit/T (memory/copy b/bytes a/bytes 8 8 8))
(fn init [] unit/T (memory/init a/bytes b/seed 0 0 1))
(fn drop [] unit/T (data/drop b/seed))
(fn restore [] unit/T (memory/init a/bytes a/seed 0 0 1))
(fn write16 [(p i32/T) (v i32/T)] unit/T (memory/store-i16 a/bytes p v))
(fn signed16 [(p i32/T)] i32/T (memory/load-i16 a/bytes p))
(fn unsigned16 [(p i32/T)] i32/T (memory/load-u16 a/bytes p))
(fn signed8 [(p i32/T)] i32/T (memory/load-byte-signed a/bytes p))
(fn grow [] i32/T (memory/grow a/bytes 1))`
const shared = new WebAssembly.Memory({initial: 1, maximum: 3})
const mod = new WebAssembly.Module(compile(source, modules))
const api = new WebAssembly.Instance(mod, {host: {buffer: shared}}).exports
assert.equal(api.shared, shared)
assert.notEqual(api.owned, shared)
assert.equal(new Uint8Array(shared.buffer)[4], 21)
assert.equal(new Uint8Array(api.owned.buffer)[4], 7)
api.put()
api.copy()
assert.equal(api.read(), 9007199254740993n)
api.init()
assert.equal(new Uint8Array(api.owned.buffer)[0], 31)
api.drop()
assert.throws(() => api.init(), WebAssembly.RuntimeError)
api.restore()
assert.equal(new Uint8Array(api.owned.buffer)[0], 11)
const ownedBytes = new Uint8Array(api.owned.buffer)
for (const address of [1, 65534]) {
  assert.equal(api.write16(address, 0x123480ff), 0)
  assert.deepEqual([...ownedBytes.slice(address, address + 2)], [255, 128])
  assert.equal(api.signed16(address), -32513)
  assert.equal(api.unsigned16(address), 33023)
  assert.equal(api.signed8(address), -1)
  assert.equal(api.signed8(address + 1), -128)
}
for (const address of [65535, -1]) {
  assert.throws(() => api.signed16(address), WebAssembly.RuntimeError)
  assert.throws(() => api.unsigned16(address), WebAssembly.RuntimeError)
  assert.throws(() => api.write16(address, 0), WebAssembly.RuntimeError)
}
assert.equal(ownedBytes[65535], 128)
assert.equal(new Uint8Array(shared.buffer)[65535], 0)
assert.equal(api.grow(), 1)
assert.equal(shared.buffer.byteLength, 65536)

const packedWidths = [8, 16, 32]
const packedFunctions = packedWidths.map(bits => `
(fn signed${bits} [(p i32/T)] i64/T (memory/load-i${bits}-as-i64 bytes p))
(fn unsigned${bits} [(p i32/T)] i64/T (memory/load-u${bits}-as-i64 bytes p))
(fn write${bits} [(p i32/T) (v i64/T)] unit/T (memory/store-i64-as-i${bits} bytes p v))`).join('\n')
const packedModule = compile('(memory bytes 1) (export "bytes" (memory bytes))' + packedFunctions)
const packed = new WebAssembly.Instance(new WebAssembly.Module(packedModule)).exports
const octets = new Uint8Array(packed.bytes.buffer)
for (const bits of packedWidths) {
  const width = bits / 8
  const readSigned = packed[`signed${bits}`]
  const readUnsigned = packed[`unsigned${bits}`]
  const write = packed[`write${bits}`]
  for (const address of [3, octets.length - width]) {
    for (const value of [0n, 0x12345678fedcba98n, -1n, 1n << BigInt(bits - 1)]) {
      octets.fill(0x55, address - 1, address + width + 1)
      assert.equal(write(address, value), 0)
      for (let i = 0; i < width; i++) {
        assert.equal(octets[address + i], Number((value >> BigInt(8 * i)) & 255n))
      }
      assert.equal(octets[address - 1], 0x55)
      if (address + width < octets.length) assert.equal(octets[address + width], 0x55)
      assert.equal(readSigned(address), BigInt.asIntN(bits, value))
      assert.equal(readUnsigned(address), BigInt.asUintN(bits, value))
    }
  }
  const outside = octets.length - width + 1
  const before = octets.slice(-width)
  assert.throws(() => write(outside, 0n), WebAssembly.RuntimeError)
  assert.deepEqual(octets.slice(-width), before)
  assert.throws(() => readSigned(outside), WebAssembly.RuntimeError)
  assert.throws(() => readUnsigned(outside), WebAssembly.RuntimeError)
}

const ordering = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/order :as o)
(import std/equal)
(struct Score [(points i32/T)])
(fn/private compare-score [(a Score) (b Score)] o/T
  (o/compare (get a points) (get b points)))
(impl o/Ord Score (compare compare-score))
(fn/private same-score [(a Score) (b Score)] bool/T (= (get a points) (get b points)))
(impl equal/Eq Score (equal same-score))
(fn/private (same-rank (Item o/Ord)) [(a Item) (b Item)] bool/T (equal/same a b))
(fn tied [(a i32/T) (b i32/T)] bool/T (same-rank (new Score a) (new Score b)))
(fn/private (rank (Item o/Ord)) [(a Item) (b Item)] i32/T
  (match (o/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn small [(a i32/T) (b i32/T)] i32/T (rank a b))
(fn large [(a i64/T) (b i64/T)] i32/T (rank a b))
(fn score [(a i32/T) (b i32/T)] i32/T (rank (new Score a) (new Score b)))
(fn ties-keep-left [] bool/T
  (let/* [(left (new Score 7)) (right (new Score 7))]
    (and (ref/same left (o/min left right)) (ref/same left (o/max left right)))))`))).exports
assert.equal(ordering['ties-keep-left'](), 1)
assert.equal(ordering.tied(5, 5), 1)
assert.equal(ordering.tied(5, 6), 0)
for (const [compare, values] of [
  [ordering.small, [-2147483648, -1, 0, 1, 2147483647]],
  [ordering.large, [-(1n << 63n), -1n, 0n, 1n, (1n << 63n) - 1n]],
  [ordering.score, [-2147483648, 0, 2147483647]],
]) {
  for (const left of values) {
    for (const right of values) {
      assert.equal(compare(left, right), left < right ? -1 : left > right ? 1 : 0)
    }
  }
}

const search = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/array)
(import std/pair)
(import std/order)
(import std/equal)
(struct Entry [(priority i32/T)])
(global (mut comparisons) i32/T 0)
(fn/private descending [(a Entry) (b Entry)] order/T
  (do
    (global/set comparisons (+ (global/get comparisons) 1))
    (order/compare (get b priority) (get a priority))))
(impl order/Ord Entry (compare descending))
(fn/private same-entry [(a Entry) (b Entry)] bool/T (= (get a priority) (get b priority)))
(impl equal/Eq Entry (equal same-entry))
(fn/private entries [(length i32/T)] (array/T Entry)
  (array/init length (lambda [i] (new Entry (- 100 (i32/div i 3))))))
(fn find-entry [(length i32/T) (key i32/T)] i32/T
  (do (global/set comparisons 0) (array/lower-bound (entries length) (new Entry key))))
(fn after-entry [(length i32/T) (key i32/T)] i32/T
  (do (global/set comparisons 0) (array/upper-bound (entries length) (new Entry key))))
(fn/private range-entry [(length i32/T) (key i32/T)] (pair/T i32/T i32/T)
  (do (global/set comparisons 0) (array/equal-range (entries length) (new Entry key))))
(export/values "range-entry" range-entry)
(fn probes [] i32/T (global/get comparisons))
(fn find-number [(key i32/T)] i32/T
  (array/lower-bound (array/literal i32/T -2147483648 -5 -5 -5 3 2147483647) key))`))).exports
for (const [key, index] of [[-2147483648, 0], [-5, 1], [-4, 4], [3, 4], [4, 5], [2147483647, 5]]) {
  assert.equal(search['find-number'](key), index)
}
for (const length of [0, 1, 2, 9, 1024]) {
  const priorities = Array.from({length}, (_, i) => 100 - Math.floor(i / 3))
  for (const key of [101, 100, 99, 98, 0, -241, -242]) {
    const expected = priorities.findIndex(priority => priority <= key)
    assert.equal(search['find-entry'](length, key), expected < 0 ? length : expected)
    assert.ok(search.probes() <= Math.ceil(Math.log2(length + 1)))
    const limit = Math.ceil(Math.log2(length + 1))
    const first = expected < 0 ? length : expected
    const after = priorities.findIndex(priority => priority < key)
    const end = after < 0 ? length : after
    assert.equal(search['after-entry'](length, key), end)
    assert.ok(search.probes() <= limit)
    assert.deepEqual(search['range-entry'](length, key), [first, end])
    assert.ok(search.probes() <= limit + Math.ceil(Math.log2(length - first + 1)))
  }
}

const pairEquality = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair :as p)
(import std/equal :as eq)
(fn (nested (A eq/Eq)) [(x A) (y A) (left bool/T) (right bool/T)] bool/T
  (eq/same (p/make (p/make 7 x) left) (p/make (p/make 7 y) right)))
(fn compare [(a i32/T) (b i32/T) (x bool/T) (y bool/T)] bool/T (nested a b x y))`))).exports
assert.equal(pairEquality.compare(42, 42, 1, 1), 1)
assert.equal(pairEquality.compare(42, 41, 1, 1), 0)
assert.equal(pairEquality.compare(42, 42, 1, 0), 0)

const enumEquality = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/array)
(import std/equal)
(import std/option)
(import std/result)
(import std/pair)
(import std/list)
(import std/queue)
(import std/order)
(struct Probe [(value i32/T)])
(global (mut count) i32/T 0)
(fn/private same [(a Probe) (b Probe)] bool/T
  (do (global/set count (+ (global/get count) 1)) (= (get a value) (get b value))))
(impl equal/Eq Probe (equal same))
(fn/private compare-probes [(a Probe) (b Probe)] order/T
  (do
    (global/set count (+ (global/get count) 1))
    (order/compare (get a value) (get b value))))
(impl order/Ord Probe (compare compare-probes))
(fn probes [(length i32/T)] (array/T Probe) (array/repeat (new Probe 1) length))
(fn change [(items (array/T Probe)) (at i32/T) (n i32/T)] unit/T
  (array/set items at (new Probe n)))
(fn arrays [(a (array/T Probe)) (b (array/T Probe))] bool/T (equal/same a b))
(fn array-rank [(a (array/T Probe)) (b (array/T Probe))] i32/T
  (match (order/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn sort-rows [(a (array/T Probe)) (b (array/T Probe)) (c (array/T Probe))] (array/T (array/T Probe))
  (array/sorted (array/literal (array/T Probe) a b c)))
(fn row-at [(rows (array/T (array/T Probe))) (index i32/T)] (array/T Probe)
  (array/get rows index))
(fn nested-arrays [(a (array/T Probe)) (b (array/T Probe))] bool/T
  (equal/same (array/literal (array/T Probe) a) (array/literal (array/T Probe) b)))
(fn calls [] i32/T (global/get count))
(fn empty [] (list/T Probe) (list/empty))
(fn prepend [(n i32/T) (rest (list/T Probe))] (list/T Probe)
  (list/prepend (new Probe n) rest))
(fn range [(n i32/T) (rest (list/T Probe))] (list/T Probe)
  (if (= n 0) rest (range (- n 1) (prepend n rest))))
(fn queue-empty [] (queue/T Probe) (queue/empty))
(fn queue-push [(q (queue/T Probe)) (x i32/T)] (queue/T Probe)
  (queue/push q (new Probe x)))
(fn queue-tail [(q (queue/T Probe))] (queue/T Probe)
  (match (queue/pop q) ((Some p) (get p second)) ((None) (trap))))
(fn queues [(a (queue/T Probe)) (b (queue/T Probe))] bool/T (equal/same a b))
(fn queue-rank [(a (queue/T Probe)) (b (queue/T Probe))] i32/T
  (match (order/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn lists [(a (list/T Probe)) (b (list/T Probe))] bool/T (equal/same a b))
(fn rank [(a (list/T Probe)) (b (list/T Probe))] i32/T
  (match (order/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn min-left [(a (list/T Probe)) (b (list/T Probe))] bool/T
  (ref/same (order/min a b) a))
(fn nested-lists [(a (list/T Probe)) (b (list/T Probe))] bool/T
  (equal/same (list/prepend a (list/empty)) (list/prepend b (list/empty))))
(fn/private optional [(present bool/T) (n i32/T)] (option/T Probe)
  (if present (variant option/T Some (new Probe n)) (variant option/T None)))
(fn/private outcome [(ok bool/T) (n i32/T)] (result/T (pair/T i32/T (option/T Probe)) Probe)
  (if ok (variant result/T Ok (pair/make 1 (optional true n)))
    (variant result/T Err (new Probe n))))
(fn options [(a bool/T) (x i32/T) (b bool/T) (y i32/T)] bool/T
  (equal/same (optional a x) (optional b y)))
(fn key-rank [(a i32/T) (a-present bool/T) (x i32/T) (b i32/T) (b-present bool/T) (y i32/T)] i32/T
  (match (order/compare (pair/make (new Probe a) (optional a-present x))
    (pair/make (new Probe b) (optional b-present y)))
    ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn result-rank [(a bool/T) (x i32/T) (b bool/T) (y i32/T)] i32/T
  (match (order/compare (outcome a x) (outcome b y)) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(fn results [(a bool/T) (x i32/T) (b bool/T) (y i32/T)] bool/T
  (equal/same (outcome a x) (outcome b y)))`))).exports
{
  const {probes, change, arrays, calls} = enumEquality
  const compare = (a, b, expected, visits) => {
    const before = calls()
    assert.equal(arrays(a, b), expected)
    assert.equal(calls() - before, visits)
  }
  compare(probes(0), probes(0), 1, 0)
  compare(probes(1), probes(2), 0, 0)
  const a = probes(20_000), b = probes(20_000)
  compare(a, b, 1, 20_000)
  change(b, 2, 9)
  compare(a, b, 0, 3)
  assert.equal(enumEquality['nested-arrays'](a, b), 0)
  change(b, 2, 1)
  assert.equal(enumEquality['nested-arrays'](a, b), 1)
  const rank = (left, right, expected, visits) => {
    const before = calls()
    assert.equal(enumEquality['array-rank'](left, right), expected)
    assert.equal(calls() - before, visits)
  }
  rank(a, b, 0, 20_000)
  rank(probes(0), a, -1, 0)
  rank(a, probes(2), 1, 2)
  change(a, 1, -3)
  rank(a, b, -1, 2)
  const prefix = probes(1)
  const rows = enumEquality['sort-rows'](b, a, prefix)
  for (const [i, expected] of [prefix, a, b].entries()) {
    assert.equal(enumEquality['row-at'](rows, i), expected)
  }
}
for (const [a, ap, x, b, bp, y, rank, calls] of [
  [1, 1, 9, 2, 1, 1, -1, 1], [2, 0, 9, 1, 1, 9, 1, 1],
  [1, 0, 0, 1, 0, 0, 0, 1], [1, 0, 9, 1, 1, 0, -1, 1],
  [1, 1, 9, 1, 0, 0, 1, 1], [1, 1, 9, 1, 1, 2, 1, 2],
  [1, 1, 2, 1, 1, 9, -1, 2], [1, 1, 9, 1, 1, 9, 0, 2],
]) {
  const before = enumEquality.calls()
  assert.equal(enumEquality['key-rank'](a, ap, x, b, bp, y), rank)
  assert.equal(enumEquality.calls() - before, calls)
}
for (const okLeft of [0, 1]) {
  for (const okRight of [0, 1]) {
    for (const right of [-1, 0, 1]) {
      const before = enumEquality.calls()
      const expected = okLeft === okRight ? Math.sign(0 - right) : okLeft ? -1 : 1
      assert.equal(enumEquality['result-rank'](okLeft, 0, okRight, right), expected)
      assert.equal(enumEquality.calls() - before, Number(okLeft === okRight))
    }
  }
}
for (const [compare, isOption] of [[enumEquality.options, true], [enumEquality.results, false]]) {
  for (const a of [0, 1]) {
    for (const b of [0, 1]) {
      for (const y of [42, 43]) {
        const before = enumEquality.calls()
        const bothAbsent = isOption && a === 0 && b === 0
        assert.equal(compare(a, 42, b, y), Number(a === b && (bothAbsent || y === 42)))
        assert.equal(enumEquality.calls() - before, Number(a === b && !bothAbsent))
      }
    }
  }
}

{
  const {empty, prepend, range, lists, calls} = enumEquality
  const make = values => values.reduceRight((rest, value) => prepend(value, rest), empty())
  function check(compare, left, right, expected, comparisons) {
    const before = calls()
    assert.equal(compare(left, right), Number(expected))
    assert.equal(calls() - before, comparisons)
  }
  const makeQueue = values => values.reduce(enumEquality['queue-push'], enumEquality['queue-empty']())
  // Dropping a sentinel moves the rear list to the front without changing the test values.
  const rotated = values => enumEquality['queue-tail'](makeQueue([-1, ...values]))
  for (const [left, right, expected, comparisons] of [
    [[], [], true, 0], [[], [7], false, 0], [[7], [], false, 0],
    [[1, 2], [1, 2, 3], false, 2], [[1, 2, 3], [1, 2], false, 2],
    [[1, 2, 3], [9, 2, 3], false, 1], [[1, 2, 3], [1, 9, 3], false, 2],
    [[1, 2, 3], [1, 2, 3], true, 3],
  ]) {
    check(enumEquality.queues, rotated(left), makeQueue(right), expected, comparisons)
    check(lists, make(left), make(right), expected, comparisons)
    check(enumEquality['nested-lists'], make(left), make(right), expected, comparisons)
  }
  for (const [left, right, expected, comparisons] of [
    [[], [], 0, 0], [[3], [], 1, 0], [[], [3], -1, 0],
    [[1, 2], [1, 2, -1], -1, 2], [[1, 2, 3], [1, 2], 1, 2],
    [[8], [7, 9], 1, 1], [[1, 8, 999], [1, 9, -3], -1, 2],
  ]) {
    check(enumEquality.rank, make(left), make(right), expected, comparisons)
    check(enumEquality['queue-rank'], rotated(left), makeQueue(right), expected, comparisons)
  }
  const values = Array.from({length: 30000}, (_, i) => i)
  const front = rotated(values), rear = makeQueue(values)
  check(enumEquality.queues, front, rear, true, values.length)
  check(enumEquality.queues, front, front, true, values.length)
  check(enumEquality['queue-rank'], front, rear, 0, values.length)
  assert.equal(enumEquality['min-left'](make([1, 2]), make([1, 2])), 1)
  const long = range(100000, empty())
  check(enumEquality.rank, long, range(100000, empty()), 0, 100000)
  check(lists, long, range(100000, empty()), true, 100000)
  check(lists, long, long, true, 100000)
}

const exceptionModule = compile(`
(import errors/events :as e)
(tag stop [])
(export "stop" (tag stop))
(export "payload" (tag e/problem))
(global (mut ticks) i32/T 0)
(fn tick [] i32/T (do (global/set ticks (+ (global/get ticks) 1)) (global/get ticks)))
(fn count [] i32/T (global/get ticks))
(fn stop-now [] i64/T (throw stop))
(fn mixed [] bool/T (throw e/problem (tick) (i64/from-i32 (tick)) (f32/literal "1.5") (f64/literal -2.5)))
(fn early [] i32/T (throw e/problem (tick) (return 17) (f32/from-i32 (tick)) (f64/from-i32 (tick))))`,
  new Map([['errors/events', '(tag problem [i32/T i64/T f32/T f64/T])']]))
const exceptions = new WebAssembly.Instance(new WebAssembly.Module(exceptionModule)).exports
assert.throws(() => exceptions['stop-now'](), e =>
  e instanceof WebAssembly.Exception && e.is(exceptions.stop) && !e.is(exceptions.payload))
assert.throws(() => exceptions.mixed(), e => {
  assert.ok(e instanceof WebAssembly.Exception && e.is(exceptions.payload) && !e.is(exceptions.stop))
  assert.deepEqual([0, 1, 2, 3].map(i => e.getArg(exceptions.payload, i)), [1, 2n, 1.5, -2.5])
  return true
})
assert.equal(exceptions.early(), 17)
assert.equal(exceptions.count(), 3)

const consumerModule = new WebAssembly.Module(compile(`
(tag local [])
(import host/events :as events)
(export "received" (tag events/problem))
(export "local" (tag local))
(fn fail [(code i32/T) (detail i64/T)] i32/T
  (throw events/problem code detail (f32/literal "3.5") (f64/literal -4.5)))
(fn stop-now [] i32/T (throw events/stop))
(fn local-stop [] i32/T (throw local))`, new Map([['host/events', `
(import/tag problem "provider" "payload" [i32/T i64/T f32/T f64/T])
(import/tag stop "provider" "stop" [])`]])))
const consumer = new WebAssembly.Instance(consumerModule, {provider: exceptions}).exports
assert.equal(consumer.received, exceptions.payload)
assert.throws(() => consumer.fail(17, -42n), e => {
  assert.ok(e instanceof WebAssembly.Exception && e.is(exceptions.payload))
  assert.deepEqual([0, 1, 2, 3].map(i => e.getArg(exceptions.payload, i)), [17, -42n, 3.5, -4.5])
  return true
})
assert.throws(() => consumer['stop-now'](), e => e.is(exceptions.stop) && !e.is(consumer.local))
assert.throws(() => consumer['local-stop'](), e => e.is(consumer.local) && !e.is(exceptions.stop))
const wrongOrder = new WebAssembly.Tag({parameters: ['i64', 'i32', 'f32', 'f64']})
assert.throws(() => new WebAssembly.Instance(consumerModule, {
  provider: {payload: wrongOrder, stop: exceptions.stop},
}), WebAssembly.LinkError)

const handlerModule = new WebAssembly.Module(compile(`
(import host/events :as e)
(import/fn invoke "host" "invoke" [i32/T] i64/T)
(tag stop [])
(fn run [(mode i32/T)] i64/T
  (try (invoke mode)
    (catch e/problem [code detail] (i64/+ (i64/from-i32 code) detail))))
(fn early [(mode i32/T)] i64/T
  (i64/+ (i64/from-i32 1)
    (try (return (invoke mode)) (catch e/problem [_ detail] detail))))
(fn nested [] i64/T
  (try
    (try (throw stop) (catch stop [] (throw e/problem 7 (i64/from-i32 11))))
    (catch e/problem [a b] (i64/- b (i64/from-i32 a)))))
(fn capture [] i32/T
  (apply (try (throw e/problem 23 (i64/from-i32 0))
    (catch e/problem [code _] (lambda [] i32/T code)))))`,
  new Map([['host/events', '(import/tag problem "host" "problem" [i32/T i64/T])']])))
const problem = new WebAssembly.Tag({parameters: ['i32', 'i64']})
const unrelated = new WebAssembly.Tag({parameters: ['i32', 'i64']})
const handlers = new WebAssembly.Instance(handlerModule, {host: {
  problem,
  invoke(mode) {
    if (mode === 0) return 90n
    throw new WebAssembly.Exception(mode === 1 ? problem : unrelated, [3, 40n])
  },
}}).exports
assert.equal(handlers.run(0), 90n)
assert.equal(handlers.run(1), 43n)
assert.throws(() => handlers.run(2), e => e instanceof WebAssembly.Exception && e.is(unrelated))
assert.equal(handlers.early(0), 90n)
assert.equal(handlers.early(1), 41n)
assert.equal(handlers.nested(), 4n)
assert.equal(handlers.capture(), 23)

const multiCatch = new WebAssembly.Module(compile(`
(import host/tags :as t)
(tag stop [])
(fn dispatch [(mode i32/T)] i32/T
  (try
    (match mode
      (0 90)
      (1 (throw t/second 3))
      (2 (throw stop))
      (_ (throw t/first 7)))
    (catch stop [] 5)
    (catch t/first [n] (+ 10 n))
    (catch t/second [n] (+ 20 n))))
(fn outward [] i32/T
  (try
    (try (throw stop)
      (catch stop [] (throw t/second 31))
      (catch t/second [_] 0))
    (catch t/second [n] n)))`, new Map([['host/tags', `
(import/tag first "host" "first" [i32/T])
(import/tag second "host" "second" [i32/T])`]])))
const first = new WebAssembly.Tag({parameters: ['i32']})
for (const second of [new WebAssembly.Tag({parameters: ['i32']}), first]) {
  const api = new WebAssembly.Instance(multiCatch, {host: {first, second}}).exports
  assert.deepEqual([0, 1, 2, 3].map(api.dispatch), [90, first === second ? 13 : 23, 5, 17])
  assert.equal(api.outward(), 31)
}

const fallbackModule = compile(`
(import lib/fallback :as f)
(import/fn foreign "host" "foreign" [] i32/T)
(tag known [i32/T])
(fn run [(mode i32/T)] i32/T
  (try
    (match mode (0 7) (1 (throw known 13)) (2 (trap)) (_ (foreign)))
    (catch known [n] n)
    (catch/all (f/value))))
(fn only [] i32/T (try (foreign) (catch/all 51)))
(fn outer [] i32/T
  (try (try (foreign) (catch/all (throw known 55))) (catch known [n] n)))`,
  new Map([['lib/fallback', '(fn value [] i32/T 42)']]))
const foreignTag = new WebAssembly.Tag({parameters: ['i64']})
const fallback = new WebAssembly.Instance(new WebAssembly.Module(fallbackModule), {host: {
  foreign() { throw new WebAssembly.Exception(foreignTag, [123n]) },
}}).exports
assert.equal(fallback.run(0), 7)
assert.equal(fallback.run(1), 13)
assert.throws(() => fallback.run(2), WebAssembly.RuntimeError)
assert.equal(fallback.run(3), 42)
assert.equal(fallback.only(), 51)
assert.equal(fallback.outer(), 55)

const original = new WebAssembly.Exception(foreignTag, [9876543210n])
const captureExceptions = new WebAssembly.Module(compile(`
(import/fn fail "host" "fail" [] i32/T)
(fn/private (identity T) [(x T)] T x)
(fn/private propagate [(original exception)] i32/T (rethrow original))
(fn forward [] i32/T
  (try (fail) (catch/all [caught] (propagate (identity caught)))))
(fn delayed [] (-> i32/T)
  (try (do (fail) (lambda [] i32/T 0))
    (catch/all [caught] (lambda [] i32/T (rethrow caught)))))
(fn invoke [(callback (-> i32/T))] i32/T (apply callback))`))
const captured = new WebAssembly.Instance(captureExceptions, {host: {
  fail() { throw original },
}}).exports
function isOriginal(error) {
  assert.equal(error, original)
  assert.equal(error.getArg(foreignTag, 0), 9876543210n)
  return true
}
assert.throws(() => captured.forward(), isOriginal)
const deferredRethrow = captured.delayed()
assert.throws(() => captured.invoke(deferredRethrow), isOriginal)

const taggedCaptureModule = new WebAssembly.Module(compile(`
(import signals/events :as e)
(import/fn fail "host" "fail" [] i64/T)
(fn handle [] i64/T
  (try (fail)
    (catch/ref e/problem [code detail original]
      (if (< code 0) (rethrow original) (i64/+ (i64/from-i32 code) detail)))
    (catch/all (i64/from-i32 -1))))`,
  new Map([['signals/events', '(import/tag problem "host" "problem" [i32/T i64/T])']])))
const signal = new WebAssembly.Tag({parameters: ['i32', 'i64']})
let incoming = new WebAssembly.Exception(signal, [7, 12345678910n])
const taggedCapture = new WebAssembly.Instance(taggedCaptureModule, {host: {
  problem: signal,
  fail() { throw incoming },
}}).exports
assert.equal(taggedCapture.handle(), 12345678917n)
incoming = new WebAssembly.Exception(signal, [-3, 999n])
assert.throws(() => taggedCapture.handle(), e => {
  assert.equal(e, incoming)
  assert.deepEqual([0, 1].map(i => e.getArg(signal, i)), [-3, 999n])
  return true
})
incoming = new WebAssembly.Exception(new WebAssembly.Tag({parameters: ['i32', 'i64']}), [7, 2n])
assert.equal(taggedCapture.handle(), -1n)

const laneCases = [0, 1, 2, 3]
const laneFunctions = laneCases.map(replaced => `
(fn/private replace${replaced} [(v v128/T) (n i32/T)] v128/T (i32x4/replace-lane v ${replaced} n))
${laneCases.map(read => `
(fn read${replaced}-${read} [(base i32/T) (value i32/T) (updated bool/T)] i32/T
  (let/* [(original (i32x4/splat base))
    (changed (replace${replaced} original value))]
    (i32x4/extract-lane (select changed original updated) ${read})))`).join('\n')}`).join('\n')
const vectors = new WebAssembly.Instance(new WebAssembly.Module(compile(laneFunctions + `
(fn zero [] i32/T (i32x4/extract-lane (array/get (array/new-default v128/T 1) 0) 3))`))).exports
assert.equal(vectors.zero(), 0)
for (const replaced of laneCases) {
  for (const read of laneCases) {
    const extract = vectors[`read${replaced}-${read}`]
    assert.equal(extract(-2147483648, 2147483647, 0), -2147483648)
    assert.equal(extract(-2147483648, 2147483647, 1), read === replaced ? 2147483647 : -2147483648)
  }
}

const vectorOps = [
  ['add', '+', (a, b) => (a + b) | 0],
  ['sub', '-', (a, b) => (a - b) | 0],
  ['mul', '*', Math.imul],
]
const laneArithmetic = vectorOps.map(([name, op]) => laneCases.map(lane => `
(fn ${name}${lane} [(a i32/T) (b i32/T) (c i32/T) (d i32/T) (e i32/T) (f i32/T) (g i32/T) (h i32/T)] i32/T
  (i32x4/extract-lane (i32x4/${op} (pack a b c d) (pack e f g h)) ${lane}))`).join('\n')).join('\n')
const maskCases = [
  ['=', (a, b) => a === b], ['!=', (a, b) => a !== b],
  ['<', (a, b) => a < b], ['<=', (a, b) => a <= b],
  ['>', (a, b) => a > b], ['>=', (a, b) => a >= b],
  ['less-unsigned', (a, b) => (a >>> 0) < (b >>> 0)],
  ['less-equal-unsigned', (a, b) => (a >>> 0) <= (b >>> 0)],
  ['greater-unsigned', (a, b) => (a >>> 0) > (b >>> 0)],
  ['greater-equal-unsigned', (a, b) => (a >>> 0) >= (b >>> 0)],
]
const comparisons = maskCases.map(([op], i) => `
(fn compare${i} [] unit/T
  (memory/store-v128 data-page 32
    (i32x4/${op} (memory/load-v128 data-page 0) (memory/load-v128 data-page 16))))`).join('\n')
const arithmetic = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(memory data-page 1)
(export "page" (memory data-page))
(fn mask-bits [] i32/T (i32x4/bitmask (memory/load-v128 data-page 32)))
(fn any-set [] bool/T (v128/any-true (memory/load-v128 data-page 32)))
(fn all-set [] bool/T (i32x4/all-true (memory/load-v128 data-page 32)))
(fn blend [] unit/T
  (memory/store-v128 data-page 48
    (v128/bit-select (memory/load-v128 data-page 0)
      (memory/load-v128 data-page 16)
      (memory/load-v128 data-page 32))))
(fn add-into [(dest i32/T) (a i32/T) (b i32/T)] unit/T
  (memory/store-v128 data-page dest
    (i32x4/+ (memory/load-v128 data-page a) (memory/load-v128 data-page b))))
(fn/private pack [(a i32/T) (b i32/T) (c i32/T) (d i32/T)] v128/T
  (i32x4/replace-lane
    (i32x4/replace-lane (i32x4/replace-lane (i32x4/splat a) 1 b) 2 c)
    3 d))
${laneArithmetic}
${comparisons}`))).exports
for (const [left, right] of [
  [[2147483647, -2147483648, 65536, -7], [1, 1, 65536, 3]],
  [[-2147483648, 2147483647, -1, 123456789], [-1, 2147483647, 1, -987654321]],
]) {
  for (const [name, , reference] of vectorOps) {
    for (const lane of laneCases) {
      assert.equal(arithmetic[`${name}${lane}`](...left, ...right), reference(left[lane], right[lane]))
    }
  }
}

const vectorMemory = new DataView(arithmetic.page.buffer)
const leftLanes = [-2147483648, -1, 7, 2147483647]
const rightLanes = [2147483647, -1, 9, -2147483648]
for (const lane of laneCases) {
  vectorMemory.setInt32(4 * lane, leftLanes[lane], true)
  vectorMemory.setInt32(16 + 4 * lane, rightLanes[lane], true)
}
for (const [i, [, compare]] of maskCases.entries()) {
  arithmetic[`compare${i}`]()
  for (const lane of laneCases) {
    const expected = compare(leftLanes[lane], rightLanes[lane]) ? 0xffffffff : 0
    assert.equal(vectorMemory.getUint32(32 + 4 * lane, true), expected)
  }
}
for (const [mask, bits, any, all] of [
  [[0, 0, 0, 0], 0, 0, 0],
  [[-1, 1, 2, 3], 1, 1, 1],
  [[0x55555555, 0, -2147483648, -1], 12, 1, 0],
]) {
  for (const lane of laneCases) vectorMemory.setInt32(32 + 4 * lane, mask[lane], true)
  assert.equal(arithmetic['mask-bits'](), bits)
  assert.equal(arithmetic['any-set'](), any)
  assert.equal(arithmetic['all-set'](), all)
  arithmetic.blend()
  for (const lane of laneCases) {
    const expected = (leftLanes[lane] & mask[lane]) | (rightLanes[lane] & ~mask[lane])
    assert.equal(vectorMemory.getInt32(48 + lane * 4, true), expected)
  }
}
for (const lane of laneCases) {
  vectorMemory.setInt32(1 + lane * 4, 2147483647 - lane, true)
  vectorMemory.setInt32(19 + lane * 4, 1 + lane * 2, true)
}
const lastVector = vectorMemory.byteLength - 16
arithmetic['add-into'](lastVector, 1, 19)
for (const lane of laneCases) {
  assert.equal(vectorMemory.getInt32(lastVector + lane * 4, true), -2147483648 + lane)
}
const beforeTrap = new Uint8Array(arithmetic.page.buffer).slice()
for (const args of [[lastVector + 1, 1, 19], [1, lastVector + 1, 19], [1, 19, -1]]) {
  assert.throws(() => arithmetic['add-into'](...args), WebAssembly.RuntimeError)
  assert.deepEqual(new Uint8Array(arithmetic.page.buffer), beforeTrap)
}

// Keep scalar floating-point values in Wasm so that JS never converts a NaN.
const shapes = [
  ['i8x16', 'i32', 1, 0x12345680n, 0x765432ffn],
  ['i16x8', 'i32', 2, 0x13578000n, 0x2468ffffn],
  ['i32x4', 'i32', 4, 0x80000000n, 0x7fffffffn],
  ['i64x2', 'i64', 8, 0x8123456789abcdefn, 0x76543210fedcba98n],
  ['f32x4', 'f32', 4, 0x80000000n, 0x7fa12345n],
  ['f64x2', 'f64', 8, 0x8000000000000000n, 0x7ff123456789abcdn],
]
const laneClients = shapes.map(([shape, scalar, width]) => {
  const last = 16 / width - 1
  const extra = width < 4 ? `
    (fn unsigned-${shape} [] i32/T
      (${shape}/extract-lane-unsigned (memory/load-v128 m 16) ${last}))` : ''
  return `
    (fn build-${shape} [] unit/T
      (memory/store-v128 m 16
        (${shape}/replace-lane (${shape}/splat (memory/load-${scalar} m 0))
          ${last} (memory/load-${scalar} m 8))))
    (fn read-${shape} [] unit/T
      (memory/store-${scalar} m 32
        (${shape}/extract-lane (memory/load-v128 m 16) ${last})))
    ${extra}`
}).join('\n')
const shapeApi = new WebAssembly.Instance(new WebAssembly.Module(compile(
  '(memory m 1) (export "page" (memory m))' + laneClients))).exports
const shapeMemory = new DataView(shapeApi.page.buffer)
for (const [shape, , width, base, changed] of shapes) {
  shapeMemory.setBigUint64(0, base, true)
  shapeMemory.setBigUint64(8, changed, true)
  shapeApi[`build-${shape}`]()
  for (let i = 0; i < 16; i++) {
    const bits = i < 16 - width ? base : changed
    assert.equal(shapeMemory.getUint8(16 + i), Number((bits >> BigInt(8 * (i % width))) & 255n))
  }
  shapeApi[`read-${shape}`]()
  if (width < 4) {
    assert.equal(shapeMemory.getInt32(32, true), Number(BigInt.asIntN(8 * width, changed)))
    assert.equal(shapeApi[`unsigned-${shape}`](), Number(BigInt.asUintN(8 * width, changed)))
  } else {
    const result = width === 8 ? shapeMemory.getBigUint64(32, true) : BigInt(shapeMemory.getUint32(32, true))
    assert.equal(result, changed)
  }
}

checkSimdArithmetic(compile)
checkSimdComparisons(compile)
checkSimdShifts(compile)
checkSimdBits(compile)
checkBytePermutations(compile)
checkRelaxedLaneSelect(compile)
checkSaturatingArithmetic(compile)
checkNarrowVectorLoads(compile)
checkVectorMemoryLanes(compile)
checkVectorWidening(compile)
checkVectorNarrowing(compile)
checkVectorPairSums(compile)
checkFloatUnary(compile)
checkFloatMinMax(compile)
checkRelaxedMultiplyAdd(compile)
checkIntegerUnary(compile)
checkVectorConversions(compile)
checkRelaxedTruncation(compile)
checkRelaxedProducts(compile)

{
  const source = `
(import std/pair)
(type/alias Nested (pair/T (pair/T i32/T i32/T) (pair/T i32/T i32/T)))
(global (mut calls) i32/T 0)
(fn/private make [(x i32/T)] Nested
  (do (global/set calls (+ (global/get calls) 1))
    (pair/make (pair/make x 1) (pair/make 2 3))))
(fn count [] i32/T (global/get calls))
(fn use [(x i32/T)] i32/T
  (let/* [([[x a] [_ b]] (make (+ x 1)))
    ([x [_ y]] (pair/make (+ x a) (pair/make 0 b)))]
    (apply (lambda [] (+ x y)))))
(fn discard [] i32/T (let [[_ _] [_ _]] (make 0) (count)))
(fn exit [] i32/T (let [[x _] _] (as Nested (return 42)) false))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  assert.equal(api.use(37), 42)
  assert.equal(api.count(), 1)
  assert.equal(api.discard(), 2)
  assert.equal(api.exit(), 42)
}

{
  let binder = 'leaf', type = 'i32/T', value = '42'
  let nested = '(mark 42)'
  const aliases = [], bindings = []
  for (let i = 0; i < 100; i++) {
    aliases.push(`(type/alias Layer${i} (pair/T i32/T ${type}))`)
    type = `Layer${i}`
    bindings.push(`((v${i} ${type}) (pair/make 0 ${value}))`)
    nested = `(as ${type} (pair/make (mark ${i}) ${nested}))`
    value = `v${i}`
    binder = `[_ ${binder}]`
  }
  const binary = compile(`(import std/pair)
${aliases.join('\n')}
(import/fn mark "test" "mark" [i32/T] i32/T)
(fn (identity A) [(x A)] A x)
(fn (first A) [(x A) (ignored i32/T)] A x)
(fn ascribed [] i32/T (array/get ${'(as (array/T _) '.repeat(12000)}(array/literal _ (mark 42))${')'.repeat(12000)} 0))
(fn early [] i32/T (first ${'(identity '.repeat(4000)}(as i32/T (return (mark 7)))${')'.repeat(4000)} (mark 8)))
(fn nested [] i32/T (let ${binder} ${nested} leaf))
(fn deep [] i32/T (let/* [${bindings.join('\n')}] (let ${binder} ${value} leaf)))`)
  const seen = []
  const {exports} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  })
  assert.equal(exports.deep(), 42)
  assert.deepEqual(seen, [])
  assert.equal(exports.nested(), 42)
  assert.deepEqual(seen, [...Array.from({length: 100}, (_, i) => 99 - i), 42])
  seen.length = 0
  assert.equal(exports.early(), 7)
  assert.deepEqual(seen, [7])
  seen.length = 0
  assert.equal(exports.ascribed(), 42)
  assert.deepEqual(seen, [42])
}

{
  const depth = 160
  const declarations = []
  let record = '(mark 42)', variant = '(mark 42)', inferred = '(mark 42)'
  let inferredRecord = '(mark 42)'
  let recordType = 'i32/T', variantType = 'i32/T', binder = 'leaf', unwrap = 'value', projection = 'value'
  for (let i = 0; i < depth; i++) {
    declarations.push(`(type/alias Row${i} (pair/T i32/T ${recordType}))`)
    declarations.push(`(type/alias Box${i} (Box ${variantType}))`)
    recordType = `Row${i}`
    variantType = `Box${i}`
    record = `(as ${recordType} (new pair/T (mark ${i}) ${record}))`
    variant = `(as ${variantType} (variant Box Wrap (mark ${i}) ${variant}))`
    inferredRecord = `(new pair/T (mark ${i}) ${inferredRecord})`
    inferred = `(variant Box Wrap (mark ${i}) ${inferred})`
    binder = `[_ ${binder}]`
    unwrap = `(open ${unwrap})`
    projection = `(get ${projection} second)`
  }
  const binary = compile(`(import std/pair)
(enum (Box A) (Wrap i32/T A))
(fn (open A) [(box (Box A))] A (match box ((Wrap _ x) x)))
(import/fn mark "test" "mark" [i32/T] i32/T)
${declarations.join('\n')}
(struct Cell [(mut field unit/T)])
(fn projected [] i32/T (let value ${record} ${projection}))
(fn writes [(c Cell)] unit/T ${'(set c field '.repeat(4000)}()${')'.repeat(4000)})
(fn run-writes [] i32/T (do (writes (new Cell ())) 17))
(fn receiver-exit [] bool/T (set (as Cell (return true)) field (do (mark 1) ())))
(fn rhs-exit [] i32/T (set (do (mark 1) (new Cell ())) field (return (mark 2))))
(fn records [] i32/T (let ${binder} ${record} leaf))
(fn inferred-records [] i32/T (let ${binder} ${inferredRecord} leaf))
(fn variants [] i32/T (let value ${variant} ${unwrap}))
(fn inferred [] i32/T (let value ${inferred} ${unwrap}))
(fn early [] i32/T (let value (as Row0 (new pair/T (return (mark 7)) (mark 8))) 0))`)
  const seen = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  }).exports
  const order = [...Array.from({length: depth}, (_, i) => depth - 1 - i), 42]
  for (const make of [api.projected, api.records, api['inferred-records'], api.variants, api.inferred]) {
    seen.length = 0
    assert.equal(make(), 42)
    assert.deepEqual(seen, order)
  }
  seen.length = 0
  assert.equal(api.early(), 7)
  assert.deepEqual(seen, [7])
  seen.length = 0
  assert.equal(api['run-writes'](), 17)
  assert.equal(api['receiver-exit'](), 1)
  assert.deepEqual(seen, [])
  assert.equal(api['rhs-exit'](), 2)
  assert.deepEqual(seen, [1, 2])
}

{
  const depth = 4000
  const layers = (call, leaf) => call.repeat(depth) + leaf + ')'.repeat(depth)
  const binary = compile(`
(import/fn mark "test" "mark" [i32/T] i32/T)
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(fn closures [(f (-> i32/T i32/T))] i32/T ${layers('(f ', '0')})
(fn native [(f (FnRef i32/T i32/T))] i32/T ${layers('(apply f ', '0')})
(fn closure-run [(delta i32/T)] i32/T (closures (lambda [x] (+ x delta))))
(fn native-run [] i32/T (native (ref/func inc)))
(fn/private selected [] (FnRef i32/T i32/T) (do (mark 1) (ref/func inc)))
(fn ordered [] i32/T (apply (selected) (mark 2)))
(fn arg-exit [] i32/T (apply (selected) (return (mark 3))))
(fn callee-exit [] bool/T (apply (as (-> i32/T i32/T) (return true)) (mark 4)))`)
  const seen = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  }).exports
  assert.equal(api['closure-run'](2), 2 * depth)
  assert.equal(api['native-run'](), depth)
  assert.equal(api.ordered(), 3)
  assert.deepEqual(seen, [1, 2])
  seen.length = 0
  assert.equal(api['arg-exit'](), 3)
  assert.deepEqual(seen, [1, 3])
  seen.length = 0
  assert.equal(api['callee-exit'](), 1)
  assert.deepEqual(seen, [])
}

const constructors = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(import std/pair)
(import std/list)
(fn contextual-map [(items (list/T i32/T)) (offset i32/T)] (list/T i32/T)
  (list/map items (lambda [item] (+ item offset))))
(fn map-flags [(offset i32/T)] i32/T
  (let/* [(counter (new Counter 0))
    (numbers (list/prepend 2 (list/prepend 0 (list/empty))))
    (flags (list/map numbers (lambda [n] (do (bump counter) (> n offset)))))]
    (+ (get counter value)
      (+ (if (option/value-or (list/head flags) false) 10 0)
        (if (option/value-or (list/head (list/tail flags)) false) 100 0)))))
(fn captured-callback [] i32/T
  (let mapped (contextual-map (list/prepend 40 (list/empty)) 2)
    (option/value-or (list/head mapped) 0)))
(fn nested-callback [(x i32/T)] (-> i32/T (-> i32/T))
  (lambda [y] (lambda [] (return (+ x y)))))
(fn escaped-callback [] i32/T (apply (apply (nested-callback 39) 3)))
(fn inferred-result [(short bool/T)] i64/T
  (let/* [(counter (new Counter 0))
    (choose (lambda [(x i32/T)] (if short (return (i64/from-i32 x)) (i64/literal "40"))))
    (make (lambda [] (lambda [] (apply choose (bump counter)))))
    (run (apply make))]
    (i64/+ (apply run) (i64/from-i32 (get counter value)))))
(fn empty-numbers [] (list/T i32/T) (list/empty))
(fn (identity A) [(value A)] A value)
(fn result-context [] i32/T
  (option/value-or (list/head (list/prepend 42 (identity (list/empty)))) 0))
(fn early [] bool/T (identity (return true)))
(fn (first A) [(value A) (ignored bool/T)] A value)
(fn exit-before-result [] bool/T (first 42 (return true)))
(struct Counter [(mut value i32/T)])
(fn bump [(counter Counter)] i32/T
  (do (set counter value (+ (get counter value) 1)) (get counter value)))
(global annotated i32/T (as i32/T (+ 20 (as i32/T 22))))
(fn ascribed [] i32/T
  (let/* [(c (new Counter 0))
    (v (as (option/T i32/T) (variant option/T Some (bump c))))]
    (+ (global/get annotated) (+ (option/value-or v 0) (get c value)))))
(fn ascribed-exit [] i64/T
  (as bool/T (return (i64/literal "42"))))
(fn typed-locals [] i32/T
  (let/* [((counter Counter) (new Counter 0))
    ((x i32/T) (bump counter))
    ((x i32/T) (+ (* 10 x) (bump counter)))
    ((items (list/T i32/T)) (list/empty))]
    (+ x (option/value-or (list/head items) 0))))
(fn typed-exit [] i32/T
  (let (unused (list/T bool/T)) (return 42) false))
(fn inferred [] i32/T
  (let/* [(counter (new Counter 0))
          (p (new pair/T (variant option/T Some (bump counter)) (bump counter)))]
    (+ (* 10 (option/value-or (get p first) 0)) (get p second))))
(fn choose [] (-> bool/T (option/T i32/T))
  (lambda [(present bool/T)] (option/T i32/T)
    (if present (return (variant option/T Some 42)) (variant option/T None))))
(fn run [(present bool/T)] i32/T
  (let pair (pair/make (apply (choose) present) 7)
    (option/value-or (get pair first) (get pair second))))`))).exports
assert.equal(constructors['inferred-result'](1), 2n)
assert.equal(constructors['inferred-result'](0), 41n)
assert.equal(constructors['map-flags'](1), 12)
assert.equal(constructors['map-flags'](-1), 112)
assert.equal(constructors['captured-callback'](), 42)
assert.equal(constructors['escaped-callback'](), 42)
assert.equal(constructors['result-context'](), 42)
assert.equal(constructors.early(), 1)
assert.equal(constructors['exit-before-result'](), 1)
assert.equal(constructors.ascribed(), 44)
assert.equal(constructors['ascribed-exit'](), 42n)
assert.equal(constructors['typed-locals'](), 12)
assert.equal(constructors['typed-exit'](), 42)
assert.equal(constructors.inferred(), 12)
assert.equal(constructors.run(1), 42)
assert.equal(constructors.run(0), 7)

const dispatch = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(global (mut effects) i32/T 0)
(enum Event (Small i32/T) (Wide i64/T) (Pair i32/T i32/T) (Empty))
(fn source [(n i32/T)] Event
  (do (mark 1)
    (match n (0 (variant Event Small 42)) (1 (variant Event Wide (i64/literal "9007199254740993")))
      (2 (variant Event Pair 2 3)) (_ (variant Event Empty)))))
(fn enum-result [(n i32/T)] i64/T
  (do (global/set effects 0)
    (match (source n)
      ((Pair x y) (do (mark 2) (i64/from-i32 (+ x y))))
      ((Wide x) (do (mark 3) (return x)))
      ((Small x) (do (mark 4) (i64/from-i32 x)))
      (_ (do (mark 5) (i64/literal "-1"))))))
(fn trace [] i32/T (global/get effects))
(fn mark [(value i32/T)] i32/T
  (do (global/set effects (+ (* 10 (global/get effects)) value)) value))
(fn run [(n i32/T)] i32/T
  (do (global/set effects 0)
    (match (do (mark 1) n) (-1 (mark 2)) (2 (mark 3)) (0 (mark 4)) (_ (mark 5)))
    (global/get effects)))
(fn grouped [(n i32/T)] i32/T
  (do (global/set effects 0)
    (match (do (mark 1) n)
      ((:or -2 0 1) (mark 2))
      ((:or 2 3) (mark 3))
      (_ (mark 4)))))
(fn ranges [(n i32/T) (allow bool/T)] i32/T
  (do (global/set effects 0)
    (match (do (mark 1) n)
      ((:or -1 (:range 0 127)) :when (do (mark 2) allow) (mark 3))
      ((:range -2147483648 0) (mark 4))
      ((:range 0 127) (mark 5))
      ((:range 128 2147483647) (mark 6)))))
(fn wide-range [(n i64/T) (allow bool/T)] i32/T
  (do (global/set effects 0)
    (match (do (mark 1) n)
      ((:or (i64/literal "-9223372036854775808")
          (:range (i64/literal "9007199254740993") (i64/literal "9007199254740995")))
        :when (do (mark 2) allow) (mark 3))
      ((:range (i64/literal "-9223372036854775808") (i64/literal "9007199254740992")) (mark 4))
      ((:range (i64/literal "9007199254740992") (i64/literal "9223372036854775807")) (mark 5)))))
(fn payload-wide [(n i64/T)] i32/T
  (match (variant Event Wide n)
    ((Wide (:range (i64/literal "9223372036854775806") (i64/literal "9223372036854775807"))) 1)
    (_ 0)))
(fn payload-range [(n i32/T)] i32/T
  (match (variant Event Small n)
    ((Small (:range 48 57)) 1)
    (_ 0)))
(fn sparse [(n i32/T)] i32/T
  (match n ((:or -2147483648 2147483647) 1) (_ 0)))
(fn guarded [(n i32/T)] i32/T
  (do (global/set effects 0)
    (match (do (mark 1) n)
      ((:or 0 1) :when (= (mark 2) n) (mark 3))
      ((:or 1 2) (mark 4))
      (_ (mark 5)))))
(fn edge [(n i32/T)] i64/T
  (match n
    (2147483647 (return (i64/literal "10")))
    (2147483645 (i64/literal "20"))
    (2147483646 (i64/literal "30"))
    (_ (i64/literal "40"))))`))).exports
for (const [input, allow, trace] of [
  [-2147483648, 1, 14], [-1, 1, 123], [0, 0, 124], [1, 0, 125],
  [127, 1, 123], [128, 1, 16], [2147483647, 1, 16],
]) {
  dispatch.ranges(input, allow)
  assert.equal(dispatch.trace(), trace)
}
for (const n of [
  -(1n << 63n), -(1n << 63n) + 1n, 9007199254740992n, 9007199254740993n,
  9007199254740994n, 9007199254740995n, 9007199254740996n, (1n << 63n) - 1n,
]) {
  for (const allow of [0, 1]) {
    const guarded = n === -(1n << 63n) || (n >= 9007199254740993n && n <= 9007199254740995n)
    const body = guarded && allow ? 3 : n <= 9007199254740992n ? 4 : 5
    assert.equal(dispatch['wide-range'](n, allow), body)
    assert.equal(dispatch.trace(), (guarded ? 120 : 10) + body)
  }
}
for (const offset of [1n, 2n, 3n]) {
  assert.equal(dispatch['payload-wide']((1n << 63n) - offset), Number(offset <= 2n))
}
for (const input of [47, 48, 57, 58]) {
  assert.equal(dispatch['payload-range'](input), Number(input >= 48 && input <= 57))
}
for (const [input, trace] of [[-2, 12], [0, 12], [1, 12], [2, 13], [3, 13], [-1, 14], [4, 14]]) {
  dispatch.grouped(input)
  assert.equal(dispatch.trace(), trace)
}
for (const [input, trace] of [[0, 125], [1, 124], [2, 14], [3, 15]]) {
  dispatch.guarded(input)
  assert.equal(dispatch.trace(), trace)
}
for (const [input, value] of [[-2147483648, 1], [2147483647, 1], [0, 0]]) {
  assert.equal(dispatch.sparse(input), value)
}
for (const [input, effects] of [[-1, 12], [2, 13], [0, 14], [1, 15], [-2, 15], [3, 15]]) {
  assert.equal(dispatch.run(input), effects)
}
for (const [input, value] of [[2147483647, 10n], [2147483645, 20n], [2147483646, 30n], [-2147483648, 40n]]) {
  assert.equal(dispatch.edge(input), value)
}

for (const [input, result, trace] of [[0, 42n, 14], [1, 9007199254740993n, 13], [2, 5n, 12], [3, -1n, 15]]) {
  assert.equal(dispatch['enum-result'](input), result)
  assert.equal(dispatch.trace(), trace)
}

const elements = ['i32', 'i64', 'f32', 'f64', 'bool', 'unit', 'funcref']
const defaultArrays = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(global (mut calls) i32/T 0)
(fn size [] i32/T (do (global/set calls (+ 1 (global/get calls))) 2))
(fn once [] i32/T
  (let a (array/new-default i32/T (size))
    (do (array/set a 1 40) (+ (array/get a 1) (+ (array/get a 0) (global/get calls))))))
(fn length [(n i32/T)] i32/T (array/length (array/new-default i32/T n)))
(fn exit-size [] i32/T (array/length (array/new-default i64/T (return 42))))
${elements.map(name => {
  const type = name === 'funcref' ? name : name + '/T'
  return `(fn read-${name} [] ${type} (array/get (array/new-default ${type} 2) 1))`
}).join('\n')}`))).exports
for (const type of elements) {
  const expected = type === 'i64' ? 0n : type === 'funcref' ? null : 0
  assert.equal(defaultArrays[`read-${type}`](), expected)
}
assert.equal(defaultArrays.once(), 41)
assert.equal(defaultArrays.length(0), 0)
assert.throws(() => defaultArrays.length(-1), WebAssembly.RuntimeError)
assert.equal(defaultArrays['exit-size'](), 42)

const dataModule = new WebAssembly.Module(compile(`
(import pkg/blobs :as blobs)
(passive-data seed [7])
(fn make [(offset i32/T) (n i32/T)] byte-array/T (byte-array/from-data blobs/seed offset n))
(fn patch [(out byte-array/T) (to i32/T) (from i32/T) (n i32/T)] unit/T
  (byte-array/init-data blobs/seed out to from n))
(fn local [(out byte-array/T)] unit/T (byte-array/init-data seed out 0 0 1))
(fn drop [] unit/T (data/drop blobs/seed))
(fn byte [(out byte-array/T) (i i32/T)] i32/T (byte-array/get out i))
(fn size [(out byte-array/T)] i32/T (byte-array/length out))
(fn early [] i32/T (byte-array/length (byte-array/from-data blobs/seed (return 42) (trap))))`,
  new Map([['pkg/blobs', '(passive-data seed [11 22 255])']])))
const data = new WebAssembly.Instance(dataModule).exports
const slice = data.make(1, 2)
const copy = data.make(1, 2)
assert.equal(data.byte(slice, 1), 255)
data.local(slice)
assert.equal(data.byte(slice, 0), 7)
assert.equal(data.byte(copy, 0), 22)
data.patch(slice, 1, 0, 1)
assert.equal(data.byte(slice, 1), 11)
assert.equal(data.size(data.make(3, 0)), 0)
assert.equal(data.early(), 42)
for (const [start, n] of [[3, 1], [4, 0], [-1, 1], [0, -1]]) {
  assert.throws(() => data.make(start, n), WebAssembly.RuntimeError)
}
assert.throws(() => data.patch(slice, 1, 0, 2), WebAssembly.RuntimeError)
assert.throws(() => data.patch(slice, 0, 2, 2), WebAssembly.RuntimeError)
assert.equal(data.byte(slice, 0), 7)
data.drop()
assert.equal(data.byte(copy, 1), 255)
assert.throws(() => data.make(0, 1), WebAssembly.RuntimeError)
assert.throws(() => data.patch(slice, 0, 0, 1), WebAssembly.RuntimeError)
assert.equal(data.size(data.make(0, 0)), 0)
data.patch(slice, 2, 0, 0)

const numericLayouts = [
  ['i32', 4, 'getInt32'], ['i64', 8, 'getBigInt64'],
  ['f32', 4, 'getFloat32'], ['f64', 8, 'getFloat64'],
]
const raw = Uint8Array.of(99, 1, 2, 3, 4, 5, 6, 240, 191, 0, 0, 0, 128, 0, 0, 0, 128)
const view = new DataView(raw.buffer)
const numericData = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import samples/data :as samples)
(fn drop [] unit/T (data/drop samples/source))
(fn early [] i32/T (array/init-data samples/source (return 42) (trap) (trap) (trap)))
${numericLayouts.map(([type]) => `
(fn make-${type} [(start i32/T) (n i32/T)] (array/T ${type}/T) (array/from-data ${type}/T samples/source start n))
(fn patch-${type} [(a (array/T ${type}/T)) (at i32/T) (from i32/T) (n i32/T)] unit/T
  (array/init-data samples/source a at from n))
(fn get-${type} [(a (array/T ${type}/T)) (i i32/T)] ${type}/T (array/get a i))`).join('\n')}`,
  new Map([['samples/data', `(passive-data source [${raw.join(' ')}])`]])))).exports
const savedNumbers = []
for (const [type, width, read] of numericLayouts) {
  const make = numericData[`make-${type}`]
  const get = numericData[`get-${type}`]
  const count = (raw.length - 1) / width
  const array = make(1, count)
  for (let i = 0; i < count; i++) {
    assert.equal(get(array, i), view[read](1 + width * i, true))
  }
  const patch = numericData[`patch-${type}`]
  patch(array, 1, 0, 1)
  assert.equal(get(array, 1), view[read](0, true))
  const snapshot = () => Array.from({length: count}, (_, i) => get(array, i))
  const before = snapshot()
  for (const [to, from, n] of [[count - 1, 0, 2], [0, 2, count], [-1, 0, 1], [0, 0, -1]]) {
    assert.throws(() => patch(array, to, from, n), WebAssembly.RuntimeError)
    assert.deepEqual(snapshot(), before)
  }
  patch(array, count, raw.length, 0)
  savedNumbers.push(() => assert.equal(get(array, 0), view[read](1, true)))
  make(raw.length, 0)
  for (const [offset, length] of [[2, count], [1, count + 1], [raw.length + 1, 0], [-1, 0], [0, -1]]) {
    assert.throws(() => make(offset, length), WebAssembly.RuntimeError)
  }
}
assert.equal(numericData.early(), 42)
numericData.drop()
for (const check of savedNumbers) check()
assert.throws(() => numericData['make-i64'](0, 1), WebAssembly.RuntimeError)

const callbacks = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import app/hooks :as h)
(fn make [(at i32/T) (n i32/T)] (array/T funcref) (array/from-elements h/entries at n))
(fn read [(a (array/T funcref)) (at i32/T)] funcref (array/get a at))
(fn patch [(a (array/T funcref)) (to i32/T) (from i32/T) (n i32/T)] unit/T
  (array/init-elements h/entries a to from n))
(fn drop [] unit/T (elements/drop h/entries))
(export "first" h/first)
(export "second" h/second)`, new Map([['app/hooks', `
(fn first [] i32/T 42)
(fn second [] i32/T 7)
(passive-elements entries [first (ref/null-func) second])`]])))).exports
const hooks = callbacks.make(0, 3)
const otherHooks = callbacks.make(0, 3)
assert.equal(callbacks.read(hooks, 0), callbacks.first)
assert.equal(callbacks.read(hooks, 1), null)
assert.equal(callbacks.read(hooks, 2)(), 7)
callbacks.patch(hooks, 0, 1, 2)
assert.equal(callbacks.read(hooks, 0), null)
assert.equal(callbacks.read(hooks, 1), callbacks.second)
assert.equal(callbacks.read(otherHooks, 0), callbacks.first)
for (const [start, n] of [[3, 1], [-1, 1], [0, -1]]) {
  assert.throws(() => callbacks.make(start, n), WebAssembly.RuntimeError)
}
assert.throws(() => callbacks.patch(hooks, 2, 0, 2), WebAssembly.RuntimeError)
assert.throws(() => callbacks.patch(hooks, 0, 2, 2), WebAssembly.RuntimeError)
assert.equal(callbacks.read(hooks, 0), null)
callbacks.make(3, 0)
callbacks.drop()
assert.equal(callbacks.read(otherHooks, 0)(), 42)
assert.throws(() => callbacks.make(0, 1), WebAssembly.RuntimeError)
assert.throws(() => callbacks.patch(hooks, 0, 0, 1), WebAssembly.RuntimeError)
callbacks.patch(hooks, 3, 0, 0)

{
  const library = `
(type/alias F (FnRef i32/T i32/T))
(type/alias Slot (Nullable F))
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(fn/private twice [(x i32/T)] i32/T (* x 2))
(passive-elements steps F [inc twice])
(passive-elements choices Slot [(ref/null F) twice])`
  const source = `
(import pkg/callbacks :as cb)
(fn build [] (array/T cb/F) (array/from-elements cb/steps 0 2))
(fn choices [] (array/T cb/Slot) (array/from-elements cb/choices 0 2))
(fn (call-at A) [(ignored A) (at i32/T)] i32/T
  (apply (array/get (array/from-elements cb/steps at 1) 0) 20))
(fn invoke [(at i32/T)] i32/T (call-at true at))
(fn read [(slots (array/T cb/Slot)) (at i32/T)] i32/T
  (match (array/get slots at) (null -1) ((non-null f) (f 20))))
(fn patch [(slots (array/T cb/Slot)) (dst i32/T) (src i32/T) (n i32/T)] unit/T
  (array/init-elements cb/steps slots dst src n))
(fn erased [] funcref
  (let slots (array/new-default funcref 1)
    (do (array/init-elements cb/choices slots 0 1 1) (array/get slots 0))))
(fn early [] i32/T (do (array/init-elements cb/steps (return 17) (trap) 0 1) 0))
(fn discard [] unit/T (elements/drop cb/steps))`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['pkg/callbacks', library]])))).exports
  const slots = api.choices()
  const contents = () => [0, 1].map(i => api.read(slots, i))
  assert.deepEqual(contents(), [-1, 40])
  assert.deepEqual([0, 1].map(api.invoke), [21, 40])
  assert.equal(api.erased()(20), 40)
  assert.equal(api.early(), 17)
  for (const [dst, src] of [[1, 0], [0, 1]]) {
    assert.throws(() => api.patch(slots, dst, src, 2), WebAssembly.RuntimeError)
    assert.deepEqual(contents(), [-1, 40])
  }
  api.patch(slots, 0, 0, 2)
  assert.deepEqual(contents(), [21, 40])
  api.discard()
  assert.deepEqual(contents(), [21, 40])
  assert.throws(() => api.build(), WebAssembly.RuntimeError)
  api.patch(slots, 2, 0, 0)
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias F (FnRef i32/T i32/T))
(type/alias Slot (Nullable F))
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn twice [(n i32/T)] i32/T (* n 2))
(fn make [] (array/T Slot) (array/new-default Slot 4))
(fn read [(xs (array/T Slot)) (i i32/T)] i32/T
  (match (array/get xs i) (null -1) ((non-null f) (f 20))))
(fn set-first [(xs (array/T Slot))] unit/T (array/set xs 0 (ref/func inc)))
(fn fill [(xs (array/T Slot)) (at i32/T) (n i32/T)] unit/T
  (array/fill xs at (ref/func twice) n))
(fn copy [(xs (array/T Slot)) (at i32/T) (from i32/T) (n i32/T)] unit/T
  (array/copy xs at (array/literal F (ref/func inc) (ref/func twice)) from n))
(fn shift [(xs (array/T Slot)) (to i32/T) (from i32/T) (n i32/T)] unit/T
  (array/copy xs to xs from n))
(fn erase [(xs (array/T Slot)) (at i32/T)] funcref
  (let dst (array/new-default funcref 1)
    (do (array/copy dst 0 xs at 1) (array/get dst 0))))
(global (mut visits) i32/T 0)
(fn mark [(xs (array/T Slot))] (array/T Slot)
  (do (global/set visits (+ 1 (global/get visits))) xs))
(fn early [(xs (array/T Slot))] i32/T
  (do (array/copy (mark xs) 0 (return (global/get visits)) (trap) 1) 0))
(fn early-fill [(xs (array/T Slot))] i32/T
  (do (array/fill (mark xs) 0 (return (global/get visits)) (trap)) 0))`))).exports
  const xs = api.make()
  const contents = () => [0, 1, 2, 3].map(i => api.read(xs, i))
  api['set-first'](xs)
  api.fill(xs, 1, 2)
  assert.deepEqual(contents(), [21, 40, 40, -1])
  assert.equal(api.erase(xs, 0), api.inc)
  assert.equal(api.erase(xs, 3), null)
  api.copy(xs, 2, 0, 2)
  api.shift(xs, 1, 0, 3)
  assert.deepEqual(contents(), [21, 21, 40, 21])
  api.shift(xs, 0, 1, 3)
  assert.deepEqual(contents(), [21, 40, 21, 21])
  for (const run of [() => api.copy(xs, 3, 0, 2), () => api.copy(xs, 0, 1, 2), () => api.fill(xs, -1, 1)]) {
    assert.throws(run, WebAssembly.RuntimeError)
    assert.deepEqual(contents(), [21, 40, 21, 21])
  }
  api.copy(xs, 4, 2, 0)
  assert.equal(api.early(xs), 1)
  assert.equal(api['early-fill'](xs), 2)
  assert.deepEqual(contents(), [21, 40, 21, 21])
}

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/iter)
(import std/array)
(import std/vector :as v)
(import std/option :as o)
(struct Item [(n i32/T)])
(fn create [] (v/T i32/T) (v/create))
(fn push [(xs (v/T i32/T)) (n i32/T)] unit/T (v/push xs n))
(fn size [(xs (v/T i32/T))] i32/T (v/length xs))
(fn read [(xs (v/T i32/T)) (i i32/T)] i32/T (o/value-or (v/maybe-get xs i) -1))
(fn snapshot [(xs (v/T i32/T))] (array/T i32/T) (array/of-vector xs))
(fn edit [(a (array/T i32/T)) (i i32/T) (n i32/T)] unit/T (array/set a i n))
(fn at [(a (array/T i32/T)) (i i32/T)] i32/T (array/get a i))
(fn length [(a (array/T i32/T))] i32/T (array/length a))
(fn cursor [(xs (v/T Item))] (iter/T Item) (iter/of-vector xs))
(fn pull [(xs (iter/T Item))] Item (match (iter/next xs) ((Some item) item) (_ (trap))))
(fn collect [(xs (iter/T Item))] (v/T Item) (v/of-iter xs))
(fn count-items [(xs (v/T Item))] i32/T (v/length xs))
(fn objects [] (v/T Item) (v/create))
(fn box [(n i32/T)] Item (new Item n))
(fn append [(xs (v/T Item)) (item Item)] unit/T (v/push xs item))
(fn copied [(xs (v/T Item)) (i i32/T)] Item (array/get (array/of-vector xs) i))`))).exports
  const xs = api.create()
  assert.equal(api.length(api.snapshot(xs)), 0)
  assert.equal(api.read(xs, 0), -1)
  const objects = api.objects()
  const items = []
  for (let i = 0; i < 129; i++) {
    api.push(xs, i * 3)
    items.push(api.box(i))
    api.append(objects, items[i])
  }
  assert.equal(api.size(xs), 129)
  assert.equal(api.read(xs, -1), -1)
  assert.equal(api.read(xs, 129), -1)
  const snapshot = api.snapshot(xs)
  for (let i = 0; i < items.length; i++) {
    assert.equal(api.read(xs, i), i * 3)
    assert.equal(api.at(snapshot, i), i * 3)
  }
  for (const i of [0, 64, 128]) assert.equal(api.copied(objects, i), items[i])
  const cursor = api.cursor(objects)
  assert.equal(api.pull(cursor), items[0])
  const collected = api.collect(cursor)
  assert.equal(api['count-items'](collected), 128)
  for (const i of [0, 63, 127]) assert.equal(api.copied(collected, i), items[i + 1])
  const empty = api.collect(cursor)
  assert.equal(api['count-items'](empty), 0)
  api.append(empty, items[0])
  const extra = api.box(200)
  api.append(collected, extra)
  assert.equal(api.copied(collected, 128), extra)
  assert.equal(api.copied(objects, 128), items[128])
  assert.equal(api['count-items'](objects), 129)
  api.edit(snapshot, 0, 99)
  api.push(xs, 42)
  assert.equal(api.length(snapshot), 129)
  assert.equal(api.read(xs, 0), 0)
  assert.equal(api.read(xs, 129), 42)
}

checkIterators(compile)
checkTrees(compile)
checkProcess(compile, work)
checkArgs(compile, work)
checkRandom(compile)

{
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/iter)
(import std/lookahead)
(import std/option)
(import std/pair)
(global (mut calls) i32/T 0)
(fn source [(end i32/T)] (iter/T i32/T)
  (iter/unfold 0 (lambda [i]
    (do
      (global/set calls (+ 1 (global/get calls)))
      (if (< i end) (variant option/T Some (pair/make i (+ i 1))) (variant option/T None))))))
(fn wrap [(xs (iter/T i32/T))] (lookahead/T i32/T) (lookahead/of-iter xs))
(fn peek [(c (lookahead/T i32/T))] i32/T (option/value-or (lookahead/peek c) -1))
(fn take [(c (lookahead/T i32/T))] i32/T (option/value-or (lookahead/next c) -1))
(fn pull [(xs (iter/T i32/T))] i32/T (option/value-or (iter/next xs) -1))
(global (mut checks) i32/T 0)
(fn checked-digit [(ch i32/T)] bool/T
  (do
    (global/set checks (+ 1 (global/get checks)))
    (and (<= 48 ch) (<= ch 57))))
(fn decimal [(c (lookahead/T i32/T)) (acc i32/T)] i32/T
  (match (lookahead/next-if c checked-digit)
    ((Some ch) (decimal c (+ (* acc 10) (- ch 48))))
    ((None) acc)))
(fn buffer [(length i32/T)] byte-array/T (byte-array/repeat 0 length))
(fn put [(data byte-array/T) (index i32/T) (byte i32/T)] unit/T (byte-array/set data index byte))
(fn read-bytes [(data byte-array/T)] (iter/T i32/T) (iter/of-byte-array data))
(fn expect [(c (lookahead/T i32/T)) (ch i32/T)] i32/T
  (option/value-or (lookahead/next-if c (lambda [x] (= x ch))) -1))
(fn inspect-next [(c (lookahead/T i32/T))] i32/T
  (option/value-or (lookahead/next-if c (lambda [_] (do (take c) (peek c) true))) -1))
(fn digits-prefix [(c (lookahead/T i32/T))] (iter/T i32/T)
  (lookahead/take-while c checked-digit))
(fn skip-digits [(c (lookahead/T i32/T))] unit/T (lookahead/skip-while c checked-digit))
(fn check-count [] i32/T (global/get checks))
(fn count [] i32/T (global/get calls))`))).exports
  const xs = api.source(4)
  const c = api.wrap(xs)
  assert.equal(api.count(), 0)
  assert.equal(api.take(c), 0)
  assert.equal(api.peek(c), 1)
  assert.equal(api.peek(c), 1)
  assert.equal(api.count(), 2)
  assert.equal(api.pull(xs), 2)
  assert.equal(api.take(c), 1)
  assert.equal(api.count(), 3)
  assert.equal(api.take(c), 3)
  for (const cursor of [c, api.wrap(api.source(0))]) {
    const before = api.count()
    assert.equal(api.peek(cursor), -1)
    assert.equal(api.take(cursor), -1)
    assert.equal(api.peek(cursor), -1)
    assert.equal(api.count(), before + 1)
  }
  function packed(values) {
    const data = api.buffer(values.length)
    values.forEach((value, index) => api.put(data, index, value))
    return data
  }
  const data = packed([0, 128, 255])
  const bufferCursor = api.wrap(api['read-bytes'](data))
  const independent = api['read-bytes'](data)
  assert.equal(api.peek(bufferCursor), 0)
  api.put(data, 0, 129)
  assert.equal(api.pull(independent), 129)
  assert.equal(api.take(bufferCursor), 0)
  assert.equal(api.pull(independent), 128)
  api.put(data, 1, 254)
  assert.equal(api.take(bufferCursor), 254)
  assert.equal(api.pull(independent), 255)
  assert.equal(api.take(bufferCursor), 255)
  assert.equal(api.take(bufferCursor), -1)
  const emptyBytes = api['read-bytes'](packed([]))
  assert.equal(api.pull(emptyBytes), -1)
  assert.equal(api.pull(emptyBytes), -1)
  const digits = packed([49, 50, 44, 51])
  const tokens = api.wrap(api['read-bytes'](digits))
  assert.equal(api.decimal(tokens, 0), 12)
  assert.equal(api['check-count'](), 3)
  assert.equal(api.expect(tokens, 59), -1)
  assert.equal(api.peek(tokens), 44)
  assert.equal(api.expect(tokens, 44), 44)
  assert.equal(api.decimal(tokens, 0), 3)
  assert.equal(api.decimal(tokens, 17), 17)
  assert.equal(api['check-count'](), 4)
  const shared = api.wrap(api['read-bytes'](digits))
  assert.equal(api['inspect-next'](shared), 49)
  assert.equal(api.take(shared), 50)
  const skip = api.wrap(api['read-bytes'](packed([49, 50, 44, 51])))
  const beforeSkip = api['check-count']()
  api['skip-digits'](skip)
  assert.equal(api.peek(skip), 44)
  assert.equal(api['check-count']() - beforeSkip, 3)
  api['skip-digits'](skip)
  assert.equal(api.take(skip), 44)
  api['skip-digits'](skip)
  api['skip-digits'](skip)
  assert.equal(api.peek(skip), -1)
  assert.equal(api['check-count']() - beforeSkip, 5)
  const prefixSource = api.wrap(api['read-bytes'](packed([49, 50, 44, 51])))
  const beforePrefix = api['check-count']()
  const prefix = api['digits-prefix'](prefixSource)
  assert.equal(api['check-count'](), beforePrefix)
  assert.equal(api.pull(prefix), 49)
  assert.equal(api.take(prefixSource), 50)
  assert.equal(api.pull(prefix), -1)
  assert.equal(api.take(prefixSource), 44)
  assert.equal(api.pull(prefix), -1)
  assert.equal(api['check-count']() - beforePrefix, 2)
  const last = api['digits-prefix'](prefixSource)
  assert.deepEqual([api.pull(last), api.pull(last), api.pull(last)], [51, -1, -1])
  assert.equal(api['check-count']() - beforePrefix, 3)

}

const indexedArrays = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/array :as a)
(import std/option :as o)
(fn digits [(xs (array/T i32/T))] i64/T
  (a/fold xs (i64/literal "1")
    (lambda [acc x] (i64/+ (i64/* acc (i64/literal "10")) (i64/from-i32 x)))))
(fn example [] i64/T (digits (array/literal i32/T 2 3 4)))
(fn empty-fold [] i64/T (digits (array/literal i32/T)))
(struct Box [(mut value i32/T)])
(global (mut calls) i32/T 0)
(fn build [(n i32/T)] (array/T Box)
  (do (global/set calls 0)
    (a/init n (lambda [i]
      (do (if (= i (global/get calls)) () (trap))
        (global/set calls (+ i 1))
        (new Box i))))))
(fn count [] i32/T (global/get calls))
(fn read [(xs (array/T Box)) (i i32/T)] i32/T (get (array/get xs i) value))
(fn write [(xs (array/T Box)) (i i32/T) (n i32/T)] unit/T (set (array/get xs i) value n))
(fn mapped [(xs (array/T Box))] (array/T i32/T)
  (a/map xs (lambda [box] (+ (get box value) 40))))
(fn number [(xs (array/T i32/T)) (i i32/T)] i32/T (array/get xs i))
(fn seek [(xs (array/T Box)) (target i32/T)] i32/T
  (do (global/set calls 0)
    (match (a/find xs (lambda [box]
      (do (global/set calls (+ (global/get calls) 1)) (= (get box value) target))))
      ((Some box) (get box value))
      ((None) -1))))
(fn snapshot [] i32/T
  (let xs (array/literal i32/T 41)
    (o/value-or (a/find xs (lambda [x] (do (array/set xs 0 99) true))) 0)))
(fn empty-map [] i32/T
  (array/length ((a/map i32/T i32/T) (array/literal i32/T) (lambda [x] (trap)))))`))).exports
indexedArrays.build(0)
assert.equal(indexedArrays.count(), 0)
assert.throws(() => indexedArrays.build(-1), WebAssembly.RuntimeError)
assert.equal(indexedArrays.count(), 0)
const boxes = indexedArrays.build(50000)
assert.equal(indexedArrays.count(), 50000)
assert.equal(indexedArrays.read(boxes, 49999), 49999)
indexedArrays.write(boxes, 0, 7)
assert.equal(indexedArrays.read(boxes, 1), 1)
const mappedBoxes = indexedArrays.mapped(boxes)
assert.equal(indexedArrays.number(mappedBoxes, 0), 47)
assert.equal(indexedArrays.number(mappedBoxes, 2), 42)
assert.equal(indexedArrays['empty-map'](), 0)
assert.equal(indexedArrays.example(), 1234n)
assert.equal(indexedArrays['empty-fold'](), 1n)
assert.equal(indexedArrays.seek(boxes, 2), 2)
assert.equal(indexedArrays.count(), 3)
assert.equal(indexedArrays.seek(boxes, -1), -1)
assert.equal(indexedArrays.count(), 50000)
assert.equal(indexedArrays.seek(indexedArrays.build(0), 0), -1)
assert.equal(indexedArrays.count(), 0)
assert.equal(indexedArrays.snapshot(), 41)

const loops = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(global (mut visits) i32/T 0)
(global (mut guards) i32/T 0)
(fn condition [] bool/T (do (global/set guards (+ (global/get guards) 1)) true))
(fn run [] i32/T
  (do (while :outer (condition)
    (do (while :inner true
      (do (global/set visits (+ (global/get visits) 1))
        (if (> (global/get visits) 4) (trap) ())
        (if (< (global/get visits) 3) (continue :outer) (break :outer))))
      (trap)))
    (+ (* 10 (global/get guards)) (global/get visits))))
(fn shadow [] i32/T
  (do (global/set visits 0)
    (while :target true
      (do (while :target true (break :target))
        (global/set visits 42)
        (while :inner (do (break :target) true) (trap))))
    (global/get visits)))`))).exports
assert.equal(loops.run(), 33)
assert.equal(loops.shadow(), 42)

const guarded = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option :as opt)
(enum Envelope (Item (opt/T i32/T)) (Empty))
(fn filter-positive [(present bool/T) (n i32/T)] i32/T
  (let (v (opt/T i32/T)) (if present (variant opt/T Some n) (variant opt/T None))
    (opt/value-or (opt/filter v (lambda [x] (do (mark 5) (> x 0)))) 0)))
(global (mut trace) i32/T 0)
(fn mark [(digit i32/T)] unit/T
  (global/set trace (+ (* (global/get trace) 10) digit)))
(fn build [(n i32/T)] Envelope
  (do
    (mark 1)
    (if (= n 0) (variant Envelope Empty)
      (variant Envelope Item (if (= n 1) (variant opt/T None) (variant opt/T Some n))))))
(fn trace-value [] i32/T (global/get trace))
(fn choose [(n i32/T)] i32/T
  (do
    (global/set trace 0)
    (match (build n)
      ((Item (Some x)) :when
        (do (mark 2) (opt/value-or (variant (opt/T bool/T) Some (> x 10)) false))
        (+ x 100))
      (_ :when (do (mark 3) (= n 0)) 0)
      ((Item (Some x)) :when (do (mark 4) (< x 0)) (return x))
      ((Item (Some x)) (+ x 10))
      ((Item (None)) 1)
      ((Empty) 2))))
(fn guard-exit [(v (opt/T i32/T))] i32/T
  (match v
    ((Some n) :when (return n) 0)
    (_ 7)))
(fn exiting [] i32/T (guard-exit (variant opt/T Some 42)))`))).exports
for (const [n, value, trace] of [[12, 112, 12], [0, 0, 13], [1, 1, 13], [-2, -2, 1234], [2, 12, 1234]]) {
  assert.equal(guarded.choose(n), value)
  assert.equal(guarded['trace-value'](), trace)
}
assert.equal(guarded.exiting(), 42)
assert.equal(guarded['filter-positive'](0, 3), 0)
assert.equal(guarded['trace-value'](), 1234)
assert.equal(guarded['filter-positive'](1, 3), 3)
assert.equal(guarded['filter-positive'](1, -3), 0)
assert.equal(guarded['trace-value'](), 123455)

const initializedTables = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import lib/callbacks :as cb)
(import lib/fns :as f)
(table remote funcref 2 :init (ref/func f/answer))
(export "remote" (table remote))
(export "slots" (table cb/slots))
(fn invoke [(slot i32/T)] i32/T (table/call cb/slots slot [] i32/T))
(fn host-default [] i32/T (table/call remote 1 [] i32/T))`, new Map([
  ['lib/fns', '(import/fn answer "host" "answer" [] i32/T)'],
  ['lib/callbacks', `
(table slots funcref 4 5 :init (ref/func default))
(elements slots 1 [replacement (ref/null-func)])
(fn/private default [] i32/T 42)
(fn/private replacement [] i32/T 7)`],
]))), {host: {answer: () => 99}}).exports
assert.deepEqual([0, 1, 3].map(i => initializedTables.invoke(i)), [42, 7, 42])
assert.equal(initializedTables.slots.get(2), null)
assert.equal(initializedTables['host-default'](), 99)
assert.equal(initializedTables.remote.get(0)(), 99)
assert.equal(initializedTables.slots.grow(1), 4)
assert.equal(initializedTables.slots.get(4), null)

const tableGlobalClient = new WebAssembly.Module(compile(`
(import config/handlers :as cfg)
(import app/routing :as r)
(table direct funcref 2 :init (global/get cfg/seed))
(export "direct" (table direct))
(export "routes" (table r/routes))
(fn invoke [(slot i32/T)] i32/T (table/call r/routes slot [] i32/T))`, new Map([
  ['config/handlers', '(import/global seed "host" "default" funcref)'],
  ['app/routing', `
(table routes funcref 3 3 :init (global/get local-default))
(import/global local-default "host" "default" funcref)
(elements routes 1 [override])
(fn/private override [] i32/T 7)`],
])))
for (const seed of [null, initializedTables.slots.get(0)]) {
  const imported = new WebAssembly.Global({value: 'anyfunc', mutable: false}, seed)
  const api = new WebAssembly.Instance(tableGlobalClient, {host: {default: imported}}).exports
  for (const entry of [api.direct.get(0), api.direct.get(1), api.routes.get(0), api.routes.get(2)]) {
    assert.equal(entry, seed)
  }
  assert.equal(api.invoke(1), 7)
  if (seed === null) assert.throws(() => api.invoke(0), WebAssembly.RuntimeError)
  else assert.equal(api.invoke(0), 42)
}

const literalBytes = [0, 1, 2, 3, 127, 128, 254, 255, 16, 32, 48, 64, 170, 187, 204, 221]
const vectorGlobals = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(global seed v128/T (v128/literal [${literalBytes.join(' ')}]))
(global (mut current) v128/T (global/get seed))
(export "seed" (global seed))
(export "current" (global current))
(fn last-word [] i32/T (i32x4/extract-lane (global/get current) 3))`))).exports
const literalClient = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import/global seed "provider" "seed" v128/T)
(import/global (mut current) "provider" "current" v128/T)
(global snapshot v128/T (global/get seed))
(memory page 1)
(export "bytes" (memory page))
(fn write [] unit/T (memory/store-v128 page 3 (global/get snapshot)))
(fn replace [] unit/T (global/set current (v128/literal [0 0 0 0 0 0 0 0 0 0 0 0 4 3 2 1])))`)),
  {provider: vectorGlobals}).exports
literalClient.write()
const stored = new Uint8Array(literalClient.bytes.buffer, 2, 18)
assert.deepEqual([...stored], [0, ...literalBytes, 0])
assert.equal(vectorGlobals['last-word'](), new DataView(stored.buffer).getInt32(15, true))
literalClient.replace()
assert.equal(vectorGlobals['last-word'](), 0x01020304)

const vectorProvider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair)
(fn double [(x v128/T)] v128/T (i32x4/+ x x))
(fn split [(x v128/T)] (pair/T v128/T i32/T) (pair/make (double x) (i32x4/extract-lane x 2)))
(export/values "parts" split)`))).exports
const vectorClient = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair)
(import/fn twice "provider" "double" [v128/T] v128/T)
(import/values parts "provider" "parts" [v128/T] (pair/T v128/T i32/T))
(table functions funcref 2 :init (ref/func twice))
(elements functions 1 [parts])
(fn vector [(n i32/T)] v128/T (i32x4/replace-lane (i32x4/splat n) 2 7))
(fn via-table [(n i32/T)] v128/T (table/call functions 0 [v128/T] v128/T (vector n)))
(fn lane [(n i32/T)] i32/T (i32x4/extract-lane (via-table n) 0))
(fn score [(r (pair/T v128/T i32/T))] i32/T (+ (i32x4/extract-lane (get r first) 0) (get r second)))
(fn direct [(n i32/T)] i32/T (score (parts (vector n))))
(fn indirect [(n i32/T)] i32/T
  (score (table/call-values functions 1 [v128/T] (pair/T v128/T i32/T) (vector n))))
(fn wrong-slot [] i32/T (i32x4/extract-lane (table/call functions 1 [v128/T] v128/T (vector 0)) 0))`)),
  {provider: vectorProvider}).exports
assert.equal(vectorClient.lane(21), 42)
assert.equal(vectorClient.direct(4), 15)
assert.equal(vectorClient.indirect(-4), -1)
assert.throws(() => vectorClient['wrong-slot'](), WebAssembly.RuntimeError)

const nullablePayloads = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(struct Box [(value i32/T)])
(enum Pair (Fields (Nullable Box) (Nullable Box)))
(fn choose [(v (option/T Pair))] i32/T
  (match v
    ((Some (Fields null null)) 0)
    ((Some (Fields null (non-null right))) (get right value))
    ((Some (Fields (non-null left) null)) (get left value))
    ((Some (Fields (non-null left) (non-null right)))
      :when (< (get left value) (get right value))
      (- (get right value) (get left value)))
    ((Some (Fields (non-null left) (non-null right))) (+ (get left value) (get right value)))
    ((None) -1)))
(fn box [(n i32/T)] (Nullable Box)
  (if (= n 0) (ref/null Box) (ref/nullable (new Box n))))
(fn run [(present bool/T) (x i32/T) (y i32/T)] i32/T
  (choose
    (if present (variant option/T Some (variant Pair Fields (box x) (box y))) (variant option/T None))))`))).exports
for (const [x, y, expected] of [[0, 0, 0], [0, 7, 7], [3, 0, 3], [3, 7, 4], [7, 3, 10]]) {
  assert.equal(nullablePayloads.run(1, x, y), expected)
  assert.equal(nullablePayloads.run(0, x, y), -1)
}

const textPayloads = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(enum Request (Command text/T (option/T text/T)))
(fn classify [(r Request) (allow bool/T)] i32/T
  (match r
    ((Command "run" (Some "😀")) :when allow 1)
    ((Command "run" (Some "😀")) 2)
    ((Command _ (Some "")) 3)
    ((Command "run" (Some s)) (text/code-unit-length s))
    ((Command "" (Some _)) 5)
    ((Command _ (Some "😀")) 6)
    ((Command _ (Some _)) 7)
    ((Command _ (None)) 8)))
(fn run [(name i32/T) (arg i32/T) (allow bool/T)] i32/T
  (let/*
    [
      (cmd (match name (0 (text/slice "#run" 1 4)) (1 "") (_ "runs")))
      ((data (option/T text/T))
        (if (< arg 0) (variant option/T None)
          (variant option/T Some
            (match arg (0 (text/slice "_😀" 1 3)) (1 "") (_ "😀x")))))
    ]
    (classify (variant Request Command cmd data) allow)))`))).exports
for (const [name, results] of [
  [0, [8, 2, 3, 3]], [1, [8, 5, 3, 5]], [2, [8, 6, 3, 7]],
]) {
  for (const [index, expected] of results.entries()) {
    assert.equal(textPayloads.run(name, index - 1, 0), expected)
    assert.equal(textPayloads.run(name, index - 1, 1), name === 0 && index === 1 ? 1 : expected)
  }
}

const integerPayloads = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(enum Point (At i32/T (option/T i64/T)))
(fn classify [(p Point) (enabled bool/T)] i32/T
  (match p
    ((At -2147483648 (Some (i64/literal "-9223372036854775808"))) 1)
    ((At 2147483647 (Some (i64/literal "9223372036854775807"))) 2)
    ((At 0 (Some (i64/literal "9007199254740993"))) :when enabled 3)
    ((At -0 (Some (i64/literal "+09007199254740993"))) 4)
    ((At _ (Some (i64/literal "9007199254740992"))) 5)
    ((At 0 (Some _)) 6)
    ((At n (Some _)) n)
    ((At _ (None)) 8)))
(fn run [(x i32/T) (y i64/T) (present bool/T) (enabled bool/T)] i32/T
  (classify (variant Point At x (if present (variant option/T Some y) (variant option/T None))) enabled))`))).exports
for (const x of [-2147483648, 0, 7, 2147483647]) {
  for (const y of [-(1n << 63n), 9007199254740992n, 9007199254740993n, (1n << 63n) - 1n]) {
    for (const enabled of [0, 1]) {
      let expected = x
      if (x === -2147483648 && y === -(1n << 63n)) expected = 1
      else if (x === 2147483647 && y === (1n << 63n) - 1n) expected = 2
      else if (x === 0 && y === 9007199254740993n) expected = enabled ? 3 : 4
      else if (y === 9007199254740992n) expected = 5
      else if (x === 0) expected = 6
      assert.equal(integerPayloads.run(x, y, 1, enabled), expected)
      assert.equal(integerPayloads.run(x, y, 0, enabled), 8)
    }
  }
}

const boolPayloads = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(enum Flags (Pair bool/T (option/T bool/T)) (Empty))
(fn classify [(v Flags) (ready bool/T)] i32/T
  (match v
    ((Pair true (Some false)) :when ready 1)
    ((Pair true (Some false)) 2)
    ((Pair false (Some false)) 3)
    ((Pair _ (Some true)) 4)
    ((Pair _ (None)) 5)
    ((Empty) 6)))
(fn run [(a bool/T) (tag i32/T) (b bool/T) (ready bool/T)] i32/T
  (classify
    (if (= tag 0) (variant Flags Empty)
      (variant Flags Pair a (if (= tag 1) (variant option/T None) (variant option/T Some b))))
    ready))`))).exports
for (const [a, tag, b, ready, expected] of [
  [1, 2, 0, 1, 1], [1, 2, 0, 0, 2], [0, 2, 0, 1, 3],
  [1, 2, 1, 1, 4], [0, 2, 1, 0, 4], [0, 1, 0, 0, 5], [0, 0, 0, 0, 6],
]) assert.equal(boolPayloads.run(a, tag, b, ready), expected)

const textPatterns = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/equal)
(global (mut trace) i32/T 0)
(fn mark [(digit i32/T)] unit/T
  (global/set trace (+ (* (global/get trace) 10) digit)))
(fn trace-value [] i32/T (global/get trace))
(fn select-text [(choice i32/T) (enabled bool/T)] i32/T
  (do
    (global/set trace 0)
    (match
      (do (mark 1)
        (match choice
          (0 (text/slice "x" 0 0))
          (1 (text/from-code-units (array/literal i32/T 97 55357 56832) 0 3))
          (2 (text/slice "xa😁" 1 4))
          (3 (text/slice "xa" 1 2))
          (4 (text/slice "xé" 1 3))
          (_ "é")))
      ("" 10)
      ((:or "a😀" "a😁") :when (do (mark 2) enabled) 20)
      ("a😀" 21)
      ("a" 30)
      ("é" 40)
      (_ 50))))
(fn compare-dynamic [] bool/T
  (let a (text/slice "xa😀" 1 4)
    (and (text/= a "a😀") (equal/same a "a😀"))))
(fn early [] i32/T
  (do (text/= (return 42) (trap)) 0))`))).exports
for (const [choice, enabled, expected, trace] of [
  [0, 0, 10, 1], [1, 1, 20, 12], [1, 0, 21, 12], [2, 1, 20, 12], [2, 0, 50, 12],
  [3, 1, 30, 1], [4, 1, 50, 1], [5, 1, 40, 1],
]) {
  assert.equal(textPatterns['select-text'](choice, enabled), expected)
  assert.equal(textPatterns['trace-value'](), trace)
}
assert.equal(textPatterns['compare-dynamic'](), 1)
assert.equal(textPatterns.early(), 42)

const scalarGuards = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(global (mut trace) i32/T 0)
(fn mark [(n i32/T)] unit/T
  (global/set trace (+ (* (global/get trace) 10) n)))
(fn trace-value [] i32/T (global/get trace))
(fn select-int [(x i32/T) (enabled bool/T)] i32/T
  (do
    (global/set trace 0)
    (match (do (mark 1) x)
      (-2147483648 :when (do (mark 2) enabled) -1)
      (_ :when (do (mark 3) false) (trap))
      (-2147483648 1)
      (0 :when (do (mark 4) false) 2)
      (-0 :when (return 3) 4)
      (2147483647 5)
      (_ 6))))
(fn select-wide [(x i64/T) (allow bool/T)] i32/T
  (do
    (global/set trace 0)
    (match (do (mark 1) x)
      ((i64/literal "-9223372036854775808") -1)
      ((i64/literal "9007199254740992") 2)
      ((:or (i64/literal "9007199254740993") (i64/literal "9223372036854775807"))
        :when (do (mark 2) allow) 3)
      ((i64/literal "+09007199254740993") 4)
      ((i64/literal "9223372036854775807") 5)
      (_ 6))))
(fn select-bool [(value bool/T) (enabled bool/T)] i32/T
  (do
    (global/set trace 0)
    (match (do (mark 1) value)
      (false :when (do (mark 2) enabled) 10)
      (false 20)
      (_ :when (do (mark 3) enabled) 30)
      (true 40))))`))).exports
for (const [n, enabled, expected, trace] of [
  [-2147483648, 1, -1, 12], [-2147483648, 0, 1, 123], [0, 0, 3, 134],
  [2147483647, 1, 5, 13], [-1, 0, 6, 13],
]) {
  assert.equal(scalarGuards['select-int'](n, enabled), expected)
  assert.equal(scalarGuards['trace-value'](), trace)
}
for (const [value, enabled, expected, trace] of [
  [0, 1, 10, 12], [0, 0, 20, 12], [1, 1, 30, 13], [1, 0, 40, 13],
]) {
  assert.equal(scalarGuards['select-bool'](value, enabled), expected)
  assert.equal(scalarGuards['trace-value'](), trace)
}

for (const [n, allow, expected, trace] of [
  [-(1n << 63n), 0, -1, 1], [9007199254740992n, 0, 2, 1],
  [9007199254740993n, 1, 3, 12], [9007199254740993n, 0, 4, 12],
  [(1n << 63n) - 1n, 0, 5, 12], [(1n << 63n) - 1n, 1, 3, 12], [0n, 1, 6, 1],
]) {
  assert.equal(scalarGuards['select-wide'](n, allow), expected)
  assert.equal(scalarGuards['trace-value'](), trace)
}

const nullableGuards = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(struct Box [(n i32/T)])
(global (mut trace) i32/T 0)
(fn mark [(digit i32/T)] unit/T
  (global/set trace (+ (* (global/get trace) 10) digit)))
(fn observe [(n i32/T)] (Nullable Box)
  (do (mark 1)
    (if (= n 0) (ref/null Box) (ref/nullable (new Box n)))))
(enum Wrapped (Empty) (Item Box))
(fn enum-guard [(n i32/T)] i32/T
  (match (variant Wrapped Item (new Box n))
    ((Item box) :when (> (get box n) 0) (get box n))
    (_ -1)))
(fn trace-value [] i32/T (global/get trace))
(fn choose [(n i32/T) (skip bool/T)] i32/T
  (do
    (global/set trace 0)
    (match (observe n)
      (_ :when (do (mark 2) skip) 99)
      ((non-null box) :when (do (mark 3) (> (get box n) 10)) (get box n))
      (null :when (do (mark 4) false) (trap))
      (null 0)
      ((non-null box) :when (do (mark 5) (< (get box n) 0)) (return (get box n)))
      ((non-null box) (+ 10 (get box n))))))
(fn exit-from-guard [(n i32/T)] i32/T
  (match (observe n)
    ((non-null box) :when (return (get box n)) 0)
    (_ 42)))`))).exports
for (const [n, skip, expected, trace] of [
  [0, 0, 0, 124], [12, 0, 12, 123], [-1, 0, -1, 1235], [2, 0, 12, 1235],
  [0, 1, 99, 12], [2, 1, 99, 12],
]) {
  assert.equal(nullableGuards.choose(n, skip), expected)
  assert.equal(nullableGuards['trace-value'](), trace)
}
assert.equal(nullableGuards['enum-guard'](7), 7)
assert.equal(nullableGuards['enum-guard'](0), -1)
assert.equal(nullableGuards['exit-from-guard'](7), 7)
assert.equal(nullableGuards['exit-from-guard'](0), 42)

{
  const visited = []
  const {run} = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/array)
(import std/result)
(struct Box [(value i32/T)])
(import/fn visit "test" "visit" [i32/T] unit/T)
(fn run [(length i32/T) (stop i32/T)] i32/T
  (let/* [(items (array/init length (lambda [i] (+ i 1))))
    (problem (new Box stop))
    (mapped (array/try-map items
      (lambda [(n i32/T)] (result/T Box Box)
        (do (visit n)
          (if (= n stop) (variant result/T Err problem)
            (variant result/T Ok (new Box n)))))))]
    (match mapped
      ((Err e) (if (ref/same e problem) (- 0 (get e value)) (trap)))
      ((Ok values) (array/fold values 0 (lambda [total box] (+ (* total 10) (get box value))))))))`)),
    {test: {visit: n => visited.push(n)}}).exports
  for (const [length, stop, value, calls] of [
    [0, 1, 0, []], [4, 0, 1234, [1, 2, 3, 4]], [4, 1, -1, [1]],
    [4, 2, -2, [1, 2]], [4, 4, -4, [1, 2, 3, 4]],
  ]) {
    assert.equal(run(length, stop), value)
    assert.deepEqual(visited.splice(0), calls)
  }
  assert.equal(run(100_000, 100_000), -100_000)
  assert.equal(visited.length, 100_000)
}

const mappedResult = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/result)
(struct Problem [(code i32/T)])
(global (mut calls) i32/T 0)
(fn calls-made [] i32/T (global/get calls))
(fn run [(ok bool/T) (n i32/T)] i32/T
  (let/*
    [
      (problem (new Problem n))
      ((value (result/T i32/T Problem))
        (if ok (variant result/T Ok n) (variant result/T Err problem)))
      (mapped
        (result/map value
          (lambda [item]
            (do (global/set calls (+ 1 (global/get calls))) (> item 0)))))
    ]
    (match mapped
      ((Ok positive) (if positive 1 0))
      ((Err err) (if (ref/same err problem) (get err code) (trap))))))`))).exports
assert.equal(mappedResult.run(0, 42), 42)
assert.equal(mappedResult['calls-made'](), 0)
assert.equal(mappedResult.run(1, 42), 1)
assert.equal(mappedResult.run(1, -1), 0)
assert.equal(mappedResult['calls-made'](), 2)

const optional = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(global (mut calls) i32/T 0)
(fn calls-made [] i32/T (global/get calls))
(fn run [(present bool/T) (positive bool/T)] i32/T
  (let/*
    [(start (if present (variant (option/T bool/T) Some positive) (variant (option/T bool/T) None)))
      (number (option/map start
        (lambda [(flag bool/T)] i32/T
          (do (global/set calls (+ 1 (global/get calls))) (if flag 21 -1)))))]
    (option/value-or
      (option/and-then number
        (lambda [(n i32/T)] (option/T i32/T)
          (do (global/set calls (+ 1 (global/get calls)))
            (if (< n 0) (variant option/T None) (variant option/T Some (* n 2))))))
      7)))`))).exports
assert.equal(optional.run(0, 1), 7)
assert.equal(optional['calls-made'](), 0)
assert.equal(optional.run(1, 1), 42)
assert.equal(optional['calls-made'](), 2)
assert.equal(optional.run(1, 0), 7)
assert.equal(optional['calls-made'](), 4)

const blocks = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/option)
(fn inferred [(mode i32/T)] i32/T
  (let choice
    (block :outer
      (match mode
        (0 (leave :outer (variant option/T Some 42)))
        (1 (block :inner (leave :outer (variant option/T None))))
        (_ (variant option/T Some 7))))
    (option/value-or choice -1)))
(global (mut calls) i32/T 0)
(fn value [] i64/T (do (global/set calls (+ 1 (global/get calls))) (i64/literal "9007199254740993")))
(fn run [(exit bool/T)] i64/T
  (block :done i64/T
    (do (while :done exit
      (block :inner unit/T (leave :done (value))))
      (i64/literal "-1"))))
(fn count [] i32/T (global/get calls))
(fn shadow [] i32/T
  (block :done i32/T
    (+ 2 (block :done i32/T (do (leave :done 40) (trap))))))
(fn nested [] i32/T
  (block :outer i32/T
    (block :inner i64/T (leave :inner (leave :outer 42)))))
(fn returned [] i32/T (block :b bool/T (return 42)))`))).exports
assert.equal(blocks.inferred(0), 42)
assert.equal(blocks.inferred(1), -1)
assert.equal(blocks.inferred(2), 7)
assert.equal(blocks.run(0), -1n)
assert.equal(blocks.count(), 0)
assert.equal(blocks.run(1), 9007199254740993n)
assert.equal(blocks.count(), 1)
assert.equal(blocks.shadow(), 42)
assert.equal(blocks.nested(), 42)
assert.equal(blocks.returned(), 42)

const select = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(struct Box [(n i32/T)])
(global (mut visits) i32/T 0)
(fn mark [(n i32/T)] i32/T (do (global/set visits (+ (* 10 (global/get visits)) n)) n))
(fn trace [] i32/T (global/get visits))
(fn eager [(flag bool/T)] i32/T
  (do (global/set visits 0) (select (mark 1) (mark 2) (do (mark 3) flag))))
(fn stop-first [] i64/T
  (select (return (i64/literal "42")) (trap) (trap)))
(fn stop-second [] i64/T
  (do (global/set visits 0) (select (mark 1) (return (i64/literal "42")) (trap))))
(fn stop-condition [] i64/T
  (do (global/set visits 0) (select (mark 1) (mark 2) (return (i64/literal "42")))))
(fn ref-result [(flag bool/T)] i32/T (get (select (new Box 5) (new Box 6) flag) n))
(fn ref-func [(flag bool/T)] funcref (select (ref/func trace) (ref/null-func) flag))`))).exports
for (const flag of [0, 1]) {
  assert.equal(select.eager(flag), flag ? 1 : 2)
  assert.equal(select.trace(), 123)
  assert.equal(select['ref-result'](flag), flag ? 5 : 6)
  assert.equal(select['ref-func'](flag), flag ? select.trace : null)
}
assert.equal(select['stop-first'](), 42n)
assert.equal(select['stop-second'](), 42n)
assert.equal(select.trace(), 1)
assert.equal(select['stop-condition'](), 42n)
assert.equal(select.trace(), 12)

const identity = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/equal)
(import/fn echo "host" "echo" [eq/T] eq/T)
(global (mut last) (Nullable eq/T) (ref/null eq/T))
(struct Box [(n i32/T)])
(enum Event (Value i32/T))
(global (mut visits) i32/T 0)
(fn box [] Box (new Box 42))
(fn event [] Event (variant Event Value 42))
(fn items [] (array/T bool/T) (array/literal bool/T true))
(fn buffer [] byte-array/T (byte-array/repeat 42 2))
(fn string [] text/T (text/from-code-units (array/literal i32/T 65) 0 1))
(fn closure [(n i32/T)] (-> i32/T) (lambda [] n))
(fn boxes [(a Box) (b Box)] bool/T (ref/same a b))
(fn events [(a Event) (b Event)] bool/T (ref/same a b))
(fn arrays [(a (array/T bool/T)) (b (array/T bool/T))] bool/T (ref/same a b))
(fn buffers [(a byte-array/T) (b byte-array/T)] bool/T (ref/same a b))
(fn strings [(a text/T) (b text/T)] bool/T (ref/same a b))
(fn closures [(a (-> i32/T)) (b (-> i32/T))] bool/T (ref/same a b))
(fn test-array [(v (Nullable eq/T))] bool/T (ref/test arrayref v))
(fn test-maybe-array [(v (Nullable eq/T))] bool/T (ref/test (Nullable arrayref) v))
(fn cast-array [(v (Nullable eq/T))] (Nullable arrayref) (ref/cast (Nullable arrayref) v))
(fn cast-number [(v (Nullable eq/T))] i32/T (i32/from-i31 (ref/cast i31/T v)))
(fn erase-box [(a Box)] eq/T (eq/of-ref a))
(fn erase-maybe [(a (Nullable Box))] (Nullable eq/T) (eq/of-ref a))
(fn same [(a eq/T) (b eq/T)] bool/T (ref/same a b))
(fn i31-value [(n i32/T)] eq/T (eq/of-ref (i31/from-i32 n)))
(fn note [(digit i32/T)] unit/T
  (global/set visits (+ (* (global/get visits) 10) digit)))
(fn classify [(input (Nullable eq/T))] i32/T
  (do (global/set visits 0)
    (match (do (note 1) input)
      ((i31 n) :when (do (note 2) (< (i32/from-i31 n) 0))
        (do (note 3) (i32/from-i31 n)))
      (null (do (note 4) 0))
      ((i31 n) (do (note 5) (i32/from-i31-unsigned n)))
      ((non-null _) (do (note 6) -1)))))
(enum Entry (Fields (Nullable eq/T) eq/T) (Empty))
(fn nested [(a (Nullable eq/T)) (b eq/T)] i32/T
  (match (variant Entry Fields a b)
    ((:or (Fields (i31 n) _) (Fields _ (i31 n))) :when (< (i32/from-i31 n) 0)
      (i32/from-i31 n))
    ((Fields null (i31 n)) (i32/from-i31 n))
    ((Fields null _) 1)
    ((Fields (i31 _) (i31 _)) 2)
    ((Fields (i31 _) _) 3)
    ((Fields (non-null _) (i31 _)) 4)
    ((Fields (non-null _) _) 5)
    ((Empty) 6)))
(global (mut saved-struct) (Nullable structref) (ref/null structref))
(fn saved-struct-value [] (Nullable structref) (global/get saved-struct))
(fn kind [(v (Nullable eq/T)) (save bool/T)] i32/T
  (match v
    ((struct s) :when save (do (global/set saved-struct (ref/nullable s)) 3))
    ((array _) 2)
    ((i31 _) 1)
    ((struct _) 4)
    (null 0)))
(fn nested-kind [(v (Nullable eq/T))] i32/T
  (match (variant Entry Fields v (eq/of-ref (i31/from-i32 0)))
    ((Fields (struct s) _) (if (ref/same (eq/of-ref s) (ref/require-non-null v)) 3 -1))
    ((Fields (array _) _) 2)
    ((Fields (i31 _) _) 1)
    ((Fields null _) 0)
    ((Empty) -1)))
(global (mut saved-array) (Nullable arrayref) (ref/null arrayref))
(fn array-size [(v (Nullable eq/T))] i32/T
  (match v
    ((array a) :when (= (array/length a) 0) 0)
    ((array a) (do (global/set saved-array (ref/nullable a)) (array/length a)))
    (null -1)
    (_ -2)))
(fn saved [] (Nullable arrayref) (global/get saved-array))
(fn nested-size [(v (Nullable eq/T))] i32/T
  (match (variant Entry Fields v (eq/of-ref (i31/from-i32 1)))
    ((Fields (array a) _) (array/length a))
    (_ -1)))
(fn astral [] eq/T (eq/of-ref "A🙂"))
(fn empty-array [] eq/T (eq/of-ref (array/literal i32/T)))
(fn captured [(input eq/T)] (-> i32/T)
  (match input
    ((i31 n) (lambda [] (i32/from-i31 n)))
    (_ (lambda [] -1))))
(fn invoke [(f (-> i32/T))] i32/T (apply f))
(fn remember [(a eq/T)] eq/T
  (do (global/set last (ref/nullable (echo a)))
    (ref/require-non-null (global/get last))))
(fn erased-array [(a Box) (b Event)] (array/T eq/T)
  (array/literal eq/T (eq/of-ref a) (eq/of-ref b)))
(fn at [(items (array/T eq/T)) (i i32/T)] eq/T (array/get items i))
(fn early [] i32/T (do (eq/of-ref (return 42)) 0))
(fn content [(a text/T) (b text/T)] bool/T (equal/text a b))
(fn mark [(x i32/T) (a Box)] Box (do (global/set visits (+ (* 10 (global/get visits)) x)) a))
(fn ordered [(a Box)] bool/T (do (global/set visits 0) (ref/same (mark 1 a) (mark 2 a))))
(fn stop-first [(a Box)] bool/T (do (global/set visits 0) (ref/same (return false) (mark 2 a))))
(fn stop-second [(a Box)] bool/T (do (global/set visits 0) (ref/same (mark 1 a) (return true))))
(fn trace [] i32/T (global/get visits))`)), { host: { echo: value => value } }).exports
for (const [make, same] of [['box', 'boxes'], ['event', 'events'], ['items', 'arrays'],
  ['buffer', 'buffers'], ['string', 'strings'], ['closure', 'closures']]) {
  const a = identity[make](42)
  assert.equal(identity[same](a, a), 1)
  assert.equal(identity[same](a, identity[make](42)), 0)
}
assert.equal(identity.content(identity.string(), identity.string()), 1)
const box = identity.box()
const arrayToCast = identity.items()
for (const [value, array] of [[null, false], [box, false], [identity['i31-value'](1), false], [arrayToCast, true]]) {
  assert.equal(identity['test-array'](value), Number(array))
  assert.equal(identity['test-maybe-array'](value), Number(array || value === null))
}
assert.equal(identity['cast-array'](arrayToCast), arrayToCast)
assert.equal(identity['cast-array'](null), null)
assert.equal(identity['cast-number'](identity['i31-value'](-7)), -7)
for (const value of [null, box, arrayToCast]) assert.throws(() => identity['cast-number'](value), WebAssembly.RuntimeError)
assert.throws(() => identity['cast-array'](box), WebAssembly.RuntimeError)
assert.equal(identity['erase-box'](box), box)
assert.equal(identity['erase-maybe'](null), null)
assert.equal(identity['erase-maybe'](box), box)
assert.equal(identity.remember(box), box)
assert.equal(identity.early(), 42)
assert.equal(identity['saved-struct-value'](), null)
for (const [value, kind] of [
  [null, 0], [identity['i31-value'](1), 1], [identity.buffer(), 2],
  [box, 3], [identity.event(), 3], [identity.closure(42), 3],
]) {
  assert.equal(identity.kind(value, 0), kind === 3 ? 4 : kind)
  assert.equal(identity.kind(value, 1), kind)
  assert.equal(identity['nested-kind'](value), kind)
  if (kind === 3) assert.equal(identity['saved-struct-value'](), value)
}
assert.equal(identity.saved(), null)
for (const [value, size] of [
  [identity.items(), 1], [identity.buffer(), 2], [identity.astral(), 3],
  [identity['empty-array'](), 0], [null, -1], [box, -2], [identity['i31-value'](3), -2],
]) {
  assert.equal(identity['array-size'](value), size)
  assert.equal(identity['nested-size'](value), size >= 0 ? size : -1)
  if (size > 0) assert.equal(identity.saved(), value)
}
const event = identity.event()
const erased = identity['erased-array'](box, event)
assert.equal(identity.at(erased, 0), box)
assert.equal(identity.at(erased, 1), event)
assert.equal(identity.same(box, event), 0)
assert.equal(identity.same(identity['i31-value'](-1), identity['i31-value'](2147483647)), 1)
assert.equal(identity.same(identity['i31-value'](0), box), 0)
for (const [input, result, trace] of [
  [null, 0, 14], [box, -1, 16], [identity.items(), -1, 16],
  [identity['i31-value'](-1073741824), -1073741824, 123],
  [identity['i31-value'](1073741823), 1073741823, 125],
  [identity['i31-value'](0), 0, 125],
]) {
  assert.equal(identity.classify(input), result)
  assert.equal(identity.trace(), trace)
}
for (const [left, right, expected] of [
  [null, box, 1], [null, 21, 21], [null, -2, -2], [box, -2, -2],
  [42, -2, 2], [-3, 21, -3], [42, box, 3], [box, 21, 4], [box, box, 5],
]) {
  const erased = value => typeof value === 'number' ? identity['i31-value'](value) : value
  assert.equal(identity.nested(erased(left), erased(right)), expected)
}
assert.equal(identity.invoke(identity.captured(identity['i31-value'](42))), 42)
assert.equal(identity.invoke(identity.captured(box)), -1)
assert.equal(identity.ordered(box), 1)
assert.equal(identity.trace(), 12)
assert.equal(identity['stop-first'](box), 0)
assert.equal(identity.trace(), 0)
assert.equal(identity['stop-second'](box), 1)
assert.equal(identity.trace(), 1)

const nullable = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(struct Box [(value i32/T)])
(struct Node [(next (Nullable Node))])
(global (mut calls) i32/T 0)
(fn source [(x (Nullable Box))] (Nullable Box)
  (do (global/set calls (+ 1 (global/get calls))) x))
(fn trace [] i32/T (global/get calls))
(fn matched [(x (Nullable Box))] (-> i32/T)
  (match (source x)
    ((non-null x) (lambda [] (get x value)))
    (null (lambda [] -1))))
(fn invoke [(callback (-> i32/T))] i32/T (apply callback))
(fn wildcard [(x (Nullable Box))] bool/T (match (source x) (_ true)))
(fn present [(x (Nullable Box))] bool/T (match x (null false) (_ true)))
(fn reverse [(x (Nullable Box))] bool/T (match x ((non-null _) true) (_ false)))
(fn nodes [] (Nullable Node) (ref/nullable (new Node (ref/null Node))))
(fn tail [(n (Nullable Node))] (Nullable Node) (get (ref/require-non-null n) next))
(fn slots [] (array/T (Nullable Box)) (array/new-default (Nullable Box) 2))
(fn box [] Box (new Box 42))
(fn store [(slots (array/T (Nullable Box))) (b Box)] unit/T (array/set slots 1 (ref/nullable b)))
(fn load [(slots (array/T (Nullable Box))) (i i32/T)] (Nullable Box) (array/get slots i))
(fn read [(b (Nullable Box))] i32/T (get (ref/require-non-null b) value))
(fn empty [(b (Nullable Box))] bool/T (ref/is-null b))
(fn identical [(a (Nullable Box)) (b (Nullable Box))] bool/T (ref/same a b))
(fn maybe-array [(b bool/T)] (Nullable (array/T i64/T))
  (if b (ref/nullable (array/literal i64/T (i64/literal "42"))) (ref/null (array/T i64/T))))`))).exports
const slots = nullable.slots()
const live = nullable.box()
assert.equal(nullable.load(slots, 1), null)
nullable.store(slots, live)
assert.equal(nullable.load(slots, 1), live)
assert.equal(nullable.read(live), 42)
assert.equal(nullable.empty(live), 0)
assert.equal(nullable.empty(null), 1)
const capturedBox = nullable.matched(live)
assert.equal(nullable.invoke(nullable.matched(null)), -1)
assert.equal(nullable.invoke(capturedBox), 42)
assert.equal(nullable.trace(), 2)
assert.equal(nullable.wildcard(null), 1)
assert.equal(nullable.trace(), 3)
for (const test of [nullable.present, nullable.reverse]) {
  assert.equal(test(live), 1)
  assert.equal(test(null), 0)
}
assert.equal(nullable.identical(null, null), 1)
assert.equal(nullable.identical(live, null), 0)
assert.throws(() => nullable.read(nullable.load(slots, 0)), WebAssembly.RuntimeError)
assert.equal(nullable.tail(nullable.nodes()), null)
assert.equal(nullable['maybe-array'](0), null)
assert.notEqual(nullable['maybe-array'](1), null)

{
  const types = '(import std/pair) (type/alias Parts (pair/T text/T text/T))'
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(fn echo [(s text/T)] text/T s)
(tag problem [text/T])
(export "problem" (tag problem))
(fn signal-text [(s text/T)] text/T (throw problem s))
(fn/private split [(s text/T) (at i32/T)] Parts
  (pair/make (text/slice s 0 at) (text/slice s at (text/code-unit-length s))))
(export/values "split" split)`))).exports
  const consumer = new WebAssembly.Instance(new WebAssembly.Module(compile(`
${types}
(import/tag problem "p" "problem" [text/T])
(import/fn signal-text "p" "signal-text" [text/T] text/T)
(fn caught [(s text/T)] text/T (try (signal-text s) (catch problem [message] message)))
(import/fn echo "p" "echo" [text/T] text/T)
(import/values split "p" "split" [text/T i32/T] Parts)
(table callbacks funcref 2)
(elements callbacks 0 [echo split])
(fn empty [] text/T "")
(fn sample [] text/T "a🙂z")
(fn size [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn direct [(s text/T)] text/T (echo s))
(fn indirect [(s text/T)] text/T (table/call callbacks 0 [text/T] text/T s))
(fn native [(s text/T)] text/T (apply (ref/func echo) s))
(fn/private partition [(s text/T) (at i32/T)] Parts
  (table/call-values callbacks 1 [text/T i32/T] Parts s at))
(export/values "partition" partition)
(export/values "again" split)`)), {p: provider}).exports
  const units = s => Array.from({length: consumer.size(s)}, (_, i) => consumer['unit-at'](s, i))
  assert.equal(consumer.again, provider.split)
  for (const sample of [consumer.empty(), consumer.sample()]) {
    for (const call of [consumer.direct, consumer.indirect, consumer.native, consumer.caught]) assert.equal(call(sample), sample)
    const original = units(sample)
    for (let at = 0; at <= original.length; at++) {
      if (original[at] === 0xde42) {
        assert.throws(() => consumer.partition(sample, at), WebAssembly.RuntimeError)
        continue
      }
      const [left, right] = consumer.partition(sample, at)
      assert.deepEqual(units(left), original.slice(0, at))
      assert.deepEqual(units(right), original.slice(at))
    }
  }
  const wrongTag = new WebAssembly.Module(compile('(import/tag problem "p" "problem" [i32/T])'))
  assert.throws(() => new WebAssembly.Instance(wrongTag, {p: provider}), WebAssembly.LinkError)
  assert.deepEqual(units(consumer.sample()), [97, 0xd83d, 0xde42, 122])
}

{
  const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(type/alias Message text/T)
(global seed Message "a🙂z")
(global snapshot text/T (global/get seed))
(global (mut current) Message "")
(global (mut observed) i32/T 0)
(fn/private initialize [] unit/T
  (global/set observed (text/code-unit-at (global/get snapshot) 2)))
(start initialize)
(export "seed" (global seed))
(export "current" (global current))
(fn started [] i32/T (global/get observed))
(fn read [] text/T (global/get current))
(fn replace [(s text/T)] unit/T (global/set current s))`))).exports
  const reader = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import/global seed "p" "seed" text/T)
(import/global (mut current) "p" "current" text/T)
(global initial text/T (global/get seed))
(export "again" (global seed))
(export "cell" (global current))
(fn read [] text/T (global/get current))
(fn size [(s text/T)] i32/T (text/code-unit-length s))
(fn unit-at [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(fn reset [] unit/T (global/set current (global/get initial)))
(fn blank [] text/T "")`)), {p: provider}).exports
  assert.equal(reader.again, provider.seed)
  assert.equal(reader.cell, provider.current)
  assert.equal(provider.started(), 0xde42)
  assert.equal(reader.size(reader.read()), 0)
  reader.reset()
  assert.equal(provider.read(), reader.again.value)
  assert.deepEqual(Array.from({length: reader.size(reader.read())}, (_, i) => reader['unit-at'](reader.read(), i)),
    [97, 0xd83d, 0xde42, 122])
  const blank = reader.blank()
  provider.replace(blank)
  assert.equal(reader.read(), blank)
  const large = 'λ🙂'.repeat(5000)
  const largeModule = compile(`(global s text/T "${large}") (fn last [] i32/T (text/code-unit-at (global/get s) ${large.length - 1}))`)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(largeModule)).exports.last(), 0xde42)
}

// Force a partial descriptor write and check each retry uses only the unwritten bytes.
{
  const module = new WebAssembly.Module(compile(`
(import std/cli)
(fn send [] unit/T (cli/print "a🙂b"))
(fn read [] byte-array/T (match (cli/read-bytes) ((Ok b) b) ((Err _) (trap))))
(fn read-status [] i32/T (match (cli/read-bytes) ((Ok b) (byte-array/length b)) ((Err e) (- 0 e))))
(fn byte [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))`))
  let memory
  let mode = 'partial'
  const output = []
  const calls = []
  const host = {
    path_open() { throw new Error("unexpected file open") },
    fd_close() { throw new Error("unexpected file close") },
    fd_readdir() { throw new Error("unexpected directory read") },
    environ_sizes_get() { return 0 },
    environ_get() { return 0 },
    args_sizes_get() { return 0 },
    args_get() { return 0 },
    proc_exit(status) { throw new Error('guest exit ' + status) },
    fd_read(fd, iov, count, nread) {
      assert.equal(fd, 0)
      assert.equal(count, 1)
      const view = new DataView(memory.buffer)
      const at = view.getUint32(iov, true)
      assert.equal(view.getUint32(iov + 4, true), 4096)
      if (mode === 'error') return 29
      const n = {short: 2, full: 4096, eof: 0, invalid: 4097}[mode]
      assert.notEqual(n, undefined)
      if (n > 0 && n <= 4096) new Uint8Array(memory.buffer, at, n).fill(n === 2 ? 255 : 17)
      view.setUint32(nread, n, true)
      return 0
    },
    fd_write(fd, iov, count, nwritten) {
      assert.equal(fd, 1)
      assert.equal(count, 1)
      if (mode === 'error') return 29
      const view = new DataView(memory.buffer)
      const at = view.getUint32(iov, true), length = view.getUint32(iov + 4, true)
      calls.push(length)
      const take = mode === 'empty' ? 0 : Math.min(2, length)
      output.push(...new Uint8Array(memory.buffer, at, take))
      view.setUint32(nwritten, take, true)
      return 0
    },
  }
  const api = new WebAssembly.Instance(module, {wasi_snapshot_preview1: host}).exports
  memory = api.memory
  api.send()
  assert.deepEqual(calls, [6, 4, 2])
  assert.deepEqual(output, [...new TextEncoder().encode('a🙂b')])
  for (mode of ['error', 'empty']) assert.throws(() => api.send(), /guest exit 1/)
  mode = 'short'
  const saved = api.read()
  assert.equal(api['read-status'](), 2)
  mode = 'full'
  assert.equal(api['read-status'](), 4096)
  assert.equal(api.byte(saved, 1), 255)
  mode = 'eof'
  assert.equal(api['read-status'](), 0)
  mode = 'error'
  assert.equal(api['read-status'](), -29)
  mode = 'invalid'
  assert.throws(() => api.read(), WebAssembly.RuntimeError)
}

// Section fixtures assert the exact Binaryen encodings.
checkFunctionSections(compile)
checkElementSegments(compile)
checkTypeSection(compile)
checkPackedReferences(compile)
checkExternReferences(compile)
checkByteFields(compile)
checkFunctionInterface(compile, work)
checkWide(compile)
checkNativeWide(compile, work)
checkScopedFile(compile)
checkDirectory(compile)
checkStdinLines(compile)
checkTextFields(compile)
checkCsv(compile, work)
checkJsonRpc(compile, work)
checkWebSocket(compile, work)
checkJson(compile, work)
checkModuleOperators(compile)
checkBinaryEmission(compile)
checkWasmSections((source, modules) => [compile(source, modules, 'moon-wasm-opt')], [])
checkBase64(compile)
checkStreamingUtf8(compile)
checkUtf8(source => {
  const module = new WebAssembly.Module(compile(source))
  return [new WebAssembly.Instance(module).exports, new WebAssembly.Instance(module).exports]
}, work)
console.log('MoonBit WasmGC runtime, package memory, Wasm section and UTF-8 checks passed')
