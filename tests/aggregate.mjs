import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

function fixture(name) {
  return readFileSync(new URL(`./fixtures/aggregate-${name}.dx`, import.meta.url), 'utf8')
}

function assertScalarized(input) {
  const printed = execFileSync('wasm-tools', ['print', '-'], {input, encoding: 'utf8'})
  assert.doesNotMatch(printed, /struct\.(get|new)/)
}

async function marked(bytes, events) {
  const {instance} = await WebAssembly.instantiate(bytes, {host: {
    mark(n) { events.push(n); return n },
  }})
  return instance.exports
}

/** Checks destructuring order, block exits and native result slots. */
export async function checkAggregates(build, {compareInlining = false} = {}) {
  await checkConstruction(build, compareInlining)
  await checkExits(build)
  await checkSlots(build)
}

async function checkConstruction(build, compareInlining) {
  {
    // The reference compiler also inlines transparent user wrappers.
    const sum = `(import std/pair)
(fn wrap [(x i32/T) (y i32/T)] (pair/T i32/T i32/T) (new pair/T x y))
(fn sum [(n i32/T)] i32/T
  (let [a [b c]] (new pair/T n (new pair/T 1 2)) (+ a (+ b c))))
(export "sum" sum)
(fn main [] unit/T ())`
    const direct = await build(sum)
    assert.deepEqual(await build(sum.replace('(new pair/T n (new pair/T 1 2))', '(pair/make n (pair/make 1 2))')), direct)
    const wrapped = await build(sum.replace('(new pair/T 1 2)', '(wrap 1 2)'))
    if (compareInlining) assert.deepEqual(wrapped, direct)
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
    if (compareInlining) assertScalarized(binary)
    const trace = []
    const api = await marked(binary, trace)
    assert.equal(api.ordered(), 42)
    assert.deepEqual(trace.splice(0), [9, 2, 4])
    assert.equal(api.trapped(1), 5)
    assert.throws(() => api.trapped(0), WebAssembly.RuntimeError)
    assert.deepEqual(trace.splice(0), [5, 6, 7, 5, 6])
    assert.equal(api.empty(), 42)
    assert.deepEqual(trace, [1, 2, 3])
    for (const n of [-1, 0, 255, 256, 65537]) assert.equal(api.packed(n), (n & 255) + 2)

    const mutable = await build(`(struct Cell [(mut x i32/T)])
(struct Row [(cell Cell) (effect unit/T)])
(fn delayed [] i32/T
  (let c (new Cell 1)
    (let {cell {:x}} (new Row c (set c x 42)) x)))
(fn copy [] i32/T
  (let c (new Cell 42)
    (let {:x} (with c {x (+ (get c x) 1)}) (- x 1))))
(export "delayed" delayed)
(export "copy" copy)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(mutable)
    assert.equal(instance.exports.delayed(), 42)
    assert.equal(instance.exports.copy(), 42)
  }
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
