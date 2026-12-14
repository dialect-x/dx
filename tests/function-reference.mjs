import assert from 'node:assert/strict'

/** Checks native function identity and nullability across different control paths. */
export function checkFunctionReferences(compile) {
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
(tag missing [])
(fn recover [(ok bool/T)] MaybeStep
  (try (if ok (ref/func inc) (throw missing)) (catch missing [] (ref/null Step))))
(fn mixed [(flag bool/T)] non-null-funcref
  (match flag (true (ref/func inc)) (false (ref/func other))))
(fn abstract [(flag bool/T)] funcref
  (select (ref/func other) (ref/null-func) flag))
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
  assert.equal(api.recover(0), null)
  assert.equal(api.recover(1), api.inc)
  assert.equal(api.mixed(0), api.other)
  assert.equal(api.mixed(1), api.inc)
  assert.equal(api.abstract(0), null)
  assert.equal(api.abstract(1), api.other)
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
