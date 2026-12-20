import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

function checkPrefixLoads(compile) {
  const input = compile(
    '(fn second [(xs (array/T i32/T))] i32/T (match xs ((:array _ n :rest) n) (_ 0)))\n' +
    '(fn octet [(xs byte-array/T)] i32/T (match xs ((:bytes _ n :rest) n) (_ 0)))')
  const listing = execFileSync('wasm-tools', ['print', '-'], {input, encoding: 'utf8'})
  assert.equal(listing.match(/\barray\.get\b/g)?.length, 1)
  assert.equal(listing.match(/\barray\.get_u\b/g)?.length, 1)
  assert.doesNotMatch(listing, /array\.(get_s|new|copy)/)
}

function checkSuffixes(compile) {
  const bytes = compile(`
(type/alias (Items A) (array/T A))
(fn/private (suffix A) [(xs (Items A))] (Items A)
  (match xs
    ((:array _ :rest tail) tail)
    ((:array) (array/literal _))))
(fn size [(n i32/T)] i32/T
  (array/length (suffix (array/repeat "hello" n))))
(fn fresh [(n i32/T)] bool/T
  (let xs (array/repeat 7 n)
    (match xs
      ((:array :rest all) (and (= (array/length all) n) (! (ref/same xs all)))))))
(fn guarded [(allow bool/T)] i32/T
  (let xs (array/literal _ 10 20 30)
    (match xs
      ((:array first :rest tail) :when (do (array/set tail 0 32) allow)
        (+ first (array/get tail 0)))
      ((:array _ second :rest) second)
      (_ -1))))
(fn shallow [] i32/T
  (let/* [
    (row (array/literal _ 0))
    (xs (array/literal _ row row))
    (tail (suffix xs))]
    (do
      (array/set (array/get tail 0) 0 42)
      (array/set tail 0 (array/literal _ 1))
      (array/get (array/get xs 1) 0))))
(fn choice [(n i32/T)] i32/T
  (match (array/literal _ n 21 42)
    ((:or (:array 1 :rest tail) (:array 2 _ :rest tail)) (array/get tail 0))
    (_ -1)))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  assert.deepEqual([0, 1, 2, 8].map(api.size), [0, 0, 1, 7])
  assert.deepEqual([0, 3].map(api.fresh), [1, 1])
  assert.equal(api.guarded(1), 42)
  assert.equal(api.guarded(0), 20)
  assert.equal(api.shallow(), 42)
  assert.deepEqual([1, 2, 3].map(api.choice), [21, 42, -1])
  const ignored = rest => compile(`(fn first [(xs (array/T i32/T))] i32/T
  (match xs ((:array n :rest${rest}) n) (_ 0)))`)
  const bare = ignored('')
  assert.deepEqual(ignored(' _'), bare)
  assert.doesNotMatch(execFileSync('wasm-tools', ['print', '-'], {input: bare, encoding: 'utf8'}), /array\.(new|copy)/)
}

function checkOrderedBounds(compile) {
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
}

/** Checks storage identity and specialization for projected array values. */
export function checkProjectedArrays(compile) {
  checkPrefixLoads(compile)
  checkOrderedBounds(compile)
  checkSuffixes(compile)
  // Only the last forwarder has multiple written calls.
  // Each call must allocate its own array even when the specialization is shared.
  {
    const bytes = compile(`
(fn wrap [(n i32/T)] (array/T i32/T)
  (let/* [(pack (lambda [x] (array/literal _ x)))
    (pass (lambda [x] (pack x)))
    (again (lambda [x] (apply pass x)))]
    (if (array/get (again true) 0) (again n) (trap))))`)
    const {wrap} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.notEqual(wrap(42), wrap(42))
  }
  {
    const handlers = `(type/alias (Handler A B) (-> A B))
(trait Invoke (type Input) (type Output) (run [Self Input] Output))
(fn/private (first A B) [(xs (array/T (Handler A B))) (value A)] B
  (apply (array/get xs 0) value))
(impl Invoke (array/T (Handler I O)) :params [I O]
  (type Input I) (type Output O) (run first))`
    const client = `(import lib/handlers :as h)
(fn check [(limit i32/T)] bool/T
  (let callbacks (array/literal (h/Handler i32/T bool/T) (lambda [x] (> x limit)))
    (method h/Invoke run callbacks 42)))`
    const bytes = compile(client, new Map([['lib/handlers', handlers]]))
    const {check} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(check(41), 1)
    assert.equal(check(42), 0)
  }
  // A discarded result still performs the bounds check.
  // The second specialization uses a different element type in each function.
  const accesses = compile(`
(fn second [(n i32/T)] i32/T
  (let/* [(copies (lambda [seed count] (array/repeat seed count)))
    (at (lambda [xs] (array/get xs 1)))]
    (do (at (copies true n)) (at (copies 42 2)))))
(fn read [(i i32/T)] i32/T
  (let at (lambda [index (xs (array/T _))] (array/get xs index))
    (do (at i (array/literal _ true)) (apply at 0 (array/literal _ 42)))))
(fn write [(i i32/T)] i32/T
  (let/* [(put (lambda [x (xs (array/T _)) index] (array/set xs index x)))
    (xs (array/literal _ 0))]
    (do (put true (array/literal _ false) 0)
      (apply put 42 xs i)
      (array/get xs 0))))
(fn fill [(count i32/T)] i32/T
  (let/* [(replace (lambda [n (xs (array/T _)) i x] (array/fill xs i x n)))
    (xs (array/literal _ 0))]
    (do (replace 1 (array/literal _ false) 0 true)
      (replace count xs 0 42)
      (array/get xs 0))))`)
  const access = new WebAssembly.Instance(new WebAssembly.Module(accesses)).exports
  assert.equal(access.second(2), 42)
  assert.throws(() => access.second(1), WebAssembly.RuntimeError)
  for (const run of [access.read, access.write]) {
    assert.equal(run(0), 42)
    for (const i of [-1, 1]) assert.throws(() => run(i), WebAssembly.RuntimeError)
  }
  assert.equal(access.fill(0), 0)
  assert.equal(access.fill(1), 42)
  assert.throws(() => access.fill(2), WebAssembly.RuntimeError)
  const copies = compile(`
(fn move [(i i32/T) (j i32/T) (n i32/T)] i32/T
  (let/* [(copy (lambda [count src from (dst (array/T _)) to]
      (array/copy dst to src from count)))
    (xs (array/literal _ 0 0))
    (ys (array/literal _ 7 42 3))
    (flags (array/literal _ true))]
    (do (copy 0 flags 1 flags 1)
      (apply copy n ys j xs i)
      (array/get xs 1))))`)
  const {move} = new WebAssembly.Instance(new WebAssembly.Module(copies)).exports
  assert.equal(move(0, 0, 2), 42)
  assert.equal(move(1, 2, 1), 3)
  assert.equal(move(2, 3, 0), 0)
  for (const args of [[3, 0, 0], [0, 4, 0], [1, 0, 2], [0, 2, 2], [-1, 0, 0], [0, 0, -1]]) {
    assert.throws(() => move(...args), WebAssembly.RuntimeError)
  }
  const binary = compile(`
(import std/array :as a)
(import std/byte-array)
(import std/vector)
(import std/option)
(fn/private (wrap A) [(x A)] (array/T A) (array/literal _ x))
(fn/private first [(rows (array/T (array/T i32/T)))] i32/T
  (+ (array/length (array/get rows 0)) (array/get (array/get rows 1) 0)))
(fn nested [] i32/T
  (first (array/literal _ (array/literal _) (wrap 42))))
(fn buffer [] byte-array/T (byte-array/repeat 90 3))
(fn at-byte [(out byte-array/T) (i i32/T)] i32/T (byte-array/get out i))
(fn pack [(out byte-array/T) (start i32/T) (length i32/T)] unit/T
  (let items ((vector/create i32/T))
    (do
      (vector/append-range items (array/literal i32/T -1 256 263 0) 0 length)
      (vector/pack-into items out start))))
(fn lookup [(i i32/T)] i32/T
  (let/* [(items (array/literal i32/T 42))
    (xs ((vector/create i32/T)))
    (data (byte-array/repeat 42 1))]
    (do (vector/push xs 42)
      (let value (option/value-or (a/maybe-get items i) -1)
        (if (and (= value (option/value-or (vector/maybe-get xs i) -1))
          (= value (option/value-or (byte-array/maybe-get data i) -1)))
          value (trap))))))
(import std/equal)
(import std/order)
(import std/pair)
(import/fn visit "test" "visit" [i32/T] unit/T)
(struct Row [(serial i32/T)])
(fn/private score [(left i32/T) (right i32/T)] i32/T (+ (* 10 left) right))
(fn labeled [] i32/T
  (score :left (do (visit 4) 4) :right (do (visit 2) 2)))
(fn create [(length i32/T)] (array/T Row)
  (a/init length (lambda [i] (new Row i))))
(fn by-comparison [(rows (array/T Row)) (direction i32/T)] (array/T Row)
  (a/sorted-with rows (lambda [a b]
    (order/compare (* direction (i32/rem (get a serial) 5))
      (* direction (i32/rem (get b serial) 5))))))
(fn by-key [(rows (array/T Row)) (direction i32/T)] (array/T Row)
  (a/sorted-by rows (lambda [row]
    (let serial (get row serial)
      (do (visit serial) (* direction (i32/rem serial 5)))))))
(fn/private project [(row Row) (dir i32/T)] i32/T
  (do (visit (get row serial)) (* dir (i32/rem (get row serial) 5))))
(fn lower [(rows (array/T Row)) (k i32/T) (dir i32/T)] i32/T
  (a/lower-bound-by rows k (lambda [row] (project row dir))))
(fn upper [(rows (array/T Row)) (k i32/T) (dir i32/T)] i32/T
  (a/upper-bound-by rows k (lambda [row] (project row dir))))
(fn/private bounds [(rows (array/T Row)) (k i32/T) (dir i32/T)] (pair/T i32/T i32/T)
  (a/equal-range-by rows k (lambda [row] (project row dir))))
(export/values "bounds" bounds)
(fn lower-with [(rows (array/T Row)) (k i32/T) (dir i32/T)] i32/T
  (a/lower-bound-with rows k (lambda [row key] (order/compare (project row dir) key))))
(fn upper-with [(rows (array/T Row)) (k i32/T) (dir i32/T)] i32/T
  (a/upper-bound-with rows k (lambda [row key] (order/compare (project row dir) key))))
(fn/private bounds-with [(rows (array/T Row)) (k i32/T) (dir i32/T)] (pair/T i32/T i32/T)
  (a/equal-range-with rows k (lambda [row key] (order/compare (project row dir) key))))
(export/values "bounds-with" bounds-with)
(struct Desc [(value i32/T)])
(fn/private same [(x Desc) (y Desc)] bool/T (= (get x value) (get y value)))
(fn/private descending [(x Desc) (y Desc)] order/T (order/compare (get y value) (get x value)))
(impl equal/Eq Desc (equal same))
(impl order/Ord Desc (compare descending))
(fn/private rank [(row Row)] Desc (new Desc (i32/rem (get row serial) 5)))
(fn/private descending-bounds [(rows (array/T Row)) (target i32/T)] (pair/T i32/T i32/T)
  (let ordered (a/sorted-by rows rank)
    (a/equal-range-by ordered (new Desc target) rank)))
(export/values "descending-bounds" descending-bounds)
(fn at [(rows (array/T Row)) (i i32/T)] Row (array/get rows i))`)
  const visits = []
  let failAt = -1
  const failure = new Error('key extraction interrupted')
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {test: {
    visit(i) {
      visits.push(i)
      if (i === failAt) throw failure
    },
  }}).exports
  assert.equal(api.labeled(), 42)
  assert.deepEqual(visits, [4, 2])
  visits.length = 0
  assert.equal(api.nested(), 42)
  for (const index of [-2147483648, -1, 0, 1, 2147483647]) {
    assert.equal(api.lookup(index), index === 0 ? 42 : -1)
  }
  const output = api.buffer()
  const packed = () => [0, 1, 2].map(i => api['at-byte'](output, i))
  for (const [start, length] of [[-1, 0], [4, 0], [2, 2], [0, 4], [2147483647, 1], [-2147483648, 1]]) {
    assert.throws(() => api.pack(output, start, length), WebAssembly.RuntimeError)
    assert.deepEqual(packed(), [90, 90, 90])
  }
  api.pack(output, 1, 2)
  api.pack(output, 3, 0)
  assert.deepEqual(packed(), [90, 255, 0])
  api.pack(output, 0, 3)
  assert.deepEqual(packed(), [255, 0, 7])
  for (const length of [0, 1, 17, 128, 1024]) {
    const rows = api.create(length)
    const indices = Array.from({length}, (_, i) => i)
    const original = indices.map(i => api.at(rows, i))
    for (const direction of [1, -1, 0]) {
      visits.length = 0
      const sorted = api['by-key'](rows, direction)
      assert.notEqual(sorted, rows)
      assert.deepEqual(visits, indices)
      const expected = [...indices].sort((a, b) => direction * (a % 5 - b % 5))
      const compared = api['by-comparison'](rows, direction)
      assert.notEqual(compared, rows)
      for (let key = -6; key <= 6; key++) {
        const first = expected.filter(i => direction * (i % 5) < key).length
        const end = expected.filter(i => direction * (i % 5) <= key).length
        const limit = Math.ceil(Math.log2(length + 1))
        for (const [items, lower, upper, bounds] of [
          [sorted, api.lower, api.upper, api.bounds],
          [compared, api['lower-with'], api['upper-with'], api['bounds-with']],
        ]) {
          for (const [search, index] of [[lower, first], [upper, end]]) {
            visits.length = 0
            assert.equal(search(items, key, direction), index)
            assert.ok(visits.length <= limit)
            assert.equal(new Set(visits).size, visits.length)
          }
          visits.length = 0
          assert.deepEqual(bounds(items, key, direction), [first, end])
          assert.ok(visits.length <= limit + Math.ceil(Math.log2(length - first + 1)))
        }
      }
      for (const i of indices) {
        assert.equal(api.at(sorted, i), original[expected[i]])
        assert.equal(api.at(compared, i), original[expected[i]])
        assert.equal(api.at(rows, i), original[i])
      }
    }
  }
  const rows = api.create(8)
  assert.deepEqual(api['descending-bounds'](rows, 2), [2, 4])
  const original = Array.from({length: 8}, (_, i) => api.at(rows, i))
  visits.length = 0
  failAt = 3
  assert.throws(() => api['by-key'](rows, 1), err => err === failure)
  assert.deepEqual(visits, [0, 1, 2, 3])
  original.forEach((row, i) => assert.equal(api.at(rows, i), row))
}
