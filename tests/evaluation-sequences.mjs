/** Signed inputs on both sides of the 31-bit truncation boundary. */
export const i31Inputs = [-2147483648, -1073741825, -1073741824, -1, 0, 1073741823, 1073741824, 2147483647]

const signed = i31Inputs.map(n => '(i31/from-i32 ' + n + ')')
const nullable = ['(ref/null i31/T)', ...signed.map(expr => '(ref/nullable ' + expr + ')')]
const referenceInputs = [
  ['i31/T', signed], ['(Nullable i31/T)', nullable],
  ['(Nullable text/T)', ['(ref/null text/T)', '(ref/nullable "")', '(ref/nullable "null")', '(ref/nullable "π🌱")',
    '(ref/nullable "' + 'x'.repeat(127) + '🌱")', '(ref/nullable (ref/cast text/T (u16-array/literal 55296)))']],
]

/** Exercises both option tags, null references, text limits and signed truncation. */
export const referenceOptions = referenceInputs.flatMap(([type, items]) => [
  '(variant (option/T ' + type + ') None)',
  ...items.map(expr => '(variant (option/T ' + type + ') Some ' + expr + ')'),
])

/** Exercises nullable fields in both positions and distinguishes absent pairs from null fields. */
export const nullablePairs = [
  '(pair/make (ref/null text/T) (ref/nullable "null"))',
  '(pair/make (ref/nullable (i31/from-i32 1073741824)) (ref/null i31/T))',
  '(new (pair/T (Nullable text/T) (Nullable i31/T)) (ref/nullable "") (ref/nullable (i31/from-i32 -1)))',
  '(pair/make (ref/null i31/T) (i64/literal "-9223372036854775808"))',
  '(pair/make false (ref/nullable (i31/from-i32 1073741823)))',
  '(pair/make (if true (trap) (ref/null text/T)) 42)',
  '(pair/make true (if true (trap) (ref/null i31/T)))',
  '(variant (option/T (pair/T (Nullable text/T) (Nullable i31/T))) None)',
  '(variant (option/T (pair/T (Nullable text/T) (Nullable i31/T))) Some (pair/make (ref/null text/T) (ref/null i31/T)))',
  ...[126, 127, 128].flatMap(n => [
    '(pair/make (ref/nullable "' + 'x'.repeat(n) + '🌱") (ref/null text/T))',
    '(variant (option/T (pair/T bool/T (Nullable text/T))) Some (pair/make true (ref/nullable "' + 'y'.repeat(n) + '🌱")))',
  ]),
]

/** Checks both result tags with null references, signed boundaries and clipped text. */
export const nullableResults = [
  '(variant (result/T (Nullable text/T) i32/T) Ok (ref/null text/T))',
  '(variant (result/T i32/T (Nullable text/T)) Err (ref/nullable "null"))',
  '(variant (result/T (Nullable i31/T) (Nullable text/T)) Ok (ref/nullable (i31/from-i32 1073741824)))',
  '(variant (result/T (Nullable text/T) (Nullable i31/T)) Err (ref/null i31/T))',
  '(variant (result/T (Nullable i31/T) i64/T) Err (i64/literal "-9223372036854775808"))',
  '(variant (result/T bool/T (Nullable text/T)) Ok false)',
  '(result/map (variant (result/T i32/T text/T) Ok 1) (lambda [(n i32/T)] (ref/nullable (i31/from-i32 n))))',
  '(result/map-error (variant (result/T text/T i32/T) Err 1) (lambda [(n i32/T)] (ref/null text/T)))',
  ...referenceInputs.slice(1).flatMap(([type, inputs]) => inputs.flatMap(value => [
    `(variant (result/T ${type} bool/T) Ok ${value})`,
    `(variant (result/T unit/T ${type}) Err ${value})`,
  ])),
]

const numericInputs = [
  ['i64/T', ['(i64/literal "-9223372036854775808")', '(i64/literal "9223372036854775807")']],
  ['f32/T', ['(f32/literal "0.1")', '(f32/from-bits 1)', '(f32/from-bits -2147483648)', '(f32/from-bits -1)']],
  ['f64/T', ['(f64/literal 1e-7)', '(f64/literal -0.0)', '(f64/from-bits 2146435072 0)', '(f64/from-bits 0 1)']],
]

/** Exercises both list and text limits through the standard generic constructors. */
export function listExpressions() {
  return ['((list/empty i32/T))', '((list/empty text/T))', '(list/prepend -1 (list/empty))',
    '((list/empty bool/T))', '((list/empty unit/T))', '(list/of-array (array/literal bool/T false true false))',
    ...[...numericInputs, ...referenceInputs].flatMap(([element, inputs]) => [0, 16, 17].map(length => {
      const values = Array.from({length}, (_, i) => inputs[i % inputs.length])
      return '(list/of-array (array/literal ' + element + ' ' + values.join(' ') + '))'
    })),
    ...['false', '()'].flatMap(value => [1, 15, 16, 17, 5000].map(n =>
      '(list/of-array (array/repeat ' + value + ' ' + n + '))')),
    '(list/of-array (array/literal i32/T -2147483648 0 2147483647))',
    '(list/of-array (array/literal text/T "" "…" (ref/cast text/T (u16-array/literal 55296 34 92))))',
    ...[15, 16, 17, 5000].map(n => '(list/of-array (array/repeat 7 ' + n + '))'),
    ...[126, 127, 128].map(n => '(list/prepend "' + 'x'.repeat(n) + '🌱" (list/empty))'),
    '(list/of-array (array/repeat "π" 17))', '(if true (trap) ((list/empty i32/T)))']
}

/** Builds the array and vector cases shared by the one-shot and resident evaluators. */
export function sequenceExpressions() {
  const expressions = []
  for (const type of ['array', 'immutable-array']) {
    for (const [element, inputs] of [
      ['unit/T', ['()']],
      ...referenceInputs,
      ['i32/T', [-2147483648, -1, 0, 2147483647]],
      ...numericInputs,
      ['bool/T', ['true', 'false']],
      ['text/T', ['""', '"π🌱"', '"a\\nb"', '"' + 'x'.repeat(127) + '🌱"', '"' + 'x'.repeat(126) + '🌱"',
        '(ref/cast text/T (u16-array/literal 0 34 92 55296 97 56320))']],
    ]) {
      const start = '(' + type + '/literal ' + element
      for (const length of [0, 16, 17]) {
        const values = Array.from({length}, (_, i) => inputs[i % inputs.length])
        expressions.push(start + ' ' + values.join(' ') + ')')
      }
      expressions.push('(if true (trap) ' + start + '))')
    }
  }
  for (const type of ['byte-array', 'immutable-byte-array', 'u16-array', 'immutable-u16-array']) {
    for (const length of [0, 16, 17, 40]) {
      const values = Array.from({length}, (_, i) => [0, 10, 128, 255, 511, 65535][i % 6])
      expressions.push('(' + type + '/literal ' + values.join(' ') + ')')
    }
    expressions.push('(if true (trap) (' + type + '/literal))')
  }
  expressions.push(
    '(v128/literal [255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254])',
    '(i32x4/splat 67305985)', '(f32x4/splat (f32/literal "-0.0"))', '(if true (trap) (i32x4/splat 1))',
    '(array/literal unit/T ' + '() '.repeat(16) + '(if true (trap) ()))',
  )
  return expressions
}

/** Exercises present and absent byte arrays around the shared item limit. */
export const byteOptions = ['byte-array', 'immutable-byte-array'].flatMap(type => [
  `(variant (option/T ${type}/T) None)`,
  ...[0, 15, 16, 40].map(n => {
    const data = Array.from({length: n}, (_, i) => [0, 128, 255, 511][i % 4])
    return `(variant (option/T ${type}/T) Some (${type}/literal ${data.join(' ')}))`
  }),
  `(if true (trap) (variant (option/T ${type}/T) None))`,
])

/** Infers optional packed array types through a standard generic function. */
export const inferredByteOptions = ['byte-array', 'immutable-byte-array'].flatMap(type =>
  [0, 1].map(i => `(array/maybe-get (array/literal _ (${type}/literal 255)) ${i})`))

/** Exercises packed encoding results around the shared constructor limit. */
export const byteResults = [
  '(utf8/encode "")', '(utf8/encode "π🌱")', '(utf8/encode "123456789012345")',
  '(utf8/encode "1234567890123456")', '(utf8/encode (ref/cast text/T (u16-array/literal 97 55296)))',
  '(utf16/encode-bytes "π🌱" (variant utf16/Order Big))',
  '(utf16/encode-bytes "12345678" (variant utf16/Order Little))',
  '(utf16/encode-bytes (ref/cast text/T (u16-array/literal 56320)) (variant utf16/Order Little))',
  '(if true (trap) (utf8/encode ""))', '(utf8/encode "x")',
]

/** Exercises packed data on either side of a result. */
export const packedVariants = [
  '(variant (result/T text/T immutable-byte-array/T) Err (immutable-byte-array/literal 0 255))',
  '(variant (result/T byte-array/T immutable-byte-array/T) Ok (byte-array/literal 128))',
  '(variant (result/T byte-array/T (Nullable text/T)) Err (ref/null text/T))',
]

/** Exercises the shared map preview budget, sparse scans and independent text limits. */
export const mapExpressions = [
  '((map/create i32/T text/T))',
  '(let m ((map/create i32/T text/T)) (do (map/put m 2 "first") (map/put m 2 "λ🙂") m))',
  '(let m ((map/create i32/T i32/T)) (do (iter/for-each (iter/range 0 10) (lambda [x] (map/put m x (+ x 1)))) m))',
  '(let m ((map/create i32/T i32/T)) (do (iter/for-each (iter/range 0 100) (lambda [x] (map/put m x x))) ' +
    '(iter/for-each (iter/range 0 99) (lambda [x] (do (map/remove m x) ()))) m))',
  '(let m ((map/create text/T text/T)) (do (map/put m "' + 'x'.repeat(127) + '🌱" "' + 'a'.repeat(129) + '") m))',
  '(let m ((map/create text/T (Nullable text/T))) (do (map/put m "name" (ref/null text/T)) m))',
  '(let m ((map/create text/T f64/T)) (do (map/put m "λ" (f64/literal -0.0)) m))',
  '(let m ((map/create i32/T unit/T)) (do (map/put m 7 ()) m))',
  '(let m ((map/create i32/T i64/T)) (do (map/put m 1 (i64/literal "-9223372036854775808")) m))',
  '(if true (trap) ((map/create i32/T bool/T)))',
]

/** Exercises set membership, bucket limits and text truncation in both evaluators. */
export const setExpressions = [
  '((set/create i32/T))',
  '(let s ((set/create text/T)) (do (set/insert s "λ🙂") (set/insert s "λ🙂") s))',
  '(set/of-iter (iter/range 0 16))',
  '(set/of-iter (iter/range 0 17))',
  '(let s (set/of-iter (iter/range 0 100)) (do ' +
    '(iter/for-each (iter/range 0 99) (lambda [x] (do (set/remove s x) ()))) s))',
  '(let s ((set/create text/T)) (do (set/insert s "' + 'x'.repeat(127) + '🌱") s))',
  '(if true (trap) ((set/create i32/T)))',
]

/** Supplies the collection imports shared by the native snapshot checks. */
export const memberImports = ['std/bitset', 'std/digraph', 'std/radix-trie', 'std/iter']

/** Covers scan bounds, node identity and text limits in single-field snapshots. */
export const memberExpressions = [
  '(match (bitset/create 4096) ((Some b) (do (bitset/insert b 4095) b)) (_ (trap)))',
  '(match (bitset/create 4096) ((Some b) (do (bitset/insert b 2048) (bitset/insert b 2047) b)) (_ (trap)))',
  '(let g ((digraph/create i32/T)) (do (digraph/connect g 2 2) (digraph/connect g 2 1) (digraph/connect g 2 1) g))',
  '(let g ((digraph/create i32/T)) (do (iter/for-each (iter/range 0 65) ' +
    '(lambda [i] (do (digraph/add-node g (+ 64 (* 128 i))) ()))) g))',
  '(let g ((digraph/create text/T)) (do (digraph/add-node g "🌱") g))',
  '(radix-trie/create)',
  '(let t (radix-trie/create) (do (radix-trie/insert t "") (radix-trie/insert t "🙂") t))',
  '(let t (radix-trie/create) (do (radix-trie/insert t "' + 'x'.repeat(127) + '🌱") t))',
  '(radix-trie/of-iter (iter/map (iter/range 0 20) (lambda [i] (ref/cast text/T (u16-array/repeat 97 (+ i 1))))))',
  '(if true (trap) (radix-trie/create))',
]

/** Checks empty scans, clipping and recovery for nested member snapshots. */
export const nestedMembers = [
  '(array/literal _ ' + setExpressions[0] + ' ' + setExpressions[4] + ')',
  '(array/literal _ ' + memberExpressions[0] + ' ' + memberExpressions[1] + ')',
  '(ref/nullable ' + memberExpressions[3] + ')',
  '(array/literal _ ' + memberExpressions[5] + ' ' + memberExpressions[7] + ')',
  '(array/literal _ ' + setExpressions[2] + ')',
  '(array/literal _ '.repeat(16) + memberExpressions[2] + ')'.repeat(16),
  '(ref/null (digraph/T (array/T i32/T)))',
  '(ref/null radix-trie/T)',
  '(array/literal _ (ref/null bitset/T) (ref/nullable ' + memberExpressions[0] + '))',
  '(array/literal _ ' + setExpressions[6] + ')',
  '(ref/nullable ' + setExpressions[1] + ')',
  '(let g ((digraph/create (option/T i32/T))) (do (digraph/add-node g (variant _ Some 4)) g))',
]

/** Traps if either callback runs after the sorted array has been built. */
export const lockedSortedArray = '(let done (array/literal _ false) (let s (sorted-array/of-array-with (array/literal _ 2 3 4 1) ' +
    '(lambda [x] (if (array/get done 0) (trap) (i32/& x 1))) ' +
    '(lambda [a b] (if (array/get done 0) (trap) (order/compare b a)))) (do (array/set done 0 true) s)))'

/** Supplies the modules for collections that expose their members by position. */
export const indexedImports = ['std/line-index', 'std/bag', 'std/sorted-array', 'std/order']

/** Checks bounded reads, repeated occurrences and invisible sort keys. */
export const indexedExpressions = [
  '(line-index/create "🙂\\r\\na\\n")',
  '(line-index/create (ref/cast text/T (u16-array/repeat 10 100000)))',
  '((bag/empty i32/T))',
  '(bag/add (bag/add ((bag/empty i32/T)) 3) -1)',
  '(match (bag/maybe-put-count ((bag/empty i32/T)) 4 2147483647) ((Some b) b) ((None) (trap)))',
  '(bag/add ((bag/empty text/T)) "' + 'a'.repeat(129) + '")',
  lockedSortedArray,
  '(sorted-array/of-array (array/repeat 7 19) (lambda [x] x))',
  '(sorted-array/of-array-with (array/literal _ 2 1) (lambda [x] (lambda [] i32/T x)) ' +
    '(lambda [_ _] (variant order/T Equal)))',
  '(if true (trap) (line-index/create ""))',
]

/** Exercises logical lengths and shared budgets across different positional collections. */
export const nestedSequences = [
  '(vector/with-capacity 32 (array/literal _ 99))',
  '(let v (vector/with-capacity 32 (array/literal _ 99)) (do (vector/push v (array/literal _ 7)) v))',
  '(ref/null (vector/T i32/T))',
  '(array/literal _ (ref/null (vector/T i32/T)) (ref/nullable (vector/single 42)))',
  '(vector/single (vector/single "x"))',
  '(vector/single (i32x4/splat 1))',
  '(array/repeat (vector/of-iter (iter/range 0 14)) 2)',
  '(array/literal _ '.repeat(16) + '(vector/single 1)' + ')'.repeat(16),
  '(vector/single ' + indexedExpressions[0] + ')',
  '(array/literal _ ' + indexedExpressions[4] + ')',
  '(array/literal _ ' + lockedSortedArray + ')',
  '(sorted-array/of-array (array/literal _ (vector/single 9) (vector/single 4)) (lambda [v] (vector/get v 0)))',
  '(if true (trap) (vector/single (vector/single 1)))',
  '(ref/nullable (vector/single 7))',
]

/** Supplies the ordered collection modules for both evaluation modes. */
export const orderedImports = ['std/rb-tree', 'std/range-set', 'std/range-map', 'std/array', 'std/iter']

/** Exercises nullable fields, maximum occurrence counts and partially visible ranges. */
export const orderedExpressions = [
  '((rb-tree/empty i32/T text/T))',
  '(rb-tree/put ((rb-tree/empty i32/T (Nullable text/T))) 2 (ref/null text/T))',
  '(match (rb-tree/maybe-put-count ((rb-tree/empty i32/T text/T)) 1 "x" 2147483647) ((Some t) t) ((None) (trap)))',
  '(range-set/union (range-set/single 3 5) (range-set/single 1 3))',
  '(range-set/of-array (array/init 10 (lambda [i] (new range-set/Range (* 2 i) (+ 1 (* 2 i))))))',
  '(range-map/put ((range-map/empty i32/T text/T)) 1 4 "' + 'a'.repeat(129) + '")',
  ...[5, 6, 100].map(n => '(iter/fold (iter/range 0 ' + n + ') ((range-map/empty i32/T i32/T)) ' +
    '(lambda [m i] (range-map/put m (* 2 i) (+ 1 (* 2 i)) i)))'),
  '(if true (trap) ((range-set/empty i32/T)))',
]

/** Tests partial entries, nested collections and exact unvisited counts. */
export const nestedEntries = [
  '(let m ((map/create text/T (set/T i32/T))) (do (map/put m "k" (set/of-iter (iter/range 0 18))) m))',
  '(array/literal _ ' + mapExpressions[2] + ')',
  '(array/literal _ ' + mapExpressions[3] + ')',
  '(array/literal _ ' + orderedExpressions[2] + ')',
  '(array/literal _ ' + orderedExpressions[4] + ')',
  '(array/literal _ '.repeat(2) + orderedExpressions[7] + '))',
  '(range-map/put ((range-map/empty i32/T (array/T i32/T))) 1 2 (array/literal _ 7 8))',
  '(rb-tree/put ((rb-tree/empty i32/T (array/T i32/T))) 1 (array/literal _ 9))',
  '(ref/null (map/T text/T i32/T))',
  '(array/literal _ '.repeat(15) + mapExpressions[1] + ')'.repeat(15),
  '(if true (trap) (ref/null (range-set/T i32/T)))',
  '(ref/nullable ' + orderedExpressions[1] + ')',
]

/** Checks nested unsigned widths, SIMD byte order and the last visible lane. */
export const packedRows = [
  '(array/literal _ (byte-array/literal 0 255) (byte-array/literal 1))',
  '(immutable-array/literal _ (immutable-byte-array/literal 0 255))',
  '(array/literal _ (u16-array/literal 1 65535))',
  '(array/literal _ (immutable-u16-array/literal 256 32768))',
  '(array/literal _ (ref/null byte-array/T) (ref/nullable (byte-array/literal 42)))',
  '(ref/null immutable-u16-array/T)',
  '(ref/nullable (immutable-u16-array/literal 256 65535))',
  ...[15, 16].map(n => '(array/literal _ (byte-array/repeat 255 ' + n + '))'),
  '(array/literal _ (i32x4/splat 67305985))',
  '(array/repeat (i32x4/splat -1) 2)',
  '(pair/make (i32x4/splat 0) (array/literal _ 1 2))',
  '(list/prepend (u16-array/literal 1 2) (list/empty))',
  '(if true (trap) (array/literal v128/T))',
]

/** Alternates absent and present roots without confusing null with an empty collection. */
export const nullableRoots = [
  '(ref/null (array/T i32/T))',
  '(ref/nullable (array/literal i32/T))',
  '(ref/nullable (array/repeat 3 17))',
  '(ref/null (array/T i32/T))',
  '(ref/null (list/T i32/T))',
  '(ref/nullable (list/prepend 1 (list/empty)))',
  '(ref/null (pair/T i32/T text/T))',
  '(ref/nullable (pair/make 42 "null"))',
  '(ref/null (option/T (Nullable text/T)))',
  '(ref/nullable (variant (option/T (Nullable text/T)) Some (ref/null text/T)))',
  '(ref/null json/T)',
  '(ref/nullable (variant json/T Null))',
  '(ref/null line-index/Position)',
  '(ref/nullable (new line-index/Position 42 1))',
  '(ref/nullable (immutable-array/literal _ (ref/null (array/T i32/T))))',
  '(if true (trap) (ref/null json/T))',
  '(ref/null json/T)',
]

/** Keeps visible null references separate from omitted entries at every level. */
export const nullableTrees = [
  '(array/literal _ (ref/null (array/T i32/T)) (ref/nullable (array/literal _ 1 2)))',
  '(immutable-array/literal _ (ref/null json/T) (ref/nullable (variant json/T Null)))',
  '(array/literal _ (ref/null line-index/Position) (ref/nullable (new line-index/Position 3 4)))',
  '(pair/make (ref/null (array/T text/T)) (ref/nullable (array/literal _ "a")))',
  '(list/prepend (ref/null (pair/T text/T text/T)) (list/empty))',
  '(variant (result/T i32/T (Nullable (array/T i32/T))) Ok 42)',
  '(new shrink/Report (ref/null json/T) (ref/nullable (variant json/T Null)) false 0)',
  '(array/literal _ (ref/nullable (array/literal _ (ref/nullable (array/literal _ "x")))))',
  ...[16, 17].map(n => '(array/repeat (ref/null (array/T i32/T)) ' + n + ')'),
  '(let xs (array/repeat (variant json/T Null) 1) (let n (variant json/T Array xs) ' +
    '(do (array/set xs 0 n) (array/literal _ (ref/null json/T) (ref/nullable n)))))',
  '(if true (trap) (array/literal (Nullable line-index/Position)))',
]

/** Exercises list boundaries and pair fields under a shared recursive display budget. */
export const linkedExpressions = [
  '((list/empty (pair/T text/T i32/T)))',
  '(list/prepend (pair/make "one" 1) (list/empty))',
  '(list/of-array (array/repeat (pair/make "one" 1) 6))',
  '(array/repeat (pair/make "one" 1) 6)',
  ...[13, 14].map(n => '(pair/make (list/of-array (array/repeat 3 ' + n + ')) (pair/make "a" 2))'),
  '(pair/make (array/repeat 2 14) ((list/empty i32/T)))',
  '(pair/make (array/repeat 2 14) (list/prepend 1 (list/empty)))',
  '(list/of-array (array/repeat (list/of-array (array/repeat 7 14)) 2))',
  '(list/prepend (pair/make (ref/null text/T) "' + 'a'.repeat(127) + '🌱") (list/empty))',
  '(list/of-array (array/repeat (variant json/T Null) 10000))',
  '(variant (option/T (pair/T (list/T i32/T) text/T)) Some (pair/make (list/prepend 4 (list/empty)) "b"))',
  '(if true (trap) ((list/empty (pair/T text/T i32/T))))',
]

/** Exercises recursive values with both finite and cyclic input graphs. */
export const recursiveExpressions = [
  '(json/read "{\\"nums\\":[1,true,null]}")',
  '(json/read "{")',
  '(variant json/T Null)',
  '(reader/read-one "(a)")',
  '(let xs (array/repeat (new reader/Form 0 1 (variant reader/Value Null)) 1) ' +
    '(let n (new reader/Form 1 2 (variant reader/Value Group 40 xs)) (do (array/set xs 0 n) n)))',
  '(let xs (array/repeat (variant json/T Null) 1) ' +
    '(let n (variant json/T Array xs) (do (array/set xs 0 n) n)))',
  '(array/literal _ (variant json/T Bool true) (variant json/T Number "1"))',
  '(variant json/T Object (array/literal _ (new json/Member "key" (variant json/T String "' + 'x'.repeat(127) + '🌱"))))',
  '(variant json/T Array (array/repeat (variant json/T Null) 1000))',
  '(if true (trap) (variant json/T Null))',
]

/** Provides public record and enum declarations for the array renderer. */
export const aggregateImports = ['std/line-index', 'std/json', 'std/shrink', 'std/option']

/** Checks field order, constructor names, absent references and partial aggregates. */
export const aggregateExpressions = [
  '(array/repeat (new line-index/Position 2 3) 6)',
  '(array/repeat (array/repeat (new line-index/Position 2 3) 5) 2)',
  '(immutable-array/literal _ (variant json/WriteError InvalidNumber 7) (variant json/WriteError Cycle))',
  '(array/literal _ (new (shrink/Report (Nullable text/T)) (ref/null text/T) (ref/nullable "null") true 2))',
  '(array/literal _ (variant (option/T (Nullable text/T)) Some (ref/null text/T)) (variant _ None))',
  '(array/repeat (new shrink/Report 1 2 true 3) 4)',
  '(array/literal _ (variant (option/T text/T) Some "' + 'a'.repeat(127) + '🌱"))',
  '(array/literal _ ' + '(variant json/WriteError Cycle) '.repeat(15) + '(variant json/WriteError InvalidNumber 9))',
  '(array/literal line-index/Position)',
  '(if true (trap) (array/literal json/WriteError))',
]

/** Spends one shared budget across empty rows, scalar leaves and deeper siblings. */
export const treeExpressions = [
  '(array/literal _ (array/literal _ (array/literal _ true)))',
  '(array/repeat (array/repeat (array/repeat 1 9) 3) 3)',
  '(array/repeat (array/repeat (array/literal i32/T) 15) 2)',
  '(immutable-array/literal _ (array/literal _ (array/literal _ (ref/null text/T) (ref/nullable "λ"))))',
  '(array/literal _ (immutable-array/literal _ (array/literal _ "' + 'a'.repeat(127) + '🌱")))',
  '(array/literal _ (array/literal _ (array/literal _ (i64/literal "-9223372036854775808"))))',
  '(array/literal _ (array/literal _ (array/literal _ (f64/literal -0.0))))',
  '(array/literal _ (array/literal _ (array/literal _ (ref/null i31/T))))',
  ...[16, 17, 40].map(depth => '(array/literal _ '.repeat(depth) + 'true' + ')'.repeat(depth)),
  '(if true (trap) (array/literal (array/T (array/T i31/T))))',
]
