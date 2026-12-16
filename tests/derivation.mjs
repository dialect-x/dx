import assert from 'node:assert/strict'

/** Checks enum derivations across large tag ranges and removes unused implementations. */
export async function checkDerivations(build) {
  {
    // Keep the enum live while unused derived implementations disappear.
    const base = `(enum Mode (Quick) (Full))
(fn choose [(full bool/T)] Mode (if full (variant _ Full) (variant _ Quick)))
(export "choose" choose)
(fn main [] unit/T ())`
    const derived = '(import std/enum)\n' + base.replace('(Full))', '(Full) :derive [enum/Values])')
    const equality = '(import std/equal)\n' + base.replace('(Full))', '(Full) :derive [equal/Eq])')
    const hashing = '(import std/hash)\n' + equality.replace('[equal/Eq]', '[equal/Eq hash/Hash]')
    const ordering = '(import std/order)\n' + equality.replace('[equal/Eq]', '[equal/Eq order/Ord]')
    const plain = await build(base)
    assert.deepEqual(await build(ordering), plain)
    assert.deepEqual(await build(hashing), plain)
    assert.deepEqual(await build(derived), plain)
    const expand = program => program.replace('(Quick)', '(A) (B) (C) (D) (E) (F) (G) (Quick)')
    assert.deepEqual(await build(expand(derived)), await build(expand(base)))
    assert.deepEqual(await build(equality), plain)
  }
  {
    // Exceed the V8 array.new_fixed limit and inspect every generated tag.
    const count = 10001
    const cases = Array.from({length: count}, (_, i) => `(Case${i})`).join(' ')
    const program = await build(`(import std/enum)
(import std/equal)
(import std/hash)
(enum Mode ${cases} :derive [enum/Values equal/Eq hash/Hash])
(fn values [] (array/T Mode) (enum/values))
(fn size [(xs (array/T Mode))] i32/T (array/length xs))
(fn at [(xs (array/T Mode)) (i i32/T)] Mode (array/get xs i))
(fn code [(x Mode)] i32/T (hash/of x))
(export "values" values)
(export "size" size)
(export "at" at)
(export "code" code)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program)
    const {values, size, at, code} = instance.exports
    const first = values()
    const second = values()
    assert.notEqual(first, second)
    assert.equal(size(first), count)
    assert.equal(size(second), count)
    for (let i = 0; i < count; i++) {
      const item = at(first, i)
      assert.equal(code(item), i)
      assert.notEqual(item, at(second, i))
      assert.equal(code(at(second, i)), i)
    }
  }
  {
    // Compare every pair across independent allocations, including tags large enough to need more than one byte as signed i32 constants.
    const count = 128
    const cases = Array.from({length: count}, (_, i) => `(Case${i})`).join(' ')
    const program = await build(`(import std/equal)
(import std/enum)
(import std/hash)
(import std/order)
(enum Mode ${cases} :derive [equal/Eq hash/Hash order/Ord enum/Values])
(fn compare [(a Mode) (b Mode)] i32/T
  (match (order/compare a b) ((Less) -1) ((Equal) 0) ((Greater) 1)))
(export "compare" compare)
(fn code [(value Mode)] i32/T (hash/of value))
(export "code" code)
(fn make [(i i32/T)] Mode (array/get ((enum/values Mode)) i))
(fn same [(a Mode) (b Mode)] bool/T (equal/same a b))
(export "make" make)
(export "same" same)
(fn main [] unit/T ())`)
    const {instance} = await WebAssembly.instantiate(program)
    const {make, same, code, compare} = instance.exports
    const left = Array.from({length: count}, (_, i) => make(i))
    const right = Array.from({length: count}, (_, i) => make(i))
    for (let i = 0; i < count; i++) {
      assert.equal(code(left[i]), i)
      assert.equal(code(right[i]), i)
      for (let j = 0; j < count; j++) {
        assert.equal(same(left[i], right[j]), Number(i === j))
        assert.equal(compare(left[i], right[j]), Math.sign(i - j))
      }
    }
  }
  assert.deepEqual(await build(`(import std/text :as fmt)
(struct Point [(x i32/T) (y i32/T)] :derive [fmt/Display])
(enum Event (Stop) (Changed Point) :derive [fmt/Display])
(import std/list)
(import std/vector)
(fn render [(items (vector/T (list/T Event)))] text/T (fmt/of items))
(import std/equal)
(import std/order)
(fn matches [(xs (vector/T i32/T))] bool/T (equal/same xs xs))
(fn ordering [(xs (vector/T i32/T))] order/T (order/compare xs xs))
(fn main [] unit/T ())`), await build('(fn main [] unit/T ())'))
}
