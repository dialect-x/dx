import assert from 'node:assert/strict'

/** Checks inferred item types and iteration order through host callbacks. */
export function checkIterators(compile) {
  {
    assert.throws(() => compile(`(import std/iter :as i)
(import std/lookahead :as l)
(fn wrap [] (i/T bool/T)
  (i/of-cursor (l/of-iter (i/range 0 3))))`),
      /4:4: expected 'Item' of 'i\/Cursor' to be bool\/T, got i32\/T/)
  }
  const seen = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair)
(import std/vector)
(fn vector [] (vector/T i32/T) (vector/create))
(fn reserved-vector [(n i32/T)] (vector/T i32/T) (vector/with-capacity n 42))
(fn vector-get [(xs (vector/T i32/T)) (i i32/T)] i32/T (vector/get xs i))
(fn append-range [(xs (vector/T i32/T)) (start i32/T) (end i32/T)] i32/T
  (do
    (vector/append-range xs (array/literal i32/T 1 2 3) start end)
    (vector/fold xs 0 (lambda [acc item] (+ (* 10 acc) item)))))
(fn grow-during-fold [(count i32/T)] i32/T
  (let xs (vector/of-iter (iter/range 1 (+ count 1)))
    (let digits (vector/fold xs 0 (lambda [acc item]
      (do (vector/push xs 9) (+ (* 10 acc) item))))
      (+ (* digits 10) (vector/length xs)))))
(import std/result)
(import/fn record "host" "record" [i32/T] unit/T)
(fn visit [(items (iter/T i32/T))] unit/T (iter/for-each items record))
(fn visit-until [(items (iter/T i32/T)) (stop i32/T)] i32/T
  (match (iter/try-for-each items (lambda [(item i32/T)] (result/T unit/T Item)
    (do (record item)
      (if (= item stop) (variant result/T Err (new Item item)) (variant result/T Ok ())))))
    ((Ok _) -1)
    ((Err error) (get error value))))
(import std/iter)
(import std/array)
(import std/option)
(import std/queue)
(struct Item [(value i32/T)])
(fn item [(n i32/T)] Item (new Item n))
(fn enqueue [(q (queue/T Item)) (v Item)] (queue/T Item) (queue/push q v))
(fn dequeue [(q (queue/T Item))] (queue/T Item)
  (match (queue/pop q) ((Some entry) (get entry second)) ((None) q)))
(fn queued [(xs (iter/T Item))] (queue/T Item) (queue/of-iter xs))
(fn cursor [(q (queue/T Item))] (iter/T Item) (iter/of-queue q))
(fn next-item [(xs (iter/T Item))] (Nullable Item)
  (match (iter/next xs) ((Some v) (ref/nullable v)) ((None) (ref/null Item))))
(global (mut visits) i32/T 0)
(fn letters [] (iter/T i32/T) (iter/of-text "x🙂ABC"))
(fn numbered [(xs (iter/T i32/T))] (iter/T (pair/T i32/T i32/T)) (iter/enumerate xs))
(fn first-pairs [(xs (iter/T (pair/T i32/T i32/T))) (n i32/T)] (array/T (pair/T i32/T i32/T))
  (array/of-iter (iter/take xs n)))
(fn pair-at [(xs (array/T (pair/T i32/T i32/T))) (i i32/T)] (pair/T i32/T i32/T) (array/get xs i))
(fn index [(entry (pair/T i32/T i32/T))] i32/T (get entry first))
(fn scalar [(entry (pair/T i32/T i32/T))] i32/T (get entry second))
(fn numbers [(n i32/T)] (iter/T i32/T) (iter/range 0 n))
(fn before [(xs (iter/T i32/T)) (stop i32/T)] (iter/T i32/T)
  (iter/take-while xs (lambda [x] (do (record x) (! (= x stop))))))
(fn starting [(xs (iter/T i32/T)) (stop i32/T)] (iter/T i32/T)
  (iter/skip-while xs (lambda [x] (do (record x) (! (= x stop))))))
(fn digits [(xs (iter/T i32/T))] (iter/T i32/T)
  (iter/scan xs 7 (lambda [acc item]
    (do (record item) (+ (* acc 10) item)))))
(fn folded [(xs (iter/T i32/T))] i32/T
  (iter/fold xs 7 (lambda [acc item] (+ (* acc 10) item))))
(fn skip [(xs (iter/T i32/T)) (count i32/T)] (iter/T i32/T) (iter/skip xs count))
(fn chain [(first (iter/T i32/T)) (second (iter/T i32/T))] (iter/T i32/T) (iter/chain first second))
(fn interval [(start i32/T) (end i32/T)] (iter/T i32/T) (iter/range start end))
(fn prefix [(xs (iter/T i32/T)) (n i32/T)] (array/T i32/T) (array/of-iter (iter/take xs n)))
(fn pull [(xs (iter/T i32/T))] i32/T (option/value-or (iter/next xs) -1))
(fn collect [(xs (iter/T i32/T))] (array/T i32/T) (array/of-iter xs))
(fn first-text [(xs (iter/T i32/T))] text/T
  (option/value-or
    (iter/find-map xs (lambda [i]
      (if (= i 2) (variant option/T Some "two") (variant option/T None))))
    "absent"))
(fn counted-equal [(item i32/T) (key i32/T)] bool/T
  (do (global/set visits (+ 1 (global/get visits))) (= item key)))
(fn any-equal [(xs (iter/T i32/T)) (key i32/T)] bool/T
  (iter/any xs (lambda [i] (counted-equal i key))))
(fn all-different [(xs (iter/T i32/T)) (key i32/T)] bool/T
  (iter/all xs (lambda [i] (! (counted-equal i key)))))
(fn found-two [(xs (iter/T i32/T))] bool/T (text/= (first-text xs) "two"))
(fn expand [(xs (iter/T i32/T)) (shared (iter/T Item)) (threshold i32/T)] (iter/T Item)
  (iter/flat-map xs (lambda [i]
    (do
      (global/set visits (+ 1 (global/get visits)))
      (if (< i threshold) (iter/of-array (array/literal Item))
        (if (= i threshold) shared (iter/of-array (array/literal Item (new Item i)))))))))
(fn boxes [(xs (iter/T i32/T))] (iter/T Item)
  (iter/map xs (lambda [i] (new Item i))))
(fn boxed-after [(xs (iter/T i32/T)) (minimum i32/T)] (iter/T Item)
  (iter/filter-map xs (lambda [i]
    (do
      (global/set visits (+ 1 (global/get visits)))
      (if (>= i minimum) (variant option/T Some (new Item i)) (variant option/T None))))))
(fn pull-box [(xs (iter/T Item))] i32/T
  (match (iter/next xs) ((None) -1) ((Some box) (get box value))))
(fn first-items [(xs (iter/T i32/T)) (n i32/T)] (array/T Item)
  (let/* [
    (counted (iter/map xs (lambda [(i i32/T)] i32/T
      (do (global/set visits (+ 1 (global/get visits))) i))))
    (evens (iter/filter counted (lambda [i] (= (i32/& i 1) 0))))
    (boxed (iter/map evens (lambda [i] (new Item i))))]
    (array/of-iter (iter/take boxed n))))
(fn count [] i32/T (global/get visits))
(fn value [(xs (array/T Item)) (i i32/T)] i32/T (get (array/get xs i) value))
(fn size [(xs (array/T i32/T))] i32/T (array/length xs))
(fn at [(xs (array/T i32/T)) (i i32/T)] i32/T (array/get xs i))
(fn selections [(n i32/T) (k i32/T) (ordered bool/T)] (iter/T (array/T i32/T))
  (let xs (array/init n (lambda [i] i))
    (if ordered (iter/permutations xs k) (iter/combinations xs k))))
(fn pull-row [(cursor (iter/T (array/T i32/T)))] (Nullable (array/T i32/T))
  (match (iter/next cursor)
    ((Some row) (ref/nullable row))
    ((None) (ref/null (array/T i32/T)))))
(fn from [(xs (array/T i32/T))] (iter/T i32/T) (iter/of-array xs))
(fn set-first [(xs (array/T i32/T))] unit/T (array/set xs 0 -1))`)), {host: {record: item => { seen.push(item) }}}).exports
  for (let length = 0; length <= 8; length++) {
    const digits = api.digits(api.numbers(length))
    assert.deepEqual(seen, [])
    let last = 7
    for (let i = 0; i < length; i++) {
      last = last * 10 + i
      assert.equal(api.pull(digits), last)
      assert.deepEqual(seen.splice(0), [i])
    }
    assert.equal(api.pull(digits), -1)
    assert.equal(api.pull(digits), -1)
    assert.deepEqual(seen, [])
    assert.equal(last, api.folded(api.numbers(length)))
  }
  {
    const source = api.interval(1, 7)
    const left = api.digits(source)
    const right = api.digits(source)
    assert.equal(api.pull(source), 1)
    const prefix = api.prefix(left, 2)
    assert.equal(api.size(prefix), 2)
    assert.equal(api.at(prefix, 1), 723)
    assert.equal(api.pull(right), 74)
    assert.equal(api.pull(left), 7235)
    assert.equal(api.pull(right), 746)
    assert.deepEqual(seen.splice(0), [2, 3, 4, 5, 6])
  }
  for (const length of [0, 1, 5]) {
    const values = Array.from({length}, (_, i) => i)
    for (let stop = 0; stop <= length; stop++) {
      for (const take of [true, false]) {
        const source = api.numbers(length)
        const cursor = take ? api.before(source, stop) : api.starting(source, stop)
        assert.deepEqual(seen, [])
        const expected = take ? values.slice(0, stop) : values.slice(stop)
        for (const item of expected) assert.equal(api.pull(cursor), item)
        assert.equal(api.pull(cursor), -1)
        assert.deepEqual(seen.splice(0), values.slice(0, stop + 1))
        assert.equal(api.pull(source), take ? values[stop + 1] ?? -1 : -1)
        assert.equal(api.pull(cursor), -1)
        assert.deepEqual(seen, [])
      }
    }
  }
  for (const take of [true, false]) {
    const source = api.numbers(6)
    const cursor = take ? api.before(source, 3) : api.starting(source, 3)
    assert.equal(api.pull(source), 0)
    assert.equal(api.pull(cursor), take ? 1 : 3)
    assert.deepEqual(seen.splice(0), take ? [1] : [1, 2, 3])
    assert.equal(api.pull(source), take ? 2 : 4)
    assert.equal(api.pull(cursor), take ? -1 : 5)
    assert.deepEqual(seen.splice(0), take ? [3] : [])
  }
  checkQueueModel(api)
  checkSelections(api)
  assert.throws(() => api['reserved-vector'](-1), WebAssembly.RuntimeError)
  const reserved = api['reserved-vector'](8)
  assert.throws(() => api['vector-get'](reserved, 0), WebAssembly.RuntimeError)
  assert.equal(api['append-range'](reserved, 1, 3), 23)
  assert.throws(() => api['vector-get'](reserved, 2), WebAssembly.RuntimeError)
  const vector = api.vector()
  assert.equal(api['append-range'](vector, 1, 3), 23)
  for (const [start, end] of [[-1, 2], [2, 1], [0, 4], [4, 4], [-2147483648, 0], [1, 2147483647]]) {
    assert.throws(() => api['append-range'](vector, start, end), WebAssembly.RuntimeError)
    assert.equal(api['append-range'](vector, 3, 3), 23)
  }
  assert.throws(() => api['vector-get'](api.vector(), 0), WebAssembly.RuntimeError)
  assert.equal(api['append-range'](vector, 0, 1), 231)
  for (const i of [-2147483648, -1, 3, 4, 2147483647]) {
    assert.throws(() => api['vector-get'](vector, i), WebAssembly.RuntimeError)
  }
  assert.deepEqual([0, 1, 2].map(i => api['vector-get'](vector, i)), [2, 3, 1])
  assert.equal(api['grow-during-fold'](0), 0)
  assert.equal(api['grow-during-fold'](4), 12348)
  for (const length of [0, 4]) {
    const source = api.numbers(length)
    api.visit(source)
    assert.deepEqual(seen.splice(0), Array.from({length}, (_, i) => i))
    assert.equal(api.pull(source), -1)
  }
  for (const [length, stop, result, trace, next] of [
    [0, 0, -1, [], -1], [4, 0, 0, [0], 1], [4, 2, 2, [0, 1, 2], 3],
    [4, 3, 3, [0, 1, 2, 3], -1], [4, 9, -1, [0, 1, 2, 3], -1],
  ]) {
    const source = api.numbers(length)
    assert.equal(api['visit-until'](source, stop), result)
    assert.deepEqual(seen.splice(0), trace)
    assert.equal(api.pull(source), next)
  }
  const min = -2147483648
  const max = 2147483647
  for (const [start, end, expected] of [
    [0, 0, []], [max, max, []], [max, min, []], [-2, 2, [-2, -1, 0, 1]],
    [min, min + 1, [min]], [max - 2, max, [max - 2, max - 1]],
  ]) {
    const cursor = api.interval(start, end)
    const items = api.collect(cursor)
    assert.deepEqual(Array.from({length: api.size(items)}, (_, i) => api.at(items, i)), expected)
    assert.equal(api.size(api.collect(cursor)), 0)
  }
  const letters = api.letters()
  const numbered = api.numbered(letters)
  assert.equal(api.pull(letters), 120)
  const pairs = api['first-pairs'](numbered, 2)
  for (const [index, scalar] of [[0, 0x1f642], [1, 65]]) {
    const entry = api['pair-at'](pairs, index)
    assert.equal(api.index(entry), index)
    assert.equal(api.scalar(entry), scalar)
  }
  assert.equal(api.pull(letters), 66)
  const last = api['pair-at'](api['first-pairs'](numbered, 1), 0)
  assert.equal(api.index(last), 2)
  assert.equal(api.scalar(last), 67)
  assert.equal(api.pull(letters), -1)
  const left = api.interval(1, 4)
  const right = api.interval(4, 7)
  const shared = api.interval(10, 19)
  const skipped = api.skip(shared, 3)
  assert.equal(api.pull(shared), 10)
  assert.equal(api.pull(skipped), 14)
  assert.equal(api.pull(shared), 15)
  assert.equal(api.pull(skipped), 16)
  for (const [count, first] of [[min, 0], [-1, 0], [0, 0], [2, 2], [3, -1], [max, -1]]) {
    const rest = api.skip(api.numbers(3), count)
    assert.equal(api.pull(rest), first)
    assert.equal(api.pull(rest), first === 0 ? 1 : -1)
  }
  const longSkip = api.skip(api.numbers(200_002), 200_000)
  assert.equal(api.pull(longSkip), 200_000)
  assert.equal(api.pull(longSkip), 200_001)
  assert.equal(api.pull(longSkip), -1)
  const chained = api.chain(left, right)
  assert.equal(api.pull(left), 1)
  assert.equal(api.pull(chained), 2)
  assert.equal(api.pull(right), 4)
  const suffix = api.collect(chained)
  assert.equal(api.size(suffix), 3)
  assert.deepEqual([0, 1, 2].map(i => api.at(suffix, i)), [3, 5, 6])
  assert.equal(api.pull(chained), -1)
  for (const [a, b, expected] of [[0, 0, []], [1, 0, [0]], [0, 1, [0]]]) {
    const output = api.collect(api.chain(api.numbers(a), api.numbers(b)))
    assert.deepEqual(Array.from({length: api.size(output)}, (_, i) => api.at(output, i)), expected)
  }
  const wide = api.interval(min, max)
  const prefix = api.prefix(wide, 3)
  assert.equal(api.size(prefix), 3)
  assert.deepEqual([0, 1, 2].map(i => api.at(prefix, i)), [min, min + 1, min + 2])
  assert.equal(api.pull(wide), min + 3)
  const empty = api.numbers(0)
  assert.equal(api.size(api.collect(empty)), 0)
  const source = api.numbers(100_000)
  assert.equal(api.pull(source), 0)
  const boxes = api['first-items'](source, 3)
  assert.deepEqual([0, 1, 2].map(i => api.value(boxes, i)), [2, 4, 6])
  assert.equal(api.count(), 6)
  const rest = api.collect(source)
  assert.equal(api.size(rest), 99_993)
  for (let i = 0; i < api.size(rest); i++) assert.equal(api.at(rest, i), i + 7)
  assert.equal(api.pull(source), -1)
  assert.equal(api.size(api.collect(source)), 0)
  const copy = api.collect(api.from(rest))
  api['set-first'](copy)
  assert.equal(api.at(rest, 0), 7)
  const small = api.numbers(4)
  assert.equal(api['found-two'](small), 1)
  assert.equal(api.pull(small), 3)
  assert.equal(api['found-two'](small), 0)
  const many = api.numbers(100_003)
  const selected = api['boxed-after'](many, 100_000)
  const before = api.count()
  assert.equal(before, 6)
  assert.equal(api['pull-box'](selected), 100_000)
  assert.equal(api.count() - before, 100_001)
  assert.equal(api.pull(many), 100_001)
  assert.equal(api['pull-box'](selected), 100_002)
  assert.equal(api['pull-box'](selected), -1)
  assert.equal(api['pull-box'](selected), -1)
  assert.equal(api.count() - before, 100_002)

  const outer = api.numbers(100_004)
  const inner = api.boxes(api.numbers(4))
  const start = api.count()
  const expanded = api.expand(outer, inner, 100_000)
  assert.equal(api.count(), start)
  assert.equal(api['pull-box'](inner), 0)
  assert.equal(api['pull-box'](expanded), 1)
  assert.equal(api.count() - start, 100_001)
  assert.equal(api['pull-box'](inner), 2)
  assert.equal(api.pull(outer), 100_001)
  assert.equal(api['pull-box'](expanded), 3)
  assert.equal(api.count() - start, 100_001)
  assert.equal(api['pull-box'](expanded), 100_002)
  assert.equal(api['pull-box'](expanded), 100_003)
  assert.equal(api['pull-box'](expanded), -1)
  assert.equal(api['pull-box'](expanded), -1)
  assert.equal(api.count() - start, 100_003)

  for (const [name, onMatch] of [['any-equal', 1], ['all-different', 0]]) {
    for (const [length, key, visited, following, matched] of [
      [0, 0, 0, -1, false], [4, 0, 1, 1, true], [4, 2, 3, 3, true],
      [4, 3, 4, -1, true], [100_000, -1, 100_000, -1, false],
    ]) {
      const cursor = api.numbers(length)
      const calls = api.count()
      assert.equal(api[name](cursor, key), matched ? onMatch : 1 - onMatch)
      assert.equal(api.count() - calls, visited)
      assert.equal(api.pull(cursor), following)
    }
  }
}

// Visit short histories first so a failure reports a shortest reproducing trace.
// Distinct objects with equal payloads expose accidental copies and reordering.
function checkQueueModel(api) {
  const items = [api.item(7), api.item(7)]
  function check(queue, expected, trace) {
    const cursor = api.cursor(queue)
    for (const item of expected) assert.equal(api['next-item'](cursor), item, trace)
    assert.equal(api['next-item'](cursor), null, trace)
  }
  const empty = api.queued(api.boxes(api.numbers(0)))
  let states = [{queue: empty, model: [], trace: 'empty'}]
  for (let depth = 0; depth < 6; depth++) {
    const next = []
    for (const {queue, model, trace} of states) {
      const cursor = api.cursor(queue)
      assert.equal(api['next-item'](cursor), model[0] ?? null, trace)
      const tail = api.queued(cursor)
      assert.equal(api['next-item'](cursor), null, trace)
      check(tail, model.slice(1), trace + ' collect tail')
      next.push({queue: api.dequeue(queue), model: model.slice(1), trace: trace + ' pop'})
      for (const [index, item] of items.entries()) {
        next.push({queue: api.enqueue(queue, item), model: [...model, item], trace: trace + ' push' + index})
      }
      check(queue, model, trace + ' original')
    }
    for (const state of next) check(state.queue, state.model, state.trace)
    states = next
  }
}

// Generate the reference rows by extending prefixes with every legal next position.
function checkSelections(api) {
  for (let n = 0; n <= 7; n++) {
    for (let k = 0; k <= n; k++) {
      for (const ordered of [false, true]) {
        const cursor = api.selections(n, k, ordered)
        function visit(prefix) {
          if (prefix.length === k) {
            const row = api['pull-row'](cursor)
            assert.ok(row, JSON.stringify({n, k, ordered, prefix}))
            assert.deepEqual(Array.from({length: api.size(row)}, (_, i) => api.at(row, i)), prefix)
            return
          }
          for (let i = 0; i < n; i++) {
            if (ordered ? prefix.includes(i) : i <= prefix.at(-1)) continue
            visit([...prefix, i])
          }
        }
        visit([])
        assert.equal(api['pull-row'](cursor), null)
        assert.equal(api['pull-row'](cursor), null)
      }
    }
  }
}
