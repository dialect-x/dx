import assert from 'node:assert/strict'

/** Checks nested loop transfers, label scope and exits during operand evaluation. */
export function checkLoops(compile, standalone) {
  if (standalone) checkPatternLoops(compile)
  for (const expr of [
    '(break)', '(continue :missing)', '(while true (break 1))',
    '(while :out (do (break :out) true) ())',
    '(while :out true (apply (lambda [] unit/T (continue :out))))',
    '(block :done unit/T (break :done))',
    '(while :out true (leave :out ()))',
    '(let x (as bool/T (return ())) (ignore (+ x 1)))'
  ]) {
    assert.throws(() => compile(`(fn bad [] unit/T ${expr})`), expr)
  }
  const loops = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import std/pair)
(struct Cell [(mut n i32/T)])
(fn write [] i32/T (do (set (as Cell (return 42)) n (trap)) 0))
(fn read [] i32/T (get (as Cell (return 42)) n))
(fn invoke [] i32/T (apply (as (-> i32/T i32/T) (return 42)) (trap)))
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
    (global/get visits)))
(fn separate [(flag bool/T)] i32/T
  (block :done i32/T
    (do (while :done true (if flag (leave :done 42) (break :done))) 7)))
(fn operand [] i32/T
  (let xs (array/literal _ 42)
    (do (while true (array/set xs 0 (break))) (array/get xs 0))))
(fn interrupted [] i32/T
  (let [x _] (block :pair (pair/T i32/T i32/T) (return 42)) false))
(fn sequential [] i32/T
  (let/* [
    (_ (global/set visits 7))
    (f (as (-> i32/T i32/T) (return (global/get visits))))
    (v (apply f (trap)))]
    v))`))).exports
  assert.equal(loops.read(), 42)
  assert.equal(loops.write(), 42)
  assert.equal(loops.invoke(), 42)
  assert.equal(loops.run(), 33)
  assert.equal(loops.shadow(), 42)
  assert.equal(loops.separate(1), 42)
  assert.equal(loops.separate(0), 7)
  assert.equal(loops.operand(), 42)
  assert.equal(loops.interrupted(), 42)
  assert.equal(loops.sequential(), 7)
}

function checkPatternLoops(compile) {
  const program = loop => `
(import std/iter)
(import/fn read "host" "read" [] unit/T)
(import/fn visit "host" "visit" [i32/T] bool/T)
(fn run [(end i32/T)] unit/T
  (let cursor (iter/range 0 end)
    ${loop(':outer ', '(do (read) (iter/next cursor))', '', `
      (do
        (while true
          (if (= x 1) (continue :outer)
            (if (= x 3) (break :outer) (break))))
        (do (visit x) ()))`)}))
(fn guarded [] unit/T
  (let cursor (iter/range 0 5)
    ${loop('', '(do (read) (iter/next cursor))', ' :when (visit x)', '(do (visit (+ x 10)) ())')}))`
  const bytes = compile(program((label, input, guard, body) =>
    `(while/let ${label}(Some x) ${input}${guard} ${body})`))
  const explicit = compile(program((label, input, guard, body) =>
    `(while ${label}true (match ${input} ((Some x)${guard} ${body}) (_ (break))))`))
  assert.deepEqual(bytes, explicit)
  const calls = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    host: {
      read() { calls.push('read') },
      visit(x) { calls.push(x); return x !== 2 },
    },
  }).exports
  api.run(0)
  assert.deepEqual(calls.splice(0), ['read'])
  api.run(3)
  assert.deepEqual(calls.splice(0), ['read', 0, 'read', 'read', 2, 'read'])
  api.run(6)
  assert.deepEqual(calls.splice(0), ['read', 0, 'read', 'read', 2, 'read'])
  api.guarded()
  assert.deepEqual(calls, ['read', 0, 10, 'read', 1, 11, 'read', 2])
}
