import assert from 'node:assert/strict'

/** Checks nested inference, record writes and control transfers on the default stack. */
export function checkDepth(compile) {
  checkAnnotations(compile)
  checkRecords(compile)
}

function checkAnnotations(compile) {
  let binder = 'leaf', type = 'i32/T', value = '42'
  let nested = '(mark 42)'
  const aliases = [], bindings = []
  for (let i = 0; i < 100; i++) {
    aliases.push(`(type/alias Layer${i} (pair/T i32/T ${type}))`)
    type = `Layer${i}`
    bindings.push(`((v${i} ${type}) (pair/make 0 ${value}))`)
    nested = `(as ${type} (pair/make (mark ${i}) ${nested}))`
    value = `v${i}`
    binder = `[_ ${binder}]`
  }
  const binary = compile(`(import std/pair)
${aliases.join('\n')}
(import/fn mark "test" "mark" [i32/T] i32/T)
(fn (identity A) [(x A)] A x)
(fn (touch A) [(x A)] A (do (mark 3) x))
(fn touched [] i32/T ${'(touch '.repeat(4000)}(mark 5)${')'.repeat(4000)})
(fn (first A) [(x A) (ignored i32/T)] A x)
(fn ascribed [] i32/T (array/get ${'(as (array/T _) '.repeat(12000)}(array/literal _ (mark 42))${')'.repeat(12000)} 0))
(fn early [] i32/T (first ${'(identity '.repeat(4000)}(as i32/T (return (mark 7)))${')'.repeat(4000)} (mark 8)))
(fn nested [] i32/T (let ${binder} ${nested} leaf))
(fn deep [] i32/T (let/* [${bindings.join('\n')}] (let ${binder} ${value} leaf)))`)
  const seen = []
  const {exports} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  })
  assert.equal(exports.touched(), 5)
  assert.deepEqual(seen.splice(0), [5, ...Array(4000).fill(3)])
  assert.equal(exports.deep(), 42)
  assert.deepEqual(seen, [])
  assert.equal(exports.nested(), 42)
  assert.deepEqual(seen, [...Array.from({length: 100}, (_, i) => 99 - i), 42])
  seen.length = 0
  assert.equal(exports.early(), 7)
  assert.deepEqual(seen, [7])
  seen.length = 0
  assert.equal(exports.ascribed(), 42)
  assert.deepEqual(seen, [42])
}

function checkRecords(compile) {
  const depth = 160
  const declarations = []
  let record = '(mark 42)', variant = '(mark 42)', inferred = '(mark 42)'
  let inferredRecord = '(mark 42)'
  let recordType = 'i32/T', variantType = 'i32/T', binder = 'leaf', unwrap = 'value', projection = 'value'
  for (let i = 0; i < depth; i++) {
    declarations.push(`(type/alias Row${i} (pair/T i32/T ${recordType}))`)
    declarations.push(`(type/alias Box${i} (Box ${variantType}))`)
    recordType = `Row${i}`
    variantType = `Box${i}`
    record = `(as ${recordType} (new pair/T (mark ${i}) ${record}))`
    variant = `(as ${variantType} (variant Box Wrap (mark ${i}) ${variant}))`
    inferredRecord = `(new pair/T (mark ${i}) ${inferredRecord})`
    inferred = `(variant Box Wrap (mark ${i}) ${inferred})`
    binder = `[_ ${binder}]`
    unwrap = `(open ${unwrap})`
    projection = `(get ${projection} second)`
  }
  const binary = compile(`(import std/pair)
(enum (Box A) (Wrap i32/T A))
(fn (open A) [(box (Box A))] A (match box ((Wrap _ x) x)))
(import/fn mark "test" "mark" [i32/T] i32/T)
${declarations.join('\n')}
(struct Cell [(mut field unit/T)])
(fn projected [] i32/T (let value ${record} ${projection}))
(fn writes [(c Cell)] unit/T ${'(set c field '.repeat(4000)}()${')'.repeat(4000)})
(fn run-writes [] i32/T (do (writes (new Cell ())) 17))
(fn receiver-exit [] bool/T (set (as Cell (return true)) field (do (mark 1) ())))
(fn rhs-exit [] i32/T (set (do (mark 1) (new Cell ())) field (return (mark 2))))
(fn ordered [] unit/T
  (set (do (mark 1) (new Cell ())) field
    (set (do (mark 2) (new Cell ())) field (do (mark 3) ()))))
(fn interrupted [(c Cell)] i32/T
  ${'(set c field '.repeat(4000)}(return (mark 9))${')'.repeat(4000)})
(fn stop [] i32/T (interrupted (new Cell ())))
(fn records [] i32/T (let ${binder} ${record} leaf))
(fn inferred-records [] i32/T (let ${binder} ${inferredRecord} leaf))
(fn variants [] i32/T (let value ${variant} ${unwrap}))
(fn inferred [] i32/T (let value ${inferred} ${unwrap}))
(fn early [] i32/T (let value (as Row0 (new pair/T (return (mark 7)) (mark 8))) 0))`)
  const seen = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  }).exports
  const order = [...Array.from({length: depth}, (_, i) => depth - 1 - i), 42]
  for (const make of [api.projected, api.records, api['inferred-records'], api.variants, api.inferred]) {
    seen.length = 0
    assert.equal(make(), 42)
    assert.deepEqual(seen, order)
  }
  seen.length = 0
  assert.equal(api.early(), 7)
  assert.deepEqual(seen, [7])
  seen.length = 0
  assert.equal(api['run-writes'](), 17)
  assert.equal(api['receiver-exit'](), 1)
  assert.deepEqual(seen, [])
  assert.equal(api['rhs-exit'](), 2)
  assert.deepEqual(seen.splice(0), [1, 2])
  api.ordered()
  assert.deepEqual(seen.splice(0), [1, 2, 3])
  assert.equal(api.stop(), 9)
  assert.deepEqual(seen, [9])
}
