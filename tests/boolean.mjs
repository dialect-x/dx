import assert from 'node:assert/strict'

/** Checks short-circuit evaluation, conditional bindings and aliased boolean operators. */
export function checkBooleans(compile) {
  checkConditionalBindings(compile)
  checkProjectedBooleans(compile)
  for (const expr of ['(b/&& false 1)', '(b/|| true 1)', '(b/! 0)']) {
    assert.throws(() => compile(`(import std/bool :as b) (fn f [] b/T ${expr})`), /bool\/T.*i32\/T/)
  }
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

function checkProjectedBooleans(compile) {
  const bytes = compile(`
(type/alias Flag bool/T)
(import/fn enabled "host" "enabled" [i32/T] Flag)
(struct Row [(flag Flag)])
(enum Item (Value Flag) (Empty))
(fn field [(flag Flag)] bool/T
  (match (new Row flag) ({flag (:as true active)} active) (_ false)))
(fn element [(n i32/T)] bool/T
  (match (array/literal _ (enabled n)) ((:array (:as true active)) active) (_ false)))
(fn payload [(n i32/T)] i32/T
  (match (variant Item Value (apply (ref/func enabled) n)) ((Value true) 1) (_ 0)))`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {enabled: value => value}}).exports
  for (const n of [0, 1, 2, -1, -2, -2147483648, 2147483647]) {
    for (const call of [api.field, api.element, api.payload]) assert.equal(call(n), Number(Boolean(n)))
  }
}

function checkConditionalBindings(compile) {
  const program = choose => `
(import std/option)
(import/fn visit "host" "visit" [i32/T] i32/T)
(struct Row [(active bool/T) (value i32/T)])
(fn run [(x i32/T)] i32/T
  (let row (if (< x 0) (variant option/T None) (variant option/T Some (new Row (> x 0) 42)))
    ${choose('(Some {active true value x})', '(do (visit 1) row)', '(visit x)', '(visit x)')}))
(fn guarded [(x i32/T)] i32/T
  (let row (if (< x 0) (variant option/T None) (variant option/T Some (+ x 10)))
    ${choose('(Some x)', '(do (visit 2) row)', '(visit (+ 100 x))', '(visit x)', ' :when (> (visit x) 10)')}))
(fn wildcard [(flag bool/T)] i32/T
  ${choose('_', '(visit 3)', '42', '0', ' :when flag')})
(fn prefix [(n i32/T)] i32/T
  ${choose('(:array first :rest tail)', '(array/repeat 10 n)', '(+ first (array/length tail))', '-1')})
(fn infer [(flag bool/T)] i32/T
  (let out ${choose('true', 'flag', '(array/literal _)', '(array/literal _ 7)')}
    (array/length out)))
(fn capture [(n i32/T)] i32/T
  (let f ${choose('(:array x)', '(array/repeat 21 n)', '(lambda [] (+ x x))', '(lambda [] n)')}
    (f)))`
  const bytes = compile(program((p, v, yes, no, guard = '') => `(if/let ${p} ${v}${guard} ${yes} ${no})`))
  const explicit = compile(program((p, v, yes, no, guard = '') => `(match ${v} (${p}${guard} ${yes}) (_ ${no}))`))
  assert.deepEqual(bytes, explicit)
  const calls = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    host: {visit(n) { calls.push(n); return n }},
  }).exports
  assert.deepEqual([-7, 0, 1].map(api.run), [-7, 0, 42])
  assert.deepEqual(calls, [1, -7, 1, 0, 1, 42])
  calls.length = 0
  assert.deepEqual([-1, 0, 1].map(api.guarded), [-1, 0, 111])
  assert.deepEqual(calls, [2, -1, 2, 10, 0, 2, 11, 111])
  calls.length = 0
  assert.deepEqual([0, 1].map(api.wildcard), [0, 42])
  assert.deepEqual(calls, [3, 3])
  assert.deepEqual([0, 1, 4].map(api.prefix), [-1, 10, 13])
  assert.deepEqual([0, 1].map(api.infer), [1, 0])
  assert.deepEqual([0, 1, 2].map(api.capture), [0, 42, 2])
}
