import assert from 'node:assert/strict'

/** Checks compacted host results and compares inferred signatures with explicit annotations. */
export async function checkCommandResults(build) {
  const module = new WebAssembly.Module(await build(`(import std/pair)
(import/values unused "missing" "dead" [] (pair/T i32/T i32/T))
(import/values read "host" "read" [] (pair/T bool/T i32/T))
(import/values check "host" "check" [] (pair/T i32/T (pair/T bool/T i64/T)))
(fn main [] unit/T ())
(fn selected [] bool/T (let [ok n] (read) ok))
(fn ignored [] i32/T (let [_ _] (check) 42))
(export "selected" selected)
(export "ignored" ignored)`))
  assert.deepEqual(WebAssembly.Module.imports(module), [
    {module: 'host', name: 'read', kind: 'function'},
    {module: 'host', name: 'check', kind: 'function'},
  ])
  const effects = []
  const failure = new WebAssembly.RuntimeError('host failed')
  let flag = -7
  let fail = false
  const api = new WebAssembly.Instance(module, {host: {
    read() { effects.push('read'); return [flag, 12] },
    check() {
      effects.push('check')
      if (fail) throw failure
      return [7, -1, 9n]
    },
  }}).exports
  assert.equal(api.selected(), 1)
  flag = 0
  assert.equal(api.selected(), 0)
  assert.equal(api.ignored(), 42)
  fail = true
  assert.throws(() => api.ignored(), error => error === failure)
  assert.deepEqual(effects, ['read', 'read', 'check', 'check'])

  const direct = `(fn answer [] i32/T (twice 40))
(export "answer" answer)
(fn/private twice [(x i32/T)] _ (inc (inc x)))
(fn/private inc [(x i32/T)] _ (+ x 1))
(fn main [] unit/T ())`
  await compare(build, direct, direct.replaceAll(' _ ', ' i32/T '))

  const generic = `(fn/private (capture A) [(x A)] _ (lambda [] x))
(fn/private (identity T) [(x T)] _ x)
(fn answer [] i32/T
  (if (apply (capture (identity true))) (apply (capture (identity 42))) 0))
(export "answer" answer)
(fn main [] unit/T ())`
  await compare(build, generic, generic.replace(' _ (lambda', ' (-> A) (lambda').replace(' _ x)', ' T x)'))

  const optional = `(import std/option)
(fn/private (wrap A) [(x A)] (option/T _) (variant _ Some x))
(fn/private read [(n i32/T)] (option/T _)
  (if (= n 0) (return (variant _ None)) (wrap n)))
(fn answer [] i32/T (+ (option/value-or (read 0) 2) (option/value-or (read 40) 0)))
(export "answer" answer)
(fn main [] unit/T ())`
  await compare(build, optional, optional.replace('(option/T _)', '(option/T A)').replace('(option/T _)', '(option/T i32/T)'))

  const captured = `(import std/option)
(fn answer [] i32/T
  (let/* [
    (offset 2)
    (wrap (lambda [(x i32/T)] (option/T _)
      (if (= x 0) (return (variant _ None)) (variant _ Some (+ x offset)))))]
    (+ (option/value-or (wrap 0) 1) (option/value-or (wrap 39) 0))))
(export "answer" answer)
(fn main [] unit/T ())`
  await compare(build, captured, captured.replace('(option/T _)', '(option/T i32/T)'))

  const applied = `(import std/result)
(fn answer [] i32/T
  (let offset 2
    (apply (lambda [(x (result/T _ bool/T)) (n _)]
      (+ (result/value-or x 0) n))
      (variant _ Ok 40) offset)))
(export "answer" answer)
(fn main [] unit/T ())`
  await compare(build, applied, applied.replace('(result/T _ bool/T)', '(result/T i32/T bool/T)').replace('(n _)', '(n i32/T)'))
}

async function compare(build, program, explicit) {
  assert.notEqual(program, explicit)
  const inferred = await build(program)
  assert.deepEqual(inferred, await build(explicit), program)
  const {instance} = await WebAssembly.instantiate(inferred)
  assert.equal(instance.exports.answer(), 42)
}
