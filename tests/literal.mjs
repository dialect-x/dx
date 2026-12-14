import assert from 'node:assert/strict'

/** Compares literal results with runtime code and checks guards and traps. */
export async function checkLiterals(build) {
  const observe = '(import/fn observe "host" "observe" [i32/T] i32/T)\n'
  // Compare the complete module against the same exports returning constants.
  const cases = [
    ['(= -2147483648 -2147483648)', true],
    ['(!= 2147483647 2147483647)', false],
    ['(< -2147483648 2147483647)', true],
    ['(> -1 0)', false],
    ['(<= -1 -1)', true],
    ['(>= -2147483648 0)', false],
    ['(i32/less-unsigned -2147483648 2147483647)', false],
    ['(i32/greater-unsigned -1 0)', true],
    ['(i32/less-equal-unsigned -1 -1)', true],
    ['(i32/greater-equal-unsigned 0 -1)', false],
    ['(let n (text/code-unit-length "A🙂") (if (= n 3) 42 (unused)))', 42],
    ['(let/* [(n 1) (i n) (n 0)] (text/code-unit-at "AB" i))', 66],
    ['(let/* [(n -1) (i n) (n 0)] (if (i32/less-unsigned n i) 42 (unused)))', 42],
    ['(let/* [(n 1) (read (lambda [] (text/code-unit-at "AB" n))) (n 0)] (read))', 66],
    ['(if (= (text/code-unit-length "A🙂") 3) 42 (unused))', 42],
    ['(if (i32/< (text/code-unit-at "AZ" (text/code-unit-length "a")) 90) (unused) 7)', 7],
    ['(match "A🙂" ("no" 7) ("A🙂" 42) (_ 0))', 42],
    ['(match "" ("no" 1) (_ 0))', 0],
    ['(let s "run" (match s ((:as (:or "exec" "run") t) (text/code-unit-length t)) (_ 0)))', 3],
    ['(text/code-unit-length "")', 0],
    ['(text/code-unit-length "A🙂")', 3],
    ['(let s "A🙂" (text/code-unit-length s))', 3],
    ['(let/* [(s "A🙂") (t s) (f (lambda [] (text/code-unit-length t)))] (f))', 3],
    ['(let/* [(s "A🙂") (t s) (s "new")] (text/code-unit-at t 2))', 56898],
    ['(let/* [(s "first") (t s) (s "second")] (text/= s t))', false],
    ['(text/code-unit-at "A🙂" 0)', 65],
    ['(text/code-unit-at "A🙂" 1)', 55357],
    ['(text/code-unit-at "A🙂" 2)', 56898],
    ['(text/code-unit-at "\\uffff" 0)', 65535],
    ['(text/= "A🙂" "\\u0041\\ud83d\\ude42")', true],
    ['(text/= "é" "e\\u0301")', false],
  ]
  function literalModule(folded) {
    const declarations = cases.map(([expr, constant], i) => {
      const type = typeof constant === 'boolean' ? 'bool/T' : 'i32/T'
      return `(fn value${i} [] ${type} ${folded ? constant : expr})
(export "probe${i}" value${i})`
    })
    if (!folded) declarations.unshift('(import/fn unused "absent" "unused" [] i32/T)')
    return build([...declarations, '(fn main [] unit/T ())'].join('\n'))
  }
  const binary = await literalModule(false)
  assert.deepEqual(binary, await literalModule(true))
  const folded = await WebAssembly.instantiate(binary)
  cases.forEach(([expr, expected], i) => {
    assert.equal(folded.instance.exports['probe' + i](), Number(expected), expr)
  })

  const guarded = await build(observe + `(import/fn dead "missing" "dead" [] bool/T)
(fn answer [] i32/T
  (match "go"
    ("stay" :when (dead) 0)
    ((:or "go" "run") :when (= (observe 1) 0) 1)
    ("go" :when (= (observe 2) 2) (observe 42))
    (_ (observe 3))))
(export "answer" answer)
(fn main [] unit/T ())`)
  const visits = []
  const matched = await WebAssembly.instantiate(guarded, {
    host: {observe: n => { visits.push(n); return n }}
  })
  assert.equal(matched.instance.exports.answer(), 42)
  assert.deepEqual(visits, [1, 2, 42])

  const program = await build(observe + `(fn read [(i i32/T)] i32/T
  (text/code-unit-at "A🙂" (observe i)))
(fn size [] i32/T (text/code-unit-length "A🙂"))
(fn compare [(n i32/T)] bool/T (i32/greater-unsigned (observe n) 0))
(fn checked-index [] bool/T (= (observe 11) (text/code-unit-at "" 0)))
(fn effect [] i32/T
  (let n (do (observe 12) 1) (if (= n 1) 42 0)))
(fn outside [] i32/T (let n 2 (text/code-unit-at "AB" n)))
(fn nested [] (-> (-> i32/T i32/T))
  (let n 1
    (lambda [] (lambda [(i i32/T)]
      (if (= n 1) (+ i n) 0)))))
(fn nested-use [] i32/T (apply (apply (nested)) 41))
(fn shadow [] (-> i32/T bool/T)
  (let n 1 (lambda [(n i32/T)] (= n 1))))
(fn shadow-use [] bool/T (apply (shadow) 2))
(export "shadow" shadow-use)
(export "nested" nested-use)
(export "outside" outside)
(export "effect" effect)
(export "compare" compare)
(export "trap" checked-index)
(fn negative [] i32/T (text/code-unit-at "A🙂" -1))
(fn past [] i32/T (text/code-unit-at "A🙂" 3))
(fn empty [] i32/T (text/code-unit-at "" 0))
(fn checked [] bool/T (text/= (do (observe 9) "A🙂") "A🙂"))
(export "at" read)
(export "length" size)
(export "negative" negative)
(export "past" past)
(export "empty" empty)
(fn factory [(i i32/T)] (-> text/T i32/T)
  (let/* [(s "A🙂") (t s)]
    (lambda [(s text/T)]
      (+ (text/code-unit-length s) (text/code-unit-at t i)))))
(fn use [] i32/T (apply (factory 0) "x"))
(fn changed [] i32/T
  (let x (do (observe 10) "hello") (text/code-unit-length x)))
(export "checked" checked)
(export "use" use)
(export "changed" changed)
(fn main [] unit/T ())`)
  const calls = []
  const {instance} = await WebAssembly.instantiate(program, {
    host: {observe: n => { calls.push(n); return n }}
  })
  const api = instance.exports
  assert.equal(api.length(), 3)
  assert.equal(api.at(2), 56898)
  assert.equal(api.checked(), 1)
  for (const run of [api.negative, api.past, api.empty, () => api.at(3)]) {
    assert.throws(run, WebAssembly.RuntimeError)
  }
  assert.equal(api.use(), 66)
  assert.equal(api.changed(), 5)
  assert.equal(api.compare(-1), 1)
  assert.equal(api.compare(0), 0)
  assert.throws(api.trap, WebAssembly.RuntimeError)
  assert.equal(api.nested(), 42)
  assert.equal(api.shadow(), 0)
  assert.equal(api.effect(), 42)
  assert.throws(api.outside, WebAssembly.RuntimeError)
  assert.deepEqual(calls, [2, 9, 3, 10, -1, 0, 11, 12])

  // Exhausting the compiler's constant evaluation budget must preserve the result.
  const aliases = Array.from({length: 128}, (_, i) => `(s${i + 1} s${i})`)
  const long = await build(`(fn length [] i32/T
  (let/* [
    (s0 "A🙂")
    ${aliases.join('\n    ')}]
    (text/code-unit-length s128)))
(export "length" length)
(fn main [] unit/T ())`)
  assert.equal((await WebAssembly.instantiate(long)).instance.exports.length(), 3)
}
