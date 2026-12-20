import assert from 'node:assert/strict'

/** Checks that tables and arrays share each passive segment within an instance. */
export function checkPassiveElements(compile) {
  const module = new WebAssembly.Module(compile(`
(import app/hooks :as h)
(table slots funcref 3)
(elements slots 1 [h/second])
(passive-elements/private entries [h/second])
(fn install [(dst i32/T) (src i32/T) (n i32/T)] unit/T (table/init slots h/entries dst src n))
(fn local [] unit/T (table/init slots entries 0 0 1))
(fn stop [] i32/T (table/init slots h/entries (return 19) (trap) (trap)))
(export "slots" (table slots))
(fn make [(at i32/T) (n i32/T)] (array/T funcref) (array/from-elements h/entries at n))
(fn read [(a (array/T funcref)) (at i32/T)] funcref (array/get a at))
(fn patch [(a (array/T funcref)) (to i32/T) (from i32/T) (n i32/T)] unit/T
  (array/init-elements h/entries a to from n))
(fn drop [] unit/T (elements/drop h/entries))
(export "row" h/row)
(export "discard" h/discard)
(export "first" h/first)
(export "second" h/second)`, new Map([['app/hooks', `
(struct/private Row [(id i32/T)])
(passive-elements/private seed Row [(new Row 42)])
(fn row [] i32/T
  (let rows (immutable-array/from-elements Row seed 0 1)
    (get (immutable-array/get rows 0) id)))
(fn discard [] unit/T (elements/drop seed))
(fn first [] i32/T 42)
(fn second [] i32/T 7)
(passive-elements entries [first (ref/null-func) second])`]]),
    ['make', 'read', 'patch', 'drop', 'install', 'local', 'stop']))
  const callbacks = new WebAssembly.Instance(module).exports
  assert.equal(callbacks.row(), 42)
  callbacks.discard()
  assert.throws(() => callbacks.row(), WebAssembly.RuntimeError)
  const contents = () => [0, 1, 2].map(i => callbacks.slots.get(i))
  assert.deepEqual(contents(), [null, callbacks.second, null])
  assert.equal(callbacks.stop(), 19)
  callbacks.install(0, 0, 3)
  assert.deepEqual(contents(), [callbacks.first, null, callbacks.second])
  for (const [to, from, n] of [[2, 0, 2], [0, 2, 2], [0, -1, 1], [1, 0, -1]]) {
    assert.throws(() => callbacks.install(to, from, n), WebAssembly.RuntimeError)
    assert.deepEqual(contents(), [callbacks.first, null, callbacks.second])
  }
  callbacks.install(3, 3, 0)
  const hooks = callbacks.make(0, 3)
  const otherHooks = callbacks.make(0, 3)
  assert.equal(callbacks.read(hooks, 0), callbacks.first)
  assert.equal(callbacks.read(hooks, 1), null)
  assert.equal(callbacks.read(hooks, 2)(), 7)
  callbacks.patch(hooks, 0, 1, 2)
  assert.equal(callbacks.read(hooks, 0), null)
  assert.equal(callbacks.read(hooks, 1), callbacks.second)
  assert.equal(callbacks.read(otherHooks, 0), callbacks.first)
  for (const [start, n] of [[3, 1], [-1, 1], [0, -1]]) {
    assert.throws(() => callbacks.make(start, n), WebAssembly.RuntimeError)
  }
  assert.throws(() => callbacks.patch(hooks, 2, 0, 2), WebAssembly.RuntimeError)
  assert.throws(() => callbacks.patch(hooks, 0, 2, 2), WebAssembly.RuntimeError)
  assert.equal(callbacks.read(hooks, 0), null)
  callbacks.make(3, 0)
  callbacks.drop()
  callbacks.drop()
  assert.throws(() => callbacks.install(0, 0, 1), WebAssembly.RuntimeError)
  callbacks.install(3, 0, 0)
  assert.equal(callbacks.slots.get(0), callbacks.first)
  callbacks.local()
  assert.equal(callbacks.slots.get(0), callbacks.second)
  const fresh = new WebAssembly.Instance(module).exports
  assert.equal(fresh.row(), 42)
  fresh.install(0, 0, 1)
  assert.equal(fresh.slots.get(0)(), 42)
  assert.equal(callbacks.read(otherHooks, 0)(), 42)
  assert.throws(() => callbacks.make(0, 1), WebAssembly.RuntimeError)
  assert.throws(() => callbacks.patch(hooks, 0, 0, 1), WebAssembly.RuntimeError)
  callbacks.patch(hooks, 3, 0, 0)

  {
    const library = `
(type/alias F (FnRef i32/T i32/T))
(type/alias Slot (Nullable F))
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(fn/private twice [(x i32/T)] i32/T (* x 2))
(passive-elements steps F [inc twice])
(passive-elements choices Slot [(ref/null F) twice])`
    const source = `
(import pkg/callbacks :as cb)
(fn widen [] funcref (array/get (array/from-elements funcref cb/steps 0 1) 0))
(fn build [] (array/T cb/F) (array/from-elements cb/steps 0 2))
(fn choices [] (array/T cb/Slot) (array/from-elements cb/choices 0 2))
(fn (call-at A) [(ignored A) (at i32/T)] i32/T
  (apply (array/get (array/from-elements cb/steps at 1) 0) 20))
(fn invoke [(at i32/T)] i32/T (call-at true at))
(fn read [(slots (array/T cb/Slot)) (at i32/T)] i32/T
  (match (array/get slots at) (null -1) ((non-null f) (f 20))))
(fn patch [(slots (array/T cb/Slot)) (dst i32/T) (src i32/T) (n i32/T)] unit/T
  (array/init-elements cb/steps slots dst src n))
(fn erased [] funcref
  (let slots (array/new-default funcref 1)
    (do (array/init-elements cb/choices slots 0 1 1) (array/get slots 0))))
(fn early [] i32/T (do (array/init-elements cb/steps (return 17) (trap) 0 1) 0))
(fn discard [] unit/T (elements/drop cb/steps))`
    const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source, new Map([['pkg/callbacks', library]]),
      ['build', 'choices', 'invoke', 'read', 'patch', 'erased', 'early', 'discard', 'widen']))).exports
    assert.equal(api.widen()(41), 42)
    const slots = api.choices()
    const contents = () => [0, 1].map(i => api.read(slots, i))
    assert.deepEqual(contents(), [-1, 40])
    assert.deepEqual([0, 1].map(api.invoke), [21, 40])
    assert.equal(api.erased()(20), 40)
    assert.equal(api.early(), 17)
    for (const [dst, src] of [[1, 0], [0, 1]]) {
      assert.throws(() => api.patch(slots, dst, src, 2), WebAssembly.RuntimeError)
      assert.deepEqual(contents(), [-1, 40])
    }
    api.patch(slots, 0, 0, 2)
    assert.deepEqual(contents(), [21, 40])
    api.discard()
    assert.deepEqual(contents(), [21, 40])
    assert.throws(() => api.build(), WebAssembly.RuntimeError)
    api.patch(slots, 2, 0, 0)
  }

  // Reach segment 128 before emitting active and declarative entries.
  const pads = Array.from({length: 128}, (_, i) => 'pad' + i)
  const many = `(table left funcref 1)
(table right funcref 1)
(fn/private kept [] i32/T 42)
(fn/private initial [] i32/T 7)
(elements right 0 [initial])
(passive-elements saved [kept])
${pads.map(name => `(passive-elements ${name} [])`).join('\n')}
(fn install-many [] unit/T
  (do
    (table/set left 0 (ref/null-func))
    ${pads.map(name => `(elements/drop ${name})`).join('\n    ')}
    (table/init right saved 0 0 1)))
(export "right" (table right))`
  const large = new WebAssembly.Instance(new WebAssembly.Module(compile(many, new Map(), ['install-many']))).exports
  assert.equal(large.right.get(0)(), 7)
  large['install-many']()
  assert.equal(large.right.get(0)(), 42)
}
