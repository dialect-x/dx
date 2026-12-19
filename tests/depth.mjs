import assert from 'node:assert/strict'

/** Checks nested inference, record writes and control transfers on the default stack. */
export function checkDepth(compile) {
  checkBindingDepth(compile)
  checkSiblingDepth(compile)
  checkApplicationDepth(compile)
  checkAnnotations(compile)
  checkRecords(compile)
  checkNullableDepth(compile)
}

function checkApplicationDepth(compile) {
  const depth = 4000
  const close = ')'.repeat(depth)
  const specialized = '(id ((id i32/T) '.repeat(depth / 2)
  const plain = '(apply (lambda [x] x) '.repeat(depth)
  // Alternate bindings with closures whose return exits only that closure.
  const captured = '(apply (lambda [x] (+ x step)) (apply (lambda [x] i32/T (return (+ x step))) '.repeat(depth / 2)
  const binary = compile(`(fn (id A) [(x A)] A x)
(fn specialized [] i32/T ${specialized}42${close})
(fn plain [] i32/T ${plain}17${close})
(fn captured [(step i32/T)] i32/T ${captured}42${close})`)
  const {exports} = new WebAssembly.Instance(new WebAssembly.Module(binary))
  assert.equal(exports.specialized(), 42)
  assert.equal(exports.plain(), 17)
  assert.equal(exports.captured(2), 42 + 2 * depth)
  assert.equal(exports.captured(-1), 42 - depth)
}

function checkSiblingDepth(compile) {
  const aliases = Array.from({length: 1023}, (_, i) => `(v${i + 1} v${i})`)
  const shared = Array.from({length: 39}, (_, i) => `(v${i + 1} (first v${i} v${i}))`)
  const bodies = [
    `(through (let/* [(v0 x) ${aliases.join(' ')}] v1023) step)`,
  ]
  for (const [open, close] of [
    ['(let x ', ' x)'],
    ['(let/* [(x ', ')] x)'],
    ['(let (x i32/T) ', ' x)'],
    ['(let (x i32/T) (do () ', ') x)'],
  ]) bodies.push(`(through ${open.repeat(1024)}x${close.repeat(1024)} step)`)
  const program = `(fn/private (first A B) [(x A) (y B)] A x)
(fn/private (through A B) [(value A) (step (-> A B))] B (step value))
(fn/private (reverse A B) [(step (-> A B)) (value A)] B (step value))
(fn shared [(x i32/T)] i32/T
  (let/* [
    (step (lambda [n] (+ n 1)))
    (v0 x)
    ${shared.join('\n    ')}]
    (reverse step v39)))
${bodies.map((body, i) => `(fn run${i} [(x i32/T)] i32/T
  (let step (lambda [n] (+ n 1)) ${body}))`).join('\n')}`
  const inferred = compile(program)
  assert.deepEqual(inferred, compile(program.replaceAll('[n]', '[(n i32/T)]')))
  const {exports} = new WebAssembly.Instance(new WebAssembly.Module(inferred))
  assert.equal(exports.shared(41), 42)
  for (const i of bodies.keys()) assert.equal(exports['run' + i](41), 42)
}

/** Counts initializer effects on descent and appends digits as bindings complete. */
export function checkBindingDepth(build) {
  // The callback captures 22 even though the argument shadows x with 20.
  const depth = 1024
  let value = '(do (if stop (return 17) ()) (let x 20 x))'
  for (let i = 0; i < depth; i++) {
    value = `(do (visit cell) ${value})`
    const body = i === 0 ? '(do (mark cell 2) x)' :
      i === depth - 1 ? '(do (mark cell 3) x)' : 'x'
    value = i % 3 === 0 ? `(let/* [(x ${value})] ${body})` :
      `(let ${i % 3 === 1 ? '(x i32/T)' : 'x'} ${value} ${body})`
  }
  const program = `(module/exports explicit)
(struct Cell [(mut trace i32/T)])
(fn visit [(cell Cell)] unit/T
  (set cell trace (+ (get cell trace) 1)))
(fn mark [(cell Cell) (digit i32/T)] unit/T
  (set cell trace (+ (* (get cell trace) 10) digit)))
(fn (through A B) [(value A) (step (-> A B))] B (step value))
(fn inner [(cell Cell) (stop bool/T) (x i32/T)] i32/T
  (let step (lambda [n] (do (mark cell 4) (+ n x)))
    (through ${value} step)))
(fn run [(stop bool/T)] i32/T
  (let/* [
    (cell (new Cell 0))
    (result (inner cell stop 22))]
    (+ (* (get cell trace) 100) result)))
(export "run" run)
(fn main [] unit/T ())`
  const inferred = build(program)
  assert.deepEqual(inferred, build(program.replace('[n]', '[(n i32/T)]')))
  const instance = new WebAssembly.Instance(new WebAssembly.Module(inferred))
  assert.equal(instance.exports.run(0), depth * 100000 + 23442)
  assert.equal(instance.exports.run(1), depth * 100 + 17)

  // Each protected initializer must resume its enclosing binding on the normal path.
  const handlers = 384
  let body = '(try (if stop (throw escape 42) 7) (catch escape [n] (leave :done n)))'
  for (let i = 0; i < handlers; i++) {
    body = `(let/* [(x (block :next i32/T (try ${body} (catch escape [n] n)))) (y (+ x 1))] y)`
  }
  const protectedBindings = build(`(module/exports explicit)
(tag escape [i32/T])
(fn run [(stop bool/T)] i32/T (block :done i32/T ${body}))
(export "run" run)
(fn main [] unit/T ())`)
  const {run} = new WebAssembly.Instance(new WebAssembly.Module(protectedBindings)).exports
  assert.equal(run(0), handlers + 7)
  assert.equal(run(1), 42)

  // Both labels shadow the previous token on every step.
  let exits = '(throw escape 42)'
  let discarded = '()'
  for (let i = 0; i < 640; i++) {
    exits = `(block :done i32/T (try ${exits} (catch escape [x] (leave :done x))))`
    discarded = `(block :skip unit/T (if (= n ${i}) (leave :skip ()) ${discarded}))`
  }
  const transfers = build(`(module/exports explicit)
(tag escape [i32/T])
(fn run [(n i32/T)] i32/T (do ${discarded} ${exits}))
(export "run" run)
(fn main [] unit/T ())`)
  const compiled = new WebAssembly.Instance(new WebAssembly.Module(transfers)).exports
  assert.equal(compiled.run(0), 42)
  assert.equal(compiled.run(-1), 42)

  // Alternate direct and explicit application through a single unannotated callback.
  const chain = '(f (apply f '.repeat(2000) + 'x' + '))'.repeat(2000)
  const nested = build(`(module/exports explicit)
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn run [] i32/T (let many (lambda [f x] ${chain}) (many inc 0)))
(export "run" run)
(fn main [] unit/T ())`)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(nested)).exports.run(), 4000)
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
(fn applied [] i32/T ${'(apply touch '.repeat(4000)}(mark 6)${')'.repeat(4000)})
(fn native [] i32/T ${'(apply (ref/func touch) '.repeat(4000)}(mark 8)${')'.repeat(4000)})
(fn (other A) [(x A)] A (do (mark 4) x))
(fn distinct [] i32/T (apply (ref/func touch) (apply (ref/func other) (mark 9))))
(fn (first A) [(x A) (ignored i32/T)] A x)
(fn ascribed [] i32/T (array/get ${'(as (array/T _) '.repeat(12000)}(array/literal _ (mark 42))${')'.repeat(12000)} 0))
(fn early [] i32/T (first ${'(apply identity (identity '.repeat(2000)}(as i32/T (return (mark 7)))${')'.repeat(4000)} (mark 8)))
(fn nested [] i32/T (let ${binder} ${nested} leaf))
(fn deep [] i32/T (let/* [${bindings.join('\n')}] (let ${binder} ${value} leaf)))`)
  const seen = []
  const {exports} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
    test: {mark(n) { seen.push(n); return n }},
  })
  assert.equal(exports.touched(), 5)
  assert.deepEqual(seen.splice(0), [5, ...Array(4000).fill(3)])
  assert.equal(exports.applied(), 6)
  assert.deepEqual(seen.splice(0), [6, ...Array(4000).fill(3)])
  assert.equal(exports.native(), 8)
  assert.deepEqual(seen.splice(0), [8, ...Array(4000).fill(3)])
  assert.equal(exports.distinct(), 9)
  assert.deepEqual(seen.splice(0), [9, 4, 3])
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

function checkNullableDepth(compile) {
  const depth = 4096
  const open = Array.from({length: depth}, (_, i) =>
    `(ref/nullable (new Link {before (mark ${i}) tail `).join('')
  const close = Array.from({length: depth}, (_, i) => ` after (mark ${depth + i})}))`).join('')
  const bytes = compile(`(import/fn mark "test" "mark" [i32/T] i32/T)
(struct (Link T) [(after T) (tail (Nullable (Link T))) (before T)])
(fn/private count [(x (Nullable (Link i32/T))) (n i32/T)] i32/T
  (match x
    (null n)
    ((non-null link)
      (if (and (= (get link before) n) (= (get link after) (- ${2 * depth - 1} n)))
        (count (get link tail) (+ n 1)) (trap)))))
(fn run [(stop bool/T)] i32/T
  (count ${open}(if stop (return -1) (ref/null (Link i32/T)))${close} 0))`)
  const seen = []
  const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
    test: {mark(n) { seen.push(n); return n }},
  }).exports
  const order = Array.from({length: 2 * depth}, (_, i) => i)
  assert.equal(run(0), depth)
  assert.deepEqual(seen, order)
  seen.length = 0
  assert.equal(run(1), -1)
  assert.deepEqual(seen, order.slice(0, depth))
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
