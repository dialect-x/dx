import assert from 'node:assert/strict'

/** Exercises deep arithmetic, operand order and early exits on the default compiler stack. */
export function checkArithmetic(compile) {
  const depth = 12_000
  const left = value => '(i32/- (i32/+ '.repeat(depth / 2) + value + ' 3) 1)'.repeat(depth / 2)
  const right = value => '(i32/- 1 '.repeat(depth) + value + ')'.repeat(depth)
  const bytes = compile(`
(import/fn mark "test" "mark" [i32/T] i32/T)
(fn left [(x i32/T)] i32/T ${left('x')})
(fn right [(x i32/T)] i32/T ${right('x')})
(fn early [] i32/T ${left('(return 42)')})
(fn late [] i32/T ${right('(return 43)')})
(fn ordered [] i32/T
  (i32/+ (i32/- (mark 5) (mark 2)) (i32/* (mark 3) (mark 4))))
(fn interrupted [] i32/T
  (i32/+ (i32/- (mark 7) (return (mark 8))) (mark 9)))`)
  const seen = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    test: {mark(n) { seen.push(n); return n }},
  }).exports
  assert.equal(api.left(2), depth + 2)
  assert.equal(api.right(7), 7)
  assert.equal(api.early(), 42)
  assert.equal(api.late(), 43)
  assert.equal(api.ordered(), 15)
  assert.deepEqual(seen.splice(0), [5, 2, 3, 4])
  assert.equal(api.interrupted(), 8)
  assert.deepEqual(seen, [7, 8])
  const shadow = new WebAssembly.Instance(new WebAssembly.Module(compile(`
(import math :as m)
(fn nested [] i32/T (i32/* (m/+ 9 2) 6))`,
    new Map([['math', '(fn + [(x i32/T) (y i32/T)] i32/T (i32/- x y))']])))).exports
  assert.equal(shadow.nested(), 42)
  assert.throws(() => compile(`(fn bad [] i32/T ${left('false')})`), /i32\/T.*bool\/T/)
}
