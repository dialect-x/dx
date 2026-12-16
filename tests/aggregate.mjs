import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

function fixture(name) {
  return readFileSync(new URL(`./fixtures/aggregate-${name}.dx`, import.meta.url), 'utf8')
}

function assertScalarized(input) {
  const printed = execFileSync('wasm-tools', ['print', '-'], {input, encoding: 'utf8'})
  assert.doesNotMatch(printed, /struct\.(get|new)/)
  return printed
}

async function marked(bytes, events) {
  const {instance} = await WebAssembly.instantiate(bytes, {host: {
    mark(n) { events.push(n); return n },
  }})
  return instance.exports
}

/** Checks destructuring order, block exits and native result slots. */
export async function checkAggregates(build, {standalone}) {
  await checkConstruction(build)
  await checkTree(build, standalone)
  await checkExits(build)
  await checkSlots(build)
  await checkFieldReads(build)
}

async function checkConstruction(build) {
  {
    const sum = `(import std/pair)
(fn wrap [(x i32/T) (y i32/T)] (pair/T i32/T i32/T) (new pair/T x y))
(fn sum [(n i32/T)] i32/T
  (let [a [b c]] (new pair/T n (new pair/T 1 2)) (+ a (+ b c))))
(export "sum" sum)
(fn main [] unit/T ())`
    const direct = await build(sum)
    assert.deepEqual(await build(sum.replace('(new pair/T n (new pair/T 1 2))', '(pair/make n (pair/make 1 2))')), direct)
    const wrapped = await build(sum.replace('(new pair/T 1 2)', '(wrap 1 2)'))
    assert.deepEqual(wrapped, direct)
    assert.equal((await WebAssembly.instantiate(wrapped)).instance.exports.sum(39), 42)
    assertScalarized(direct)
    assert.equal((await WebAssembly.instantiate(direct)).instance.exports.sum(39), 42)

    const program = await build(fixture('pair'))
    const trace = []
    const api = await marked(program, trace)
    assert.equal(api.delayed(), 42)
    assert.equal(api.nested(1), 57)
    assert.throws(() => api.nested(0), WebAssembly.RuntimeError)
    assert.deepEqual(trace.splice(0), [5, 6, 7, 5, 6])
    assert.equal(api.named(), 42)
    assert.deepEqual(trace.splice(0), [2, 4])
    assert.equal(api.ignored(), 42)
    assert.deepEqual(trace.splice(0), [1, 2, 3])
    assert.equal(api.wrappers(), 42)
    assert.deepEqual(trace, [2, 4, 9])
  }

  {
    // Declaration, initializer and pattern orders intentionally differ.
    const binary = await build(fixture('record'))
    assertScalarized(binary)
    const trace = []
    const api = await marked(binary, trace)
    assert.equal(api.ordered(), 42)
    assert.deepEqual(trace.splice(0), [9, 2, 4])
    assert.equal(api.trapped(1), 5)
    assert.throws(() => api.trapped(0), WebAssembly.RuntimeError)
    assert.deepEqual(trace.splice(0), [5, 6, 7, 5, 6])
    assert.equal(api.empty(), 42)
    assert.deepEqual(trace.splice(0), [1, 2, 3])
    assert.equal(api.nested(65539, 1), 259)
    assert.deepEqual(trace.splice(0), [65539, 257, 5, -1])
    assert.throws(() => api.nested(-1, 0), WebAssembly.RuntimeError)
    assert.deepEqual(trace, [-1, 257, 5])
    for (const n of [-1, 0, 255, 256, 65537]) assert.equal(api.packed(n), (n & 255) + 2)

    const mutable = await build(`(import/fn mark "host" "mark" [i32/T] i32/T)
(struct Cell [(mut x i32/T)])
(struct Row [(cell Cell) (effect unit/T)])
(struct Outer [(prefix Cell) (row Row)])
(fn shared [] i32/T
  (let c (new Cell 0)
    (let {prefix {x first} row {cell {:x}}}
      (new Outer (new Cell (mark 2)) (new Row c (set c x (mark 40))))
      (+ first x))))
(export "shared" shared)
(fn delayed [] i32/T
  (let c (new Cell 1)
    (let {cell {:x}} (new Row c (set c x 42)) x)))
(fn copy [] i32/T
  (let c (new Cell 42)
    (let {:x} (with c {x (+ (get c x) 1)}) (- x 1))))
(export "delayed" delayed)
(export "copy" copy)
(fn main [] unit/T ())`)
    const events = []
    const cells = await marked(mutable, events)
    assert.equal(cells.delayed(), 42)
    assert.equal(cells.copy(), 42)
    assert.equal(cells.shared(), 42)
    assert.deepEqual(events, [2, 40])
  }
}

async function checkTree(build, standalone) {
  const tree = await build(fixture('tree'))
  if (standalone) assert.match(assertScalarized(tree), /block .*\(result i32 i64 i32 i32\)/)
  const trace = []
  const branches = await marked(tree, trace)
  assert.equal(branches.nested(1), 124)
  assert.deepEqual(trace.splice(0), [1, 3, 4])
  assert.equal(branches.nested(0), 568)
  assert.deepEqual(trace, [5, 7, 8])

  // Both layouts have three slots but only the public entry starts with a reference.
  const layout = await build(`(import std/pair)
(fn tree [] (pair/T (pair/T i32/T i32/T) (pair/T i32/T i32/T))
  (pair/make (pair/make 1 2) (pair/make 3 4)))
(fn read [] i32/T
  (let [[a b] keep] (tree)
    (+ (* 100 a) (+ (* 10 b) (get keep second)))))
(export/values "native" tree)
(export "read" read)
(fn main [] unit/T ())`)
  const {instance: {exports: api}} = await WebAssembly.instantiate(layout)
  const values = api.native()
  assert.equal(values.length, 3)
  assert.ok(values[0] && typeof values[0] === 'object')
  assert.deepEqual(values.slice(1), [3, 4])
  assert.equal(api.read(), 124)
}

async function checkExits(build) {
  // Nested operand sequences preserve the stack and left-to-right effects.
  // Even an unread field is evaluated in order before a two-result exit.
  const splitBlock = await build(fixture('exit'))
  const marks = []
  const splitExports = await marked(splitBlock, marks)
  assert.equal(splitExports.route(1), 42)
  assert.equal(splitExports.route(0), 13)
  assert.equal(splitExports.unused(1), 8)
  assert.throws(() => splitExports.unused(0), WebAssembly.RuntimeError)
  assert.equal(splitExports.nested(1), 57)
  assert.throws(() => splitExports.nested(0), WebAssembly.RuntimeError)
  assert.deepEqual(marks, [4, 2, 1, 3, 8, 8, 5, 6, 7, 5, 6])
  assert.equal(splitExports.keep(), 1)
  assert.equal(splitExports.inline(40), 42)

  // Branches must still target the named block and the protected call must stay inside its handler, even though it occurs in a return expression.
  const sequences = await build(fixture('sequence'))
  const history = []
  const seq = await WebAssembly.instantiate(sequences, {host: {trace: x => history.push(x)}})
  assert.equal(seq.instance.exports.guarded(), 42)
  assert.equal(seq.instance.exports.ordered(0), 42)
  assert.equal(seq.instance.exports.ordered(1), 22)
  assert.deepEqual(history, [1, 2, 3, 4, 2, 3])
  assert.equal(seq.instance.exports.countdown(100000), 1)

  const dynamic = await build(`(import/fn trace "host" "trace" [i32/T] unit/T)
(fn run [(flag bool/T)] unit/T
  (if/likely (do (trace 1) flag)
    (trace 2)
    (if false (trap) (trace 3))))
(fn main [] unit/T (do (run false) (run true)))`)
  const branches = []
  const conditional = await WebAssembly.instantiate(dynamic, {host: {trace: n => branches.push(n)}})
  conditional.instance.exports._start()
  assert.deepEqual(branches, [1, 3, 1, 2])
}

async function checkSlots(build) {
  // Compare complete binaries so an orphaned local type cannot hide behind correct results.
  // Each function has its own parameter prefix.
  assert.deepEqual(await build('(fn main [] unit/T (if false (let x "never" ()) ()))'),
    await build('(fn main [] unit/T ())'))
  {
    // Native fields stay in written order.
    // The first reference observes the later mutation, even when the caller ignores the middle result.
    const fields = await build(fixture('field'))
    const order = []
    const api = await marked(fields, order)
    const data = api.buffer()
    const [a, n, b] = api.fresh(data, 2)
    assert.equal(a, data)
    assert.equal(b, data)
    assert.equal(api.first(a), 4)
    assert.equal(n, 2)
    assert.deepEqual(order.splice(0), [1, 2, 3, 4])
    assert.throws(() => api.fresh(data, 0), WebAssembly.RuntimeError)
    assert.deepEqual(order.splice(0), [1, 2, 3])
    assert.deepEqual(api.early(1), [7, 8])
    assert.deepEqual(order.splice(0), [5])
    assert.deepEqual(api.early(0), [5, 6])
    assert.deepEqual(order.splice(0), [5, 6])
    const check = (flag, divisor, expected, trace) => {
      const [left, value, right] = api.choose(data, flag, divisor)
      assert.equal(left, data)
      assert.equal(value, expected)
      assert.equal(right, data)
      assert.deepEqual(order.splice(0), trace)
    }
    check(1, 0, 21, [10, 1, 11])
    check(0, 3, 4, [10, 0, 0, 12, 13])
    check(-1, 2, 2, [10, -1, -1, 1, 2, 3, 4])
    assert.throws(() => api.choose(data, 0, 0), WebAssembly.RuntimeError)
    assert.deepEqual(order, [10, 0, 0, 12])
  }

  const locals = fixture('local')
  const compacted = await build(locals)
  const baseline = locals.replaceAll('(let dead "unused" 0)', '0')
    .replace('(let dead "unused" (pair/make 0 0))', '(pair/make 0 0)')
  assert.deepEqual(compacted, await build(baseline))
  const localApi = (await WebAssembly.instantiate(compacted)).instance.exports
  assert.equal(localApi.capture(40), 42)
  assert.equal(localApi.recover(40), 42)
  assert.deepEqual(localApi.split(41), [41, 42])
}

async function checkFieldReads(build) {
  const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
  const point = '(struct Point [(mut x i32/T) (y i32/T)])\n'
  const simple = expr => `(fn read [] i32/T ${expr})
(export "read" read)
(fn main [] unit/T ())`
  const direct = await build(simple('42'))
  for (const args of ['42 1', '{y 1 x 42}']) {
    const bytes = await build(point + simple(`(get (new Point ${args}) x)`))
    assert.deepEqual(bytes, direct)
    assert.equal((await WebAssembly.instantiate(bytes)).instance.exports.read(), 42)
  }
  const unused = await build(`(import std/iter)
(import std/vector)
(fn main [] unit/T
  (do (iter/of-vector ((vector/create i32/T))) ()))`)
  assert.deepEqual(unused, await build('(fn main [] unit/T ())'))
  const {instance} = await WebAssembly.instantiate(unused)
  instance.exports._start()
  const effects = await build(observe + point + `(fn read [(p Point)] i32/T (get p x))
(fn probe [(p (Nullable Point))] unit/T
  (do (read (do (observe 1) (ref/require-non-null p)))
    (get (do (observe 2) (ref/require-non-null p)) y)
    ()))
(fn run [] unit/T (probe (ref/nullable (new Point 1 2))))
(export "probe" probe)
(export "run" run)
(fn main [] unit/T ())`)
  const seen = []
  const checks = (await WebAssembly.instantiate(effects, {
    host: {observe: n => { seen.push(n); return n }}
  })).instance.exports
  checks.run()
  assert.deepEqual(seen, [1, 2])
  assert.throws(() => checks.probe(null), WebAssembly.RuntimeError)
  assert.deepEqual(seen, [1, 2, 1])
  const program = await build(observe + point + `(global (mut current) i32/T 42)
(struct Bits [(lo i32/T :packed 8) (hi i32/T :packed 16)])
(struct Pair [(first Point) (second Point)])
(fn changed [(n i32/T)] i32/T (do (global/set current n) (observe n)))
(fn positional [] i32/T
  (get (new Point (global/get current) (changed 1)) x))
(fn ordered [] i32/T
  (get (new Point {y (observe 2) x (observe 3)}) y))
(fn copied [] i32/T
  (let base (new Point 41 2)
    (get (with base {y (do (set base x 99) (observe 4))}) x)))
(fn trapped [(n i32/T)] i32/T
  (get (new Point (observe 5) (i32/div (observe 6) n)) x))
(fn early [] i32/T
  (get (new Point {y (return 42) x (observe 7)}) x))
(fn packed [] i32/T
  (+ (get (new Bits -1 0) lo) (get (new Bits {hi 65538 lo 0}) hi)))
(fn same [] bool/T
  (let p (new Point 1 2)
    (ref/same p (get (new Pair p (new Point 1 2)) first))))
(export "positional" positional)
(export "ordered" ordered)
(export "copied" copied)
(export "trapped" trapped)
(export "early" early)
(export "packed" packed)
(export "same" same)
(fn main [] unit/T ())`)
  const trace = []
  const api = (await WebAssembly.instantiate(program, {
    host: {observe: n => { trace.push(n); return n }}
  })).instance.exports
  assert.equal(api.positional(), 42)
  assert.equal(api.ordered(), 2)
  assert.equal(api.copied(), 41)
  assert.throws(() => api.trapped(0), WebAssembly.RuntimeError)
  assert.equal(api.early(), 42)
  assert.equal(api.packed(), 257)
  assert.equal(api.same(), 1)
  assert.deepEqual(trace, [1, 2, 3, 4, 5, 6])
}
