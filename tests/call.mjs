import assert from 'node:assert/strict'

/** Exercises deep local applications and evaluation order at the call boundary. */
export function checkCalls(compile, standalone = false) {
  if (standalone) checkBindingAliases(compile)
  const depth = 4000
  const layers = (call, leaf) => call.repeat(depth) + leaf + ')'.repeat(depth)
  if (standalone) {
    const local = compile(`(fn run [(delta i32/T)] i32/T
  (let f (lambda [(x i32/T)] (+ x delta)) ${layers('(f ', '1')}))`)
    assert.ok(local.length < 512, 'deep local calls should share the counted loop')
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(local)).exports.run(2), 2 * depth + 1)
  }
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
  if (standalone) assert.ok(binary.length < 1024, 'repeated applications should share a counted loop')

  for (const count of [2, 9, 10, 11]) {
    const chain = '(f '.repeat(count) + '(mark 0)' + ')'.repeat(count)
    const bytes = compile(`
(import/fn mark "test" "mark" [i32/T] i32/T)
(fn/private repeat [(f (-> i32/T i32/T))] i32/T ${chain})
(fn run [] i32/T (repeat (lambda [n] (mark (+ n 1)))))`)
    const calls = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
      test: {mark(n) { seen.push(n); return n }},
    }).exports
    assert.equal(calls.run(), count)
    assert.deepEqual(seen.splice(0), Array.from({length: count + 1}, (_, i) => i))
  }
}

function checkBindingAliases(compile) {
  const binary = compile(`
(import std/pair)
(import/fn mark "test" "mark" [i32/T] i32/T)
(struct Cell [(mut n i32/T)])
(fn run [] i32/T
  (let original (pair/make (new Cell 20) 2)
    (let (:as [(:as {:n} cell) delta] whole) (do (mark 1) original)
      (let/* [
        (((:as {:n} again) Cell) (get whole first))
        (read (lambda [] (+ n (get cell n))))]
        (do
          (set again n (+ n delta))
          (if (and (ref/same whole original) (ref/same again cell)) (read) (trap)))))))
(fn/private named [((:as {:n} cell) Cell)] i32/T
  (+ n (get cell n)))
(fn/private invoke [(f (-> Cell i32/T))] i32/T (f (new Cell 21)))
(fn parameters [] i32/T
  (+ (named (new Cell 1))
    (+ (invoke (lambda [(:as {:n} cell)] (+ n (get cell n))))
      (apply (lambda [((:as {:n} cell) Cell)] (+ n (get cell n))) (new Cell 3)))))
(fn/private (apply-to A B) [(f (-> A B)) (x A)] B (f x))
(fn infer [] i32/T
  (let/* [
    (((:as [a _] p) (pair/T _ _)) (pair/make 20 22))
    ((:as [_ b] same) p)]
    (apply-to (lambda [(:as [x _] arg)]
      (if (ref/same same arg) (+ x b) (trap))) p)))`)
  const calls = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { calls.push(n); return n }},
  }).exports
  assert.equal(api.run(), 42)
  assert.deepEqual(calls, [1])
  assert.equal(api.parameters(), 50)
  assert.equal(api.infer(), 42)
}
