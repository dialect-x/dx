import {checkCallbackRecovery} from './callback-recovery.mjs'
import {foreignText} from './utf8.mjs'
import {checkIntegerData} from './integer-data.mjs'
import {checkScalarMemory} from './scalar-memory.mjs'
import {bulkFunctions, checkBulkMemory} from './bulk-memory.mjs'
import {boundContinuationWat} from './continuation-recovery.mjs'
import {checkReferenceArrayRecovery, checkReferenceFields, checkNestedArrays} from './reference-array-recovery.mjs'
import {checkTypedTables} from './table-recovery.mjs'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {checkGcRecovery, checkNumericRecords, checkNumericArrays, checkByteArrays, checkFunctionArrays, checkTypedArrays, checkArrayBoundary} from './gc-recovery.mjs'
import {checkAtomicEncodings, checkAtomicRecovery} from './atomic-recovery.mjs'
import {checkLaneEncodings, checkSimdRecovery} from './simd-recovery.mjs'
import {checkRecoveredWide} from './wide.mjs'

const client = `(import std/array)
(import std/result)
(import std/list)
(import std/option)
(import std/pair)
(import std/wasm)
(import/fn section "test" "section" [i32/T i32/T i32/T i32/T] unit/T)
(fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
(fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
(fn/private publish [(items (list/T wasm/Section))] unit/T
  (match items ((Empty) ())
    ((Link s rest) (do (section (get s id) (get s header-offset) (get s payload-offset) (get s length))
                       (publish rest)))))
(fn/private scan [(input byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/sections input)
    ((Ok items) (do (publish items) (pair/make 0 0)))
    ((Err e) (read-error e))))
(fn/private read-error [(e wasm/ReadError)] (pair/T i32/T i32/T)
  (match e
      ((UnexpectedEnd at) (pair/make 1 at)) ((InvalidMagic at) (pair/make 2 at))
      ((UnsupportedVersion at) (pair/make 3 at)) ((LengthTooLong at) (pair/make 4 at))
      ((LengthOverflow at) (pair/make 5 at)) ((PayloadOutOfBounds at) (pair/make 6 at))
      ((UnknownSection at) (pair/make 7 at)) ((SectionOutOfOrder at) (pair/make 8 at))))
(export/values "scan" scan)
(import/fn emit-unit "test" "unit" [i32/T] unit/T)
(import/fn emit-export "test" "entry" [i32/T i32/T] unit/T)
(fn/private send-name [(name text/T) (at i32/T)] unit/T
  (if (= at (text/code-unit-length name)) ()
    (do (emit-unit (text/code-unit-at name at)) (send-name name (+ at 1)))))
(fn/private send-exports [(xs (list/T wasm/Export))] unit/T
  (match xs ((Empty) ())
    ((Link e rest)
      (do (send-name (get e name) 0)
          (emit-export (match (get e kind) ((Function) 0) ((Table) 1) ((Memory) 2) ((Global) 3) ((Tag) 4)) (get e index))
          (send-exports rest)))))
(fn/private inspect [(input byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/exports input)
    ((Ok xs) (do (send-exports xs) (pair/make 0 0)))
    ((Err (Read e)) (read-error e))
    ((Err (InvalidNameUtf8 at)) (pair/make 9 at))
    ((Err (UnknownExportKind at)) (pair/make 10 at))
    ((Err (TrailingBytes at)) (pair/make 11 at))))
(export/values "inspect" inspect)
(fn/private send-debug-name [(value (result/T (option/T text/T) wasm/NameSectionError))] (pair/T i32/T i32/T)
  (match value
    ((Ok (Some n)) (do (send-name n 0) (pair/make 0 1)))
    ((Ok (None)) (pair/make 0 0))
    ((Err (UnsortedIndex at)) (pair/make 12 at))
    ((Err (Read e)) (read-error e))
    ((Err (InvalidUtf8 at)) (pair/make 9 at))
    ((Err (TrailingBytes at)) (pair/make 11 at))))
(import/fn feature "test" "feature" [i32/T] unit/T)
(fn/private target-features [(input byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/target-features input)
    ((Err (Metadata e)) (send-debug-name (variant _ Err e)))
    ((Err (UnsupportedPrefix at prefix)) (pair/make (+ 100 prefix) at))
    ((Ok entries)
      (do
        (array/for-each entries (lambda [entry]
          (match entry
            ((Used name) (do (send-name name 0) (feature 43)))
            ((Disallowed name) (do (send-name name 0) (feature 45))))))
        (pair/make 0 0)))))
(export/values "targetFeatures" target-features)
(fn rewriteFeatures [(input byte-array/T)] byte-array/T
  (match (wasm/target-features input)
    ((Ok entries) (match (wasm/encode-target-features entries) ((Ok bytes) bytes) (_ (trap))))
    (_ (trap))))
(fn badFeature [(name text/T)] i32/T
  (match (wasm/encode-target-features (array/literal wasm/TargetFeature (variant _ Disallowed name)))
    ((Err (InvalidText at)) at)
    (_ -1)))
(import/fn emit-field "test" "producerField" [] unit/T)
(import/fn emit-producer "test" "producer" [i32/T] unit/T)
(fn/private producers [(input byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/producers input)
    ((Err e) (send-debug-name (variant _ Err e)))
    ((Ok fields)
      (do
        (array/for-each fields (lambda [field]
          (do
            (send-name (get field name) 0)
            (emit-field)
            (array/for-each (get field values) (lambda [value]
              (do
                (send-name (get value name) 0)
                (send-name (get value version) 0)
                (emit-producer (text/code-unit-length (get value name)))))))))
        (pair/make 0 0)))))
(export/values "producers" producers)
(fn rewriteProducers [(input byte-array/T)] byte-array/T
  (match (wasm/producers input)
    ((Ok fields) (match (wasm/encode-producers fields) ((Ok bytes) bytes) (_ (trap))))
    (_ (trap))))
(fn byteCount [(data byte-array/T)] i32/T (byte-array/length data))
(fn byteAt [(data byte-array/T) (at i32/T)] i32/T (byte-array/get data at))
(fn badVersion [(version text/T)] i32/T
  (let/* [
    (values (array/literal _ (new wasm/Producer "tool" version)))
    (fields (array/literal _ (new wasm/ProducerField "sdk" values)))]
    (match (wasm/encode-producers fields)
      ((Err (InvalidText at)) at)
      (_ -1))))
(fn/private module-name [(input byte-array/T)] (pair/T i32/T i32/T) (send-debug-name (wasm/module-name input)))
(fn/private function-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/function-name input index)))
(export/values "moduleName" module-name)
(fn/private source-map-url [(input byte-array/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/source-map-url input)))
(export/values "sourceMapURL" source-map-url)
(export/values "functionName" function-name)
(fn/private memory-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/memory-name input index)))
(export/values "memoryName" memory-name)
(fn/private global-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/global-name input index)))
(export/values "globalName" global-name)
(fn/private tag-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/tag-name input index)))
(export/values "tagName" tag-name)
(fn/private table-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/table-name input index)))
(export/values "tableName" table-name)
(fn/private local-name [(input byte-array/T) (func i32/T) (local i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/local-name input func local)))
(export/values "localName" local-name)
(fn/private type-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/type-name input index)))
(export/values "typeName" type-name)
(fn/private field-name [(input byte-array/T) (owner i32/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/field-name input owner index)))
(export/values "fieldName" field-name)
(fn/private label-name [(input byte-array/T) (func i32/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/label-name input func index)))
(export/values "labelName" label-name)
(fn/private element-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/element-name input index)))
(export/values "elementName" element-name)
(fn/private data-name [(input byte-array/T) (index i32/T)] (pair/T i32/T i32/T)
  (send-debug-name (wasm/data-name input index)))
(export/values "dataName" data-name)
(import/fn emit-import "test" "import" [i32/T i32/T i32/T i32/T] unit/T)
(import/fn emit-limits "test" "limits" [i32/T i32/T i32/T i32/T i64/T i32/T i64/T i32/T] unit/T)
(fn/private send-limits [(n i32/T) (element i32/T) (limits wasm/Limits) (page i32/T)] unit/T
  (let maximum (get limits maximum)
    (emit-limits n element (match (get limits address) ((Address32) 32) ((Address64) 64))
      (if (get limits shared) 1 0) (get limits minimum)
      (match maximum ((None) 0) ((Some _) 1)) (option/value-or maximum (i64/from-i32 0)) page)))
(import/fn emit-ref "test" "ref" [i32/T i32/T i32/T] unit/T)
(fn/private send-ref [(ref wasm/RefType)] unit/T
  (let nullable (if (get ref nullable) 1 0)
    (match (get ref heap)
      ((Func) (emit-ref nullable 112 0))
      ((Extern) (emit-ref nullable 111 0))
      ((Any) (emit-ref nullable 110 0))
      ((Eq) (emit-ref nullable 109 0))
      ((I31) (emit-ref nullable 108 0))
      ((Struct) (emit-ref nullable 107 0))
      ((Array) (emit-ref nullable 106 0))
      ((Exn) (emit-ref nullable 105 0))
      ((Cont) (emit-ref nullable 104 0))
      ((None) (emit-ref nullable 113 0))
      ((NoExtern) (emit-ref nullable 114 0))
      ((NoFunc) (emit-ref nullable 115 0))
      ((NoExn) (emit-ref nullable 116 0))
      ((NoCont) (emit-ref nullable 117 0))
      ((TypeIndex index) (emit-ref nullable 0 index))
      ((Exact index) (emit-ref nullable 98 index)))))
(fn/private send-imports [(xs (list/T wasm/Import))] unit/T
  (match xs ((Empty) ())
    ((Link entry rest)
      (let module (get entry module)
        (let n (text/code-unit-length module)
          (do (send-name module 0) (send-name (get entry name) 0)
              (match (get entry descriptor)
                ((Function t) (emit-import n 0 t 0))
                ((ExactFunction t) (emit-import n 32 t 0))
                ((VectorGlobal mutable) (emit-import n 3 123 (if mutable 1 0)))
                ((Global t mutable) (emit-import n 3 (match t ((I32) 127) ((I64) 126) ((F32) 125) ((F64) 124))
                                                    (if mutable 1 0)))
                ((Memory memory) (send-limits n -1 (get memory limits) (option/value-or (get memory page-size-log2) -1)))
                ((Table ref limits) (do (send-ref ref) (send-limits n 0 limits -1)))
                ((ReferenceGlobal ref mutable) (do (send-ref ref) (emit-import n 3 0 (if mutable 1 0))))
                ((Tag t) (emit-import n 4 t 0)))
              (send-imports rest)))))))
(fn/private scan-imports [(input byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/imports input)
    ((Ok xs) (do (send-imports xs) (pair/make 0 0)))
    ((Err (Read e)) (read-error e))
    ((Err (InvalidNameUtf8 at)) (pair/make 9 at))
    ((Err (TrailingBytes at)) (pair/make 11 at))
    ((Err (UnsupportedDescriptor at)) (pair/make 12 at))
    ((Err (UnsupportedValueType at)) (pair/make 13 at))
    ((Err (InvalidMutability at)) (pair/make 14 at))
    ((Err (InvalidTagAttribute at)) (pair/make 15 at))
    ((Err (InvalidLimitsFlags at)) (pair/make 16 at))
    ((Err (InvalidPageSize at)) (pair/make 17 at))
    ((Err (NonemptyGroupName at)) (pair/make 18 at))))
(export/values "scanImports" scan-imports)
(import/fn emit-group "test" "group" [i32/T i32/T i32/T] unit/T)
(fn/private send-groups [(groups (list/T wasm/ImportGroup))] unit/T
  (match groups ((Empty) ())
    ((Link group rest)
      (do (match group
            ((Single entry) (do (send-name (get entry module) 0) (emit-group 0 1 -1)))
            ((Fields module fields) (do (send-name module 0) (emit-group 127 (list/length fields) -1)))
            ((Shared module desc names)
              (do (send-name module 0) (emit-group 126 (list/length names) (match desc ((Function index) index) (_ -1))))))
          (send-groups rest)))))
(fn scanGroups [(input byte-array/T)] bool/T
  (match (wasm/import-groups input) ((Ok groups) (do (send-groups groups) true)) ((Err _) false)))`

// Read offsets independently from known-valid compiler artifacts.
function knownSections(bytes) {
  assert.ok(WebAssembly.validate(bytes))
  const sections = []
  for (let i = 8; i < bytes.length;) {
    const header = i, id = bytes[i++]
    let length = 0, scale = 1, byte
    do {
      byte = bytes[i++]
      length += (byte & 127) * scale
      scale *= 128
    } while (byte >= 128)
    sections.push([id, header, i, length])
    i += length
  }
  return sections
}

function unsignedLeb(value) {
  const bytes = []
  while (value >= 128) {
    bytes.push((value & 127) | 128)
    value >>>= 7
  }
  return [...bytes, value]
}

function unsignedLeb64(value) {
  const out = []
  while (value >= 128n) {
    out.push(Number(value & 127n) | 128)
    value >>= 7n
  }
  return [...out, Number(value)]
}

function checkMemories(framed, importsOf) {
  function moduleWith(fields) {
    return Uint8Array.from(framed([1, 1, 109, 1, 120, 2, ...fields], 2))
  }
  const expected = {module: 'm', name: 'x', kind: 'memory'}
  for (const flags of [0, 1, 3]) {
    const shared = Boolean(flags & 2), maximum = flags & 1 ? 4 : null
    const bytes = moduleWith(maximum === null ? [flags, 2] : [flags, 2, maximum])
    const mod = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.imports(mod), [expected])
    const memory = new WebAssembly.Memory({initial: 2, ...(maximum === null ? {} : {maximum}), shared})
    new WebAssembly.Instance(mod, {m: {x: memory}})
    assert.deepEqual(importsOf(bytes, [0, 0]), [{...expected, address: 32, shared, minimum: 2n,
      maximum: maximum === null ? null : BigInt(maximum), page: null}])
  }
  const bytes64 = moduleWith([5, 1, 2])
  const module64 = new WebAssembly.Module(bytes64)
  new WebAssembly.Instance(module64, {m: {x: new WebAssembly.Memory({address: 'i64', initial: 1n, maximum: 2n})}})
  assert.throws(() => new WebAssembly.Instance(module64, {m: {x: new WebAssembly.Memory({initial: 1, maximum: 2})}}),
    WebAssembly.LinkError)
  assert.deepEqual(importsOf(bytes64, [0, 0]), [{...expected, address: 64, shared: false,
    minimum: 1n, maximum: 2n, page: null}])

  const mixed = framed([2, 1, 109, 1, 120, 2, 9, 2, 4, 16, 0, 0, 0, 1], 2)
  assert.deepEqual(importsOf(mixed, [0, 0]), [
    {...expected, address: 32, shared: false, minimum: 2n, maximum: 4n, page: 16},
    {module: '', name: '', kind: 'function', typeIndex: 1},
  ])
  for (let flags = 0; flags < 16; flags++) {
    const address = flags & 4 ? 64 : 32
    const minimum = address === 64 ? 0xFEDCBA9876543210n : 0x87654321n
    const maximum = flags & 1 ? (1n << 64n) - 1n : null
    const page = flags & 8 ? ((flags & 1) ? 64 : 0) : null
    const bytes = moduleWith([flags, ...unsignedLeb64(minimum),
      ...(maximum === null ? [] : unsignedLeb64(maximum)), ...(page === null ? [] : [page])])
    assert.deepEqual(importsOf(bytes, [0, 0]), [{...expected, address, shared: Boolean(flags & 2),
      minimum, maximum, page}])
  }
  // A following custom section begins exactly at the bound on every failed read.
  const nine = Array(9).fill(128)
  const errors = [
    [[], 1, 16], [[16], 16, 16], [[128], 16, 16], [[0], 1, 17],
    [[4, ...nine], 1, 26], [[4, ...nine, 2], 5, 26], [[4, ...nine, 128], 4, 26],
    [[5, 0], 1, 18], [[1, 0, ...nine, 2], 5, 27], [[8, 0], 1, 18],
    [[8, 0, 65], 17, 18], [[8, 0, 255, 255, 255, 255, 15], 17, 18],
    [[8, 0, 128, 128, 128, 128, 16], 5, 22],
  ]
  for (const [fields, code, at] of errors) assert.deepEqual(importsOf(moduleWith(fields), [code, at]), [])
  assert.deepEqual(importsOf(moduleWith([1, ...nine, 0, 0]), [0, 0]),
    [{...expected, address: 32, shared: false, minimum: 0n, maximum: 0n, page: null}])
}

function checkCompactImports(header, framed, importsOf, groupsOf) {
  const name = s => {
    const encoded = new TextEncoder().encode(s)
    return [...unsignedLeb(encoded.length), ...encoded]
  }
  const single = (m, n, d) => [...name(m), ...name(n), ...d]
  const fields = (m, pairs) => [...name(m), 0, 127, ...unsignedLeb(pairs.length),
    ...pairs.flatMap(([n, d]) => [...name(n), ...d])]
  const shared = (m, d, names) => [...name(m), 0, 126, ...d, ...unsignedLeb(names.length), ...names.flatMap(name)]
  const simple = [single('a', 'one', [0, 0]), single('宿', '', [0, 0]), single('宿', 'g', [3, 127, 1]),
    single('z', '🙂', [0, 0]), single('z', '🙂', [0, 0]), single('a', 'one', [0, 0])]
  const compact = [simple[0], fields('宿', [['', [0, 0]], ['g', [3, 127, 1]]]), fields('empty', []),
    shared('z', [0, 0], ['🙂', '🙂']), shared('also empty', [0, 1], []), simple.at(-1)]
  const typeSection = [1, 7, 2, 96, 0, 0, 96, 0, 0]
  function moduleWith(entries) {
    return Uint8Array.from([...header, ...typeSection, ...framed([entries.length, ...entries.flat()], 2).slice(8)])
  }
  const plain = moduleWith(simple), grouped = moduleWith(compact)
  const rows = importsOf(grouped, [0, 0])
  assert.deepEqual(rows, importsOf(plain, [0, 0]))
  assert.deepEqual(rows.map(({module, name, kind}) => ({module, name, kind})),
    WebAssembly.Module.imports(new WebAssembly.Module(plain)))
  assert.deepEqual(groupsOf(grouped), [
    ['a', 0, 1, -1], ['宿', 127, 2, -1], ['empty', 127, 0, -1],
    ['z', 126, 2, 0], ['also empty', 126, 0, 1], ['a', 0, 1, -1],
  ])
  assert.deepEqual(groupsOf(header), [])
  for (const [payload, code, at] of [
    [[1, 0, 1, 65, 127, 0], 18, 12], [[1, 0, 1, 65, 126, 0, 0, 0], 18, 12],
    [[1, 0, 0, 127, 128], 1, 15], [[1, 0, 0, 126], 1, 14],
    [[1, 0, 0, 126, 0, 128], 1, 16], [[1, 0, 0, 126, 0, 0, 128], 1, 17],
    [[1, 0, 0, 127, 1, 0], 1, 16], [[1, 0, 0, 127, 1, 0, 126], 12, 16],
    [[1, 0, 0, 126, 127], 12, 14], [[1, 0, 0, 255, 0], 12, 13],
    [[1, 0, 0, 127, 1, 1, 255], 9, 16], [[1, 0, 0, 126, 0, 0, 1, 1, 255], 9, 18],
    [[1, 0, 0, 127, 0, 7], 11, 15], [[2, 0, 0, 127, 0], 1, 15],
    [[1, 0, 0, 127, 255, 255, 255, 255, 15], 1, 19],
  ]) assert.deepEqual(importsOf(framed(payload, 2), [code, at]), [])
  const n = 12000
  const big = framed([1, ...shared('x', [0, 0], Array.from({length: n}, (_, i) => String(i)))], 2)
  const expanded = importsOf(big, [0, 0])
  assert.equal(expanded.length, n)
  expanded.forEach((entry, i) => assert.equal(entry.name, String(i)))
}

function checkReferenceTypes(header, framed, importsOf) {
  function table(type, status = [0, 0]) {
    return importsOf(framed([1, 0, 0, 1, ...type, 0, 0], 2), status)[0]?.element
  }
  for (let code = 104; code <= 117; code++) {
    assert.deepEqual(table([code]), {nullable: true, code})
    for (const prefix of [99, 100]) {
      const expected = {nullable: prefix === 99, code}
      assert.deepEqual(table([prefix, code]), expected)
      assert.deepEqual(table([prefix, code + 128, 255, 255, 255, 127]), expected)
      const global = importsOf(framed([1, 0, 0, 3, prefix, code, 1], 2), [0, 0])[0]
      assert.deepEqual(global, {module: '', name: '', kind: 'global', type: expected, mutable: true})
    }
  }
  for (const [bytes, index] of [
    [[0], 0], [[63], 63], [[192, 0], 64], [[255, 0], 127], [[128, 1], 128],
    [[128, 128, 128, 128, 8], 0x80000000], [[255, 255, 255, 255, 15], 0xffffffff],
  ]) assert.deepEqual(table([100, ...bytes]), {nullable: false, code: 0, index})
  // The fifth signed group contributes four index bits plus the sign bit.
  for (let last = 0; last <= 255; last++) {
    const type = [99, 128, 128, 128, 128, last]
    if (last < 16) assert.deepEqual(table(type), {nullable: true, code: 0, index: last * 2 ** 28})
    else {
      const expected = last >= 128 ? [4, 19] : last >= 112 ? [13, 15] : [5, 19]
      assert.deepEqual(importsOf(framed([1, 0, 0, 1, ...type], 2), expected), [])
    }
  }
  assert.deepEqual(table([99, 98, 255, 255, 255, 255, 15]), {nullable: true, code: 98, index: 0xffffffff})
  for (const [bytes, status] of [
    [[98], [13, 14]], [[99], [1, 15]], [[100, 128], [1, 16]], [[99, 127], [13, 15]],
    [[99, 128, 128, 128, 128, 112], [13, 15]], // -2^32, distinct from type index zero
    [[99, 128, 128, 128, 128, 16], [5, 19]], [[99, 128, 128, 128, 128, 111], [5, 19]],
    [[99, 128, 128, 128, 128, 128], [4, 19]], [[99, 98], [1, 16]],
    [[100, 98, 128, 128, 128, 128, 16], [5, 20]],
  ]) assert.deepEqual(importsOf(framed([1, 0, 0, 1, ...bytes], 2), status), [])
  assert.deepEqual(importsOf(framed([1, 0, 0, 3, 99, 128, 1, 2], 2), [14, 17]), [])

  assert.deepEqual(importsOf(framed([1, 0, 0, 32, 255, 255, 255, 255, 15], 2), [0, 0]),
    [{module: '', name: '', kind: 'exact-function', typeIndex: 0xffffffff}])
  assert.deepEqual(importsOf(framed([1, 0, 0, 32, 128], 2), [1, 15]), [])
  assert.deepEqual(importsOf(framed([1, 0, 0, 3, 123, 255], 2), [14, 15]), [])
  const section = (id, bytes) => [id, bytes.length, ...bytes]
  const vectorProvider = Uint8Array.from([...header, ...section(6, [1, 123, 1, 253, 12, ...Array(16).fill(0), 11]),
    ...section(7, [1, 1, 118, 3, 0])])
  const vectorConsumer = Uint8Array.from(framed([1, 1, 109, 1, 118, 3, 123, 1], 2))
  new WebAssembly.Instance(new WebAssembly.Module(vectorConsumer), {
    m: new WebAssembly.Instance(new WebAssembly.Module(vectorProvider)).exports,
  })
  assert.deepEqual(importsOf(vectorConsumer, [0, 0]), [{module: 'm', name: 'v', kind: 'global', type: 123, mutable: true}])
  const types = section(1, [1, 95, 0]) // type 0 is an empty struct
  const provider = Uint8Array.from([...header, ...types, ...section(4, [1, 99, 0, 0, 1]),
    ...section(6, [1, 100, 0, 0, 251, 0, 0, 11]), ...section(7, [2, 1, 116, 1, 0, 1, 103, 3, 0])])
  const consumer = Uint8Array.from([...header, ...types, ...section(2,
    [2, 1, 109, 1, 116, 1, 99, 0, 0, 1, 1, 109, 1, 103, 3, 100, 0, 0])])
  const m = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
  new WebAssembly.Instance(new WebAssembly.Module(consumer), {m})
  assert.deepEqual(importsOf(consumer, [0, 0]), [
    {module: 'm', name: 't', kind: 'table', element: {nullable: true, code: 0, index: 0},
      address: 32, shared: false, minimum: 1n, maximum: null},
    {module: 'm', name: 'g', kind: 'global', type: {nullable: false, code: 0, index: 0}, mutable: false},
  ])
}

function checkActiveData(moduleBinaries) {
  const literal = '(data heap 16 [0 127 255]) (memory heap 1)'
  for (const bytes of moduleBinaries(literal)) {
    const [, , offset, length] = knownSections(bytes).find(([id]) => id === 11)
    assert.deepEqual(Array.from(bytes.subarray(offset, offset + length)), [1, 0, 65, 16, 11, 3, 0, 127, 255])
  }
  const source = `
    (data heap 16 [0 127 255]) (data heap 17 [42 43]) (data heap 65536 [])
    (global (mut observed) i32/T -1)
    (fn boot [] unit/T (global/set observed (+ (memory/load-byte heap 17) (text/code-unit-length "Dx🙂"))))
    (start boot)
    (export "observed" (global observed)) (export "bytes" (memory heap))
    (fn text-check [] i32/T (text/code-unit-at "Ω" 0))`
  for (const imported of [false, true]) {
    const declaration = imported ? '(import/memory heap "host" "bytes" 1)' : '(memory heap 1)'
    for (const bytes of moduleBinaries(source + declaration)) {
      const memory = new WebAssembly.Memory({initial: 1})
      new Uint8Array(memory.buffer).fill(99)
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {host: {bytes: memory}}).exports
      const view = new Uint8Array(api.bytes.buffer)
      assert.deepEqual(Array.from(view.slice(16, 19)), [0, 42, 43])
      assert.equal(view[15], imported ? 99 : 0)
      assert.equal(api.observed.value, 46)
      assert.equal(api['text-check'](), 937)
    }
  }
  for (const segment of ['65535 [1 2]', '65537 []', '4294967295 []']) {
    const source = `(import/memory heap "host" "bytes" 1) (data heap ${segment})`
    for (const bytes of moduleBinaries(source)) {
      const module = new WebAssembly.Module(bytes)
      assert.throws(() => new WebAssembly.Instance(module, {host: {bytes: new WebAssembly.Memory({initial: 1})}}),
        WebAssembly.RuntimeError)
    }
  }
}

function checkDefinedMemories(moduleBinaries) {
  for (const [limits, descriptor, initial] of [
    ['0', [0, 0], 0], ['1 3', [1, 1, 3], 1],
    ['128', [0, 128, 1], 128], ['0 65536', [1, 0, 128, 128, 4], 0],
    ['65536 65536', [1, 128, 128, 4, 128, 128, 4], 65536],
  ]) {
    const source = `(fn pages [] i32/T (memory/size heap)) (memory heap ${limits})`
    for (const bytes of moduleBinaries(source)) {
      const parts = new Map(knownSections(bytes).map(([id, , start, length]) =>
        [id, Array.from(bytes.subarray(start, start + length))]))
      assert.deepEqual(parts.get(5), [1, ...descriptor])
      // A single body with zero locals, memory.size 0 and end.
      assert.deepEqual(parts.get(10), [1, 4, 0, 0x3f, 0, 0x0b])
      if (initial < 65536) {
        const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
        assert.equal(api.pages(), initial)
      }
    }
  }
  for (const [limits, descriptor] of [['0', [0, 0]], ['1 3', [1, 1, 3]], ['128 65536', [1, 128, 1, 128, 128, 4]]]) {
    for (const bytes of moduleBinaries(`(import/memory heap "m" "x" ${limits})`)) {
      const sections = knownSections(bytes)
      assert.ok(!sections.some(([id]) => id === 5))
      const [, , start, length] = sections.find(([id]) => id === 2)
      assert.deepEqual(Array.from(bytes.subarray(start, start + length)), [1, 1, 109, 1, 120, 2, ...descriptor])
    }
  }
  const imported = `(import storage) (export "alias" (memory storage/heap))
    (import/global index "env" "index" i32/T)
    (import/fn get-increment "env" "increment" [] i32/T)
    (fn read [] i32/T (memory/load-byte storage/heap (global/get index)))
    (fn update [] unit/T (memory/store-byte storage/heap (global/get index) (+ (read) (get-increment))))
    (fn grow [] i32/T (memory/grow storage/heap 1))`
  for (const bytes of moduleBinaries(imported, new Map([['storage', '(import/memory heap "共有" "bytes🙂" 1 3)']]))) {
    const mod = new WebAssembly.Module(bytes)
    const host = memory => ({'共有': {'bytes🙂': memory}, env: {index: 17, increment: () => 5}})
    for (const limits of [{initial: 0, maximum: 3}, {initial: 1, maximum: 4}, {initial: 1}]) {
      assert.throws(() => new WebAssembly.Instance(mod, host(new WebAssembly.Memory(limits))), WebAssembly.LinkError)
    }
    const memory = new WebAssembly.Memory({initial: 1, maximum: 2})
    new Uint8Array(memory.buffer)[17] = 37
    const api = new WebAssembly.Instance(mod, host(memory)).exports
    assert.equal(api.alias, memory)
    assert.equal(api.read(), 37)
    api.update()
    assert.equal(api.grow(), 1)
    assert.equal(memory.buffer.byteLength, 131072)
    assert.equal(new Uint8Array(memory.buffer)[17], 42)
    assert.equal(api.grow(), -1)
  }
  for (const bytes of moduleBinaries('(export "unbounded" (memory m)) (import/memory m "" "" 0)')) {
    const memory = new WebAssembly.Memory({initial: 0})
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes), {'': {'': memory}}).exports.unbounded, memory)
  }
  const hostMemory = `
    (export "共有🙂" (memory heap))
    (fn read [(p i32/T)] i32/T (memory/load-i32 heap p))
    (fn put [(p i32/T) (v i32/T)] unit/T (memory/store-i32 heap p v))
    (fn pages [] i32/T (memory/size heap))
    (export "alias" (memory heap))
    (memory heap 1 2)`
  for (const bytes of moduleBinaries(hostMemory)) {
    const module = new WebAssembly.Module(bytes)
    assert.deepEqual(WebAssembly.Module.exports(module).filter(e => e.kind === 'memory').map(e => e.name).sort(),
      ['alias', '共有🙂'])
    const api = new WebAssembly.Instance(module).exports
    const memory = api['共有🙂']
    assert.ok(memory instanceof WebAssembly.Memory)
    assert.equal(memory, api.alias)
    new DataView(memory.buffer).setInt32(1, -12345678, true)
    assert.equal(api.read(1), -12345678)
    assert.equal(memory.grow(1), 1)
    assert.equal(api.pages(), 2)
    api.put(65537, 0x12345678)
    assert.equal(new DataView(api.alias.buffer).getInt32(65537, true), 0x12345678)
  }
  const memoryLibrary = new Map([['storage', '(memory heap 0 1)']])
  for (const bytes of moduleBinaries('(import storage) (export "bytes" (memory storage/heap))', memoryLibrary)) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual(Object.keys(api), ['bytes'])
    assert.equal(api.bytes.buffer.byteLength, 0)
  }
  for (const bytes of moduleBinaries('(memory heap 1)' + bulkFunctions)) {
    const [, , offset, length] = knownSections(bytes).find(([id]) => id === 10)
    assert.deepEqual(Array.from(bytes.subarray(offset, offset + length)), [
      2, 14, 0, 0x20, 0, 0x20, 1, 0x20, 2, 0xfc, 10, 0, 0, 0x41, 0, 0x0b,
      13, 0, 0x20, 0, 0x20, 1, 0x20, 2, 0xfc, 11, 0, 0x41, 0, 0x0b,
    ])
  }
  const byteFunctions = `
    (fn read [(p i32/T)] i32/T (memory/load-byte heap p))
    (fn put [(p i32/T) (v i32/T)] unit/T (memory/store-byte heap p v))`
  const wordFunctions = `
    (fn read32 [(p i32/T)] i32/T (memory/load-i32 heap p))
    (fn put32 [(p i32/T) (v i32/T)] unit/T (memory/store-i32 heap p v))`
  const wideFunctions = `
    (fn read64 [(p i32/T)] i64/T (memory/load-i64 heap p))
    (fn put64 [(p i32/T) (v i64/T)] unit/T (memory/store-i64 heap p v))`
  const floatFunctions = type => `
    (fn get-${type} [(p i32/T)] ${type}/T (memory/load-${type} heap p))
    (fn put-${type} [(p i32/T) (value ${type}/T)] unit/T (memory/store-${type} heap p value))`
  for (const [functions, load, store, alignment] of [
    [byteFunctions, 0x2d, 0x3a, 0], [wordFunctions, 0x28, 0x36, 2], [wideFunctions, 0x29, 0x37, 3],
    [floatFunctions('f32'), 0x2a, 0x38, 2], [floatFunctions('f64'), 0x2b, 0x39, 3],
  ]) {
    for (const bytes of moduleBinaries('(memory heap 1)' + functions)) {
      const [, , start, length] = knownSections(bytes).find(([id]) => id === 10)
      assert.deepEqual(Array.from(bytes.subarray(start, start + length)), [
        2, 7, 0, 0x20, 0, load, alignment, 0, 0x0b,
        11, 0, 0x20, 0, 0x20, 1, store, alignment, 0, 0x41, 0, 0x0b,
      ])
    }
  }
  for (const bytes of moduleBinaries('(memory heap 1)' + wordFunctions + byteFunctions)) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const octets = [0x67, 0x45, 0x23, 0x81]
    const signed = 0x81234567 | 0
    for (const address of [1, 2, 3, 65532]) {
      assert.equal(api.put32(address, signed), 0)
      assert.deepEqual(octets.map((_, i) => api.read(address + i)), octets)
      api.put(address + 3, 0x01)
      assert.equal(api.read32(address), 0x01234567)
    }
    api.put32(65532, signed)
    for (const address of [65533, 65534, 65535, -1]) {
      assert.throws(() => api.read32(address), WebAssembly.RuntimeError)
      assert.throws(() => api.put32(address, 0), WebAssembly.RuntimeError)
      assert.equal(api.read32(65532), signed)
      assert.equal(api.read(0), 0)
    }
  }
  for (const [type, width, bits] of [
    ['f32', 4, [0n, 0x80000000n, 1n, 0x7f800000n, 0xff800000n, 0x7fc12345n, 0xff812345n]],
    ['f64', 8, [0n, 0x8000000000000000n, 1n, 0x7ff0000000000000n,
      0xfff0000000000000n, 0x7ff8123456789abcn, 0xfff0123456789abcn]],
  ]) {
    const source = '(memory heap 1)' + byteFunctions + wordFunctions + wideFunctions + floatFunctions(type) + `
      (fn copy [(dest i32/T) (src i32/T)] unit/T (put-${type} dest (get-${type} src)))`
    for (const bytes of moduleBinaries(source)) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      const last = 65536 - width
      for (const raw of bits) {
        if (width === 4) api.put32(1, Number(raw))
        else api.put64(1, raw)
        api.copy(last, 1)
        const returned = width === 4 ? BigInt(api.read32(last)) : api.read64(last)
        assert.equal(BigInt.asUintN(width * 8, returned), raw)
        for (let i = 0; i < width; i++) {
          assert.equal(api.read(last + i), Number((raw >> BigInt(i * 8)) & 255n))
        }
      }
      const before = Array.from({length: width}, (_, i) => api.read(last + i))
      assert.throws(() => api.copy(last + 1, 1), WebAssembly.RuntimeError)
      assert.throws(() => api.copy(1, last + 1), WebAssembly.RuntimeError)
      assert.deepEqual(Array.from({length: width}, (_, i) => api.read(last + i)), before)
      api.copy(3, last)
      assert.deepEqual(Array.from({length: width}, (_, i) => api.read(3 + i)), before)
    }
  }
  const wideAccess = '(memory heap 1)' + wideFunctions + wordFunctions + byteFunctions + `
    (fn stop-read [] bool/T (memory/load-i64 heap (return true)))
    (fn stop-store [] i32/T (memory/store-i64 heap 1 (return 7)))`
  for (const bytes of moduleBinaries(wideAccess)) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const octets = [0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0x81]
    const signed = BigInt.asIntN(64, 0x8123456789abcdefn)
    for (const address of [1, 7, 65528]) {
      assert.equal(api.put64(address, signed), 0)
      assert.deepEqual(octets.map((_, i) => api.read(address + i)), octets)
      assert.equal(api.read64(address), signed)
      api.put32(address, 0x76543210)
      api.put32(address + 4, 0x7fffffff)
      assert.equal(api.read64(address), 0x7fffffff76543210n)
    }
    api.put64(65528, signed)
    for (let address = 65529; address <= 65536; address++) {
      assert.throws(() => api.read64(address), WebAssembly.RuntimeError)
      assert.throws(() => api.put64(address, 0n), WebAssembly.RuntimeError)
      assert.deepEqual(octets.map((_, i) => api.read(65528 + i)), octets)
    }
    api.put64(1, -1n)
    assert.equal(api['stop-read'](), 1)
    assert.equal(api['stop-store'](), 7)
    assert.equal(api.read64(1), -1n)
  }
  const byteAccess = '(memory heap 1 2)' + byteFunctions + `
    (global (mut trace) i32/T 0)
    (fn events [] i32/T (global/get trace))
    (fn/private mark [(digit i32/T) (val i32/T)] i32/T
      (do (global/set trace (+ (* (events) 10) digit)) val))
    (fn ordered [(p i32/T)] unit/T (memory/store-byte heap (mark 1 p) (mark 2 511)))
    (fn stop-address [] i32/T (memory/store-byte heap (return 42) (mark 3 0)))
    (fn stop-value [] i32/T (memory/store-byte heap (mark 4 0) (return 7)))
    (fn stop-read [] bool/T (memory/load-byte heap (return true)))
    (fn grow [] i32/T (memory/grow heap 1))`
  for (const bytes of moduleBinaries(byteAccess)) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.read(65535), 0)
    assert.equal(api.ordered(65535), 0)
    assert.equal(api.read(65535), 255)
    assert.equal(api.events(), 12)
    api.put(0, -128)
    assert.equal(api.read(0), 128)
    assert.equal(api['stop-address'](), 42)
    assert.equal(api['stop-value'](), 7)
    assert.equal(api['stop-read'](), 1)
    assert.equal(api.events(), 124)
    assert.equal(api.read(0), 128)
    assert.throws(() => api.read(-1), WebAssembly.RuntimeError)
    assert.throws(() => api.read(65536), WebAssembly.RuntimeError)
    assert.throws(() => api.ordered(65536), WebAssembly.RuntimeError)
    assert.equal(api.events(), 12412)
    assert.equal(api.grow(), 1)
    assert.equal(api.read(65535), 255)
    assert.equal(api.read(65536), 0)
  }
  const growOnly = '(memory heap 0 1) (fn grow [(n i32/T)] i32/T (memory/grow heap n))'
  for (const bytes of moduleBinaries(growOnly)) {
    const [, , start, length] = knownSections(bytes).find(([id]) => id === 10)
    assert.deepEqual(Array.from(bytes.subarray(start, start + length)), [1, 6, 0, 0x20, 0, 0x40, 0, 0x0b])
  }
  const growth = `(memory heap 1 3)
    (global (mut calls) i32/T 0)
    (fn count [] i32/T (global/get calls))
    (fn pages [] i32/T (memory/size heap))
    (fn grow [(n i32/T)] i32/T (memory/grow heap (do (global/set calls (+ (global/get calls) 1)) n)))
    (fn maybe-grow [(stop bool/T)] i32/T (memory/grow heap (if stop (return 42) 1)))
    (fn quit [] bool/T (memory/grow heap (return true)))
    (fn breakGrow [] i32/T (do (while true (memory/grow heap (break))) (memory/size heap)))`
  for (const bytes of moduleBinaries(growth)) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.quit(), 1)
    assert.equal(api.breakGrow(), 1)
    assert.equal(api['maybe-grow'](1), 42)
    assert.equal(api.pages(), 1)
    assert.equal(api['maybe-grow'](0), 1)
    for (const [delta, previous, current] of [[0, 2, 2], [1, 2, 3], [1, -1, 3], [-1, -1, 3], [0, 3, 3]]) {
      assert.equal(api.grow(delta), previous)
      assert.equal(api.pages(), current)
    }
    assert.equal(api.count(), 5)
  }
  const modules = new Map([['buffers', '(memory storage 2)']])
  for (const bytes of moduleBinaries('(import buffers) (memory/size buffers/storage)', modules)) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.main(), 2)
  }
}

/** Checks recovered sections against compiled modules and runtime behavior. */
export function checkWasmSections(compile, work) {
  const moduleBinaries = (source, modules) => [compile(source, modules)]
  const mixed = compile(`(module/exports explicit)
    (memory heap 1) (table slots funcref 1) (global n i32/T 42) (tag pause [])
    (fn answer [] i32/T (global/get n))
    (export "n" (global n)) (export "slots" (table slots))
    (export "answer" answer) (export "heap" (memory heap))
    (export "pause" (tag pause)) (export "again" answer)`)
  const api = new WebAssembly.Instance(new WebAssembly.Module(mixed)).exports
  assert.deepEqual(Object.keys(api), ['n', 'slots', 'answer', 'heap', 'pause', 'again'])
  assert.equal(api.answer, api.again)
  assert.equal(api.answer(), api.n.value)
  checkIntegerData(input => moduleBinaries(input))
  checkScalarMemory(input => moduleBinaries(input))
  checkBulkMemory(input => moduleBinaries(input))
  checkActiveData(moduleBinaries)
  checkDefinedMemories(moduleBinaries)
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  const builds = moduleBinaries(client)
  const importClient = moduleBinaries(`(import std/pair)
    (import/fn f "宿🙂" "" [i32/T] f64/T)
    (import/values split "m" "split" [i64/T] (pair/T i32/T f64/T))
    (import/global a "m" "first" i32/T) (import/global (mut b) "m" "second" i64/T)
    (import/global c "m" "third" f32/T) (import/global (mut d) "m" "fourth" f64/T)`)
  const artifacts = [mixed, ...builds, ...importClient].map(bytes => [bytes, knownSections(bytes)])
  for (const blob of builds) {
    const actual = [], entries = []
    const kinds = ['function', 'table', 'memory', 'global', 'tag']
    let name = '', refType
    const {exports: api} = new WebAssembly.Instance(new WebAssembly.Module(blob), {
      test: {
        section(...fields) { actual.push(fields) },
        unit(code) { name += String.fromCharCode(code) },
        ref(nullable, code, index) {
          refType = {nullable: Boolean(nullable), code, ...(code === 0 || code === 98 ? {index: index >>> 0} : {})}
        },
        import(split, kind, value, mutable) {
          entries.push({module: name.slice(0, split), name: name.slice(split), kind: kind === 32 ? 'exact-function' : kinds[kind],
            ...(kind === 3 ? {type: value || refType, mutable: Boolean(mutable)} : {typeIndex: value >>> 0})})
          name = ''
        },
        limits(split, element, address, shared, minimum, hasMaximum, maximum, page) {
          entries.push({module: name.slice(0, split), name: name.slice(split), ...(element < 0 ? {kind: 'memory', page: page < 0 ? null : page} : {kind: 'table', element: refType}),
            address, shared: Boolean(shared), minimum: BigInt.asUintN(64, minimum),
            maximum: hasMaximum ? BigInt.asUintN(64, maximum) : null})
          name = ''
        },
        group(kind, count, index) {
          entries.push([name, kind, count, index])
          name = ''
        },
        feature(prefix) {
          entries.push([String.fromCharCode(prefix), name])
          name = ''
        },
        producerField() {
          entries.push([name, []])
          name = ''
        },
        producer(split) {
          entries.at(-1)[1].push([name.slice(0, split), name.slice(split)])
          name = ''
        },
        entry(kind, index) {
          entries.push({name, kind: kinds[kind], index: index >>> 0})
          name = ''
        },
      },
    })
    function buffer(bytes) {
      const input = api.buffer(bytes.length)
      bytes.forEach((byte, i) => api.put(input, i, byte))
      return input
    }
    function check(bytes, status, sections = []) {
      const input = buffer(bytes)
      actual.length = 0
      assert.deepEqual(api.scan(input), status)
      assert.deepEqual(actual, sections)
    }
    for (const [bytes, expected] of artifacts) check(bytes, [0, 0], expected)
    function inspect(bytes, status) {
      entries.length = 0
      assert.deepEqual(api.inspect(buffer(bytes)), status)
      return entries.slice()
    }
    for (const [bytes] of artifacts) {
      const descriptors = inspect(bytes, [0, 0]).map(({name, kind}) => ({name, kind}))
      assert.deepEqual(descriptors, WebAssembly.Module.exports(new WebAssembly.Module(bytes)))
    }
    function framed(payload, id = 7) {
      // A following custom section makes an out-of-section read observable.
      return [...header, id, ...unsignedLeb(payload.length), ...payload, 0, 1, 0]
    }
    function checkModuleName(bytes, status, expected = '') {
      name = ''
      assert.deepEqual(api.moduleName(buffer(bytes)), status)
      assert.equal(name, expected)
      name = ''
    }
    const wasmName = value => {
      const bytes = new TextEncoder().encode(value)
      return [...unsignedLeb(bytes.length), ...bytes]
    }
    const customSection = (label, data) => {
      const body = [...wasmName(label), ...data]
      return [0, ...unsignedLeb(body.length), ...body]
    }
    const custom = customSection('unrelated', [255])
    const prefix = [...header, ...custom]
    function producerFields(bytes, status = [0, 0]) {
      name = ''
      entries.length = 0
      assert.deepEqual(api.producers(buffer(bytes)), status)
      return entries.slice()
    }
    const generated = execFileSync('wasm-tools', ['metadata', 'add', '--language', 'dX=',
      '--processed-by', 'dX=0.1', '--processed-by', '測🙂=2'], {input: '(module)'})
    const metadata = JSON.parse(execFileSync('wasm-tools', ['metadata', 'show', '--json'], {input: generated}))
    assert.deepEqual(producerFields(generated),
      metadata.module.producers.map(([field, values]) => [field, Object.entries(values)]))
    const producers = data => customSection('producers', data)
    const tool = [...wasmName('tool'), ...wasmName('v'.repeat(130))]
    const repeated = producers([1, ...wasmName('sdk'), 2, ...tool, ...tool])
    const sdk = ['sdk', [['tool', 'v'.repeat(130)], ['tool', 'v'.repeat(130)]]]
    assert.deepEqual(producerFields(prefix), [])
    assert.deepEqual(producerFields([...prefix, ...repeated, ...custom, ...producers([0]),
      ...producers([1, ...wasmName('extra'), 0]), ...repeated]), [sdk, ['extra', []], sdk])
    function rewriteProducers(bytes) {
      const out = api.rewriteProducers(buffer(bytes))
      return Array.from({length: api.byteCount(out)}, (_, i) => api.byteAt(out, i))
    }
    assert.deepEqual(rewriteProducers(prefix), producers([0]))
    assert.deepEqual(rewriteProducers(generated), [...generated.subarray(header.length)])
    assert.deepEqual(rewriteProducers([...prefix, ...repeated, ...custom, ...repeated]),
      producers([2, ...wasmName('sdk'), 2, ...tool, ...tool, ...wasmName('sdk'), 2, ...tool, ...tool]))
    assert.equal(api.badVersion(foreignText(work)('A\ud800')), 1)
    // A malformed later section must fail before publishing any earlier fields.
    const before = [...header, ...repeated]
    const start = before.length + producers([]).length
    for (const [data, code, offset] of [
      [[], 1, 0], [[128], 1, 1], [[0, 1], 11, 1], [[1, 1, 255], 9, 2],
      [[1, 0, 128], 1, 3], [[1, 0, 1, 1, 255], 9, 4], [[1, 0, 1, 0, 1, 255], 9, 5],
      [[1, 0, 1, 0, 128], 1, 5], [[1, 0, 1, 0, 2, 65], 6, 5],
      [[255, 255, 255, 255, 15], 1, 5], [[1, 0, 255, 255, 255, 255, 15], 1, 7],
    ]) {
      assert.deepEqual(producerFields([...before, ...producers(data), ...custom], [code, start + offset]), [])
    }
    const featureSection = data => customSection('target_features', data)
    function targetFeatures(bytes, status = [0, 0]) {
      name = ''
      entries.length = 0
      assert.deepEqual(api.targetFeatures(buffer(bytes)), status)
      return entries.slice()
    }
    function rewriteFeatures(bytes) {
      const out = api.rewriteFeatures(buffer(bytes))
      return Array.from({length: api.byteCount(out)}, (_, i) => api.byteAt(out, i))
    }
    const annotated = execFileSync('wasm-tools', ['parse'], {
      input: String.raw`(module (@custom "target_features" "\02+\07simd128-\07threads"))`,
    })
    const [raw] = WebAssembly.Module.customSections(new WebAssembly.Module(annotated), 'target_features')
    assert.deepEqual(targetFeatures(annotated), [['+', 'simd128'], ['-', 'threads']])
    assert.deepEqual(rewriteFeatures(annotated), featureSection([...new Uint8Array(raw)]))
    assert.deepEqual(targetFeatures(prefix), [])
    assert.deepEqual(rewriteFeatures(prefix), featureSection([0]))
    const features = Array.from({length: 128}, (_, i) => [i % 2 ? '+' : '-', i === 0 ? '測🙂'.repeat(20) : 'future'])
    const data = features.flatMap(([prefix, name]) => [prefix.charCodeAt(0), ...wasmName(name)])
    const part = featureSection([...unsignedLeb(features.length), ...data])
    const combined = [...prefix, ...part, ...custom, ...featureSection([0]), ...part]
    assert.deepEqual(targetFeatures(combined), [...features, ...features])
    assert.deepEqual(rewriteFeatures(combined), featureSection([...unsignedLeb(features.length * 2), ...data, ...data]))
    assert.equal(api.badFeature(foreignText(work)('A\ud800')), 1)
    assert.deepEqual(targetFeatures([...annotated, 0, 2, 1, 255], [9, annotated.length + 3]), [])
    // A declared length cannot borrow bytes from a later custom section.
    const payloadAt = annotated.length + featureSection([]).length
    for (const [bytes, code, offset] of [
      [[], 1, 0], [[128], 1, 1], [[1], 1, 1], [[1, 43], 1, 2], [[0, 43], 11, 1],
      [[128, 128, 128, 128, 128], 4, 4], [[255, 255, 255, 255, 16], 5, 4],
      [[1, 61, 0], 161, 1], [[1, 255, 0], 355, 1], [[1, 45, 1, 255], 9, 3],
      [[1, 43, 2, 65], 6, 3], [[255, 255, 255, 255, 15], 1, 5], [[1, 45, 255, 255, 255, 255, 15], 6, 7],
    ]) {
      assert.deepEqual(targetFeatures([...annotated, ...featureSection(bytes), ...custom], [code, payloadAt + offset]), [])
    }
    const urlSection = data => customSection('sourceMappingURL', data)
    function checkURL(bytes, status, expected = '') {
      name = ''
      assert.deepEqual(api.sourceMapURL(buffer(bytes)), status)
      assert.equal(name, expected)
      name = ''
    }
    checkURL(prefix, [0, 0])
    for (const url of ['', 'file.wasm.map', '../測🙂/'.repeat(25) + 'module.map']) {
      const encoded = wasmName(url)
      const bytes = [...prefix, ...urlSection(encoded), ...custom, ...urlSection(wasmName('later.map'))]
      const [payload] = WebAssembly.Module.customSections(new WebAssembly.Module(Uint8Array.from(bytes)), 'sourceMappingURL')
      assert.deepEqual([...new Uint8Array(payload)], encoded)
      checkURL(bytes, [0, 1], url)
      checkURL([...bytes, 0, 1, 128], [0, 1], url)
    }
    // Small malformed sections use a one-byte section length.
    const urlStart = prefix.length + 2 + wasmName('sourceMappingURL').length
    for (const [payload, code, offset] of [
      [[], 1, 0], [[0x80], 1, 1], [[2, 65], 6, 1],
      [[0xff, 0xff, 0xff, 0xff, 0x10], 5, 4], [[2, 65, 255], 9, 2],
      [[1, 65, 66], 11, 2],
    ]) checkURL([...prefix, ...urlSection(payload), ...custom], [code, urlStart + offset])
    const nameLabel = [4, 110, 97, 109, 101]
    const nameSection = (...subsections) => framed([...nameLabel, ...subsections.flat()], 0)
    const named = value => {
      const utf8 = new TextEncoder().encode(value)
      const payload = [...unsignedLeb(utf8.length), ...utf8]
      return [0, ...unsignedLeb(payload.length), ...payload]
    }
    checkModuleName(header, [0, 0])
    // An empty module name is a valid length-prefixed string.
    checkModuleName([...header, 0, 8, ...nameLabel, 0, 1, 0], [0, 0])
    checkModuleName(framed([1, 120, 255], 0), [0, 0])
    const longName = '測🙂'.repeat(24)
    checkModuleName(nameSection([1, 1, 0], named(longName), [99, 2, 255, 255]), [0, 1], longName)
    checkModuleName(execFileSync('wasm-tools', ['parse'], {input: '(module $sample)'}), [0, 1], 'sample')
    checkModuleName(nameSection(named('old'), named('new'), named('')), [0, 1], 'new')
    checkModuleName(nameSection([0, 1, 3], [1, 2, 65, 66]), [6, 18])
    checkModuleName(nameSection([0, 2, 1, 255]), [9, 18])
    checkModuleName(nameSection([0, 2, 0, 42]), [11, 18])
    checkModuleName(nameSection([1, 128]), [1, 17])
    checkModuleName(nameSection([1, 255, 255, 255, 255, 15]), [6, 21])
    checkModuleName(framed([1, 255], 0), [9, 11])
    function checkFunctionName(bytes, index, status, expected = '') {
      name = ''
      assert.deepEqual(api.functionName(buffer(bytes), index), status)
      assert.equal(name, expected)
      name = ''
    }
    const debugFunctions = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "env" "read" (func $input (result i32)))
      (func $"計算" (export "run") (result i32) call $input)
      (func (export "only-export")))`})
    checkFunctionName(debugFunctions, 0, [0, 1], 'input')
    checkFunctionName(debugFunctions, 1, [0, 1], '計算')
    checkFunctionName(debugFunctions, 2, [0, 0])
    checkFunctionName(header, 0, [0, 0])
    const map = (...payload) => [1, ...unsignedLeb(payload.length), ...payload]
    checkFunctionName(nameSection(map(2, 1, 0, ...unsignedLeb(0xffffffff), 1, 65)), -1, [0, 1], 'A')
    checkFunctionName(nameSection(map(1, 0, 0)), 0, [0, 0])
    checkFunctionName(nameSection(map(1, 3, 1, 65), map(0)), 3, [0, 0])
    checkFunctionName(nameSection(map(2, 0, 1, 65, 0, 1, 66)), 0, [12, 21])
    checkFunctionName(nameSection(map(2, 3, 0, 2, 0)), 9, [12, 20])
    checkFunctionName(nameSection(map(2, 0, 1, 65, 1, 1, 255)), 0, [9, 23])
    checkFunctionName(nameSection(map(1, 0, 2, 65), named('safe')), 0, [6, 20])
    checkFunctionName(nameSection(map(2, 0, 0)), 0, [1, 20])
    checkFunctionName(nameSection(map(0, 42)), 0, [11, 18])
    const debugMemories = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "env" "first" (memory $input 1))
      (memory $"計算" 1) (memory (export "anonymous") 1)
      (func $different (param $input i32) (result i32) (i32.load $input (local.get $input))))`})
    for (const [index, expected] of [[0, 'input'], [1, '計算'], [2, ''], [3, '']]) {
      name = ''
      assert.deepEqual(api.memoryName(buffer(debugMemories), index), [0, expected ? 1 : 0])
      assert.equal(name, expected)
    }
    // A malformed second entry still invalidates a lookup for the first.
    assert.deepEqual(api.memoryName(buffer(nameSection([6, 7, 2, 0, 1, 65, 1, 1, 255])), 0), [9, 23])
    const debugTables = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "env" "slots" (table $callbacks 1 funcref))
      (table $"関数" 1 funcref) (table (export "anonymous") 0 funcref))`})
    for (const [index, expected] of [[0, 'callbacks'], [1, '関数'], [2, ''], [3, '']]) {
      name = ''
      assert.deepEqual(api.tableName(buffer(debugTables), index), [0, expected ? 1 : 0])
      assert.equal(name, expected)
    }
    const debugGlobals = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "env" "seed" (global $base i32))
      (global $"計" (mut i32) (global.get $base)) (global (export "only") i32 (i32.const 0)))`})
    for (const [index, expected] of [[0, 'base'], [1, '計'], [2, ''], [3, '']]) {
      name = ''
      assert.deepEqual(api.globalName(buffer(debugGlobals), index), [0, expected ? 1 : 0])
      assert.equal(name, expected)
    }
    const debugTags = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "events" "host" (tag $event)) (tag $"失敗") (tag (export "only")))`})
    for (const [index, expected] of [[0, 'event'], [1, '失敗'], [2, ''], [3, '']]) {
      name = ''
      assert.deepEqual(api.tagName(buffer(debugTags), index), [0, expected ? 1 : 0])
      assert.equal(name, expected)
    }
    // A recursion group contributes one type index per member.
    // Fields restart at zero in each struct, labels in each defined function.
    const debugTypes = execFileSync('wasm-tools', ['parse'], {input: `(module
      (rec
        (type $"Point🙂" (struct (field $"λ" i32) (field i32)))
        (type $Pair (struct (field $first i64) (field $second i32))))
      (type (array i32))
      (import "host" "read" (func $read))
      (func $demo (block $out (loop $again)))
      (func (block $done))
      (elem $items func $demo)
      (elem func $read)
      (data $"文字" "abc")
      (data "xyz"))`})
    execFileSync('wasm-tools', ['validate'], {input: debugTypes})
    for (const [lookup, indices, expected] of [
      ['typeName', [0], 'Point🙂'], ['typeName', [1], 'Pair'], ['typeName', [2], ''],
      ['fieldName', [0, 0], 'λ'], ['fieldName', [0, 1], ''], ['fieldName', [1, 0], 'first'],
      ['fieldName', [1, 1], 'second'], ['fieldName', [2, 0], ''],
      ['labelName', [0, 0], ''], ['labelName', [1, 0], 'out'], ['labelName', [1, 1], 'again'],
      ['labelName', [2, 0], 'done'], ['labelName', [2, 1], ''],
      ['elementName', [0], 'items'], ['elementName', [1], ''],
      ['dataName', [0], '文字'], ['dataName', [1], ''],
    ]) {
      name = ''
      assert.deepEqual(api[lookup](buffer(debugTypes), ...indices), [0, expected ? 1 : 0], lookup)
      assert.equal(name, expected)
    }
    const subsection = (id, ...payload) => [id, ...unsignedLeb(payload.length), ...payload]
    for (const [lookup, id] of [['typeName', 4], ['elementName', 8], ['dataName', 9]]) {
      const lookupName = (...payload) => api[lookup](buffer(nameSection(subsection(id, ...payload))), 0)
      assert.deepEqual(lookupName(2, 0, 1, 65, 0, 0), [12, 21])
      assert.deepEqual(lookupName(2, 0, 1, 65, 1, 1, 255), [9, 23])
      assert.deepEqual(lookupName(1, 0, 0), [0, 0])
    }
    for (const [lookup, id] of [['fieldName', 10], ['labelName', 3]]) {
      const high = unsignedLeb(0xffffffff)
      const names = subsection(id, 2, 0, 0, ...high, 2, 0, 0, ...high, ...wasmName('last'))
      name = ''
      assert.deepEqual(api[lookup](buffer(nameSection(map(255), names)), -1, -1), [0, 1])
      assert.equal(name, 'last')
      assert.deepEqual(api[lookup](buffer(nameSection(names, subsection(id, 0))), -1, -1), [0, 0])
      const lookupName = (...payload) => api[lookup](buffer(nameSection(subsection(id, ...payload))), 0, 0)
      assert.deepEqual(lookupName(2, 1, 0, 0, 0), [12, 20])
      assert.deepEqual(lookupName(1, 0, 2, 1, 0, 0, 0), [12, 22])
      // The second owner must be checked even after finding a match.
      assert.deepEqual(lookupName(2, 0, 1, 0, 1, 65, 1, 1, 0, 1, 255), [9, 27])
      assert.deepEqual(lookupName(1, 0, 1, 0, 1), [6, 22])
      assert.deepEqual(lookupName(1, 0, 0, 42), [11, 20])
    }
    function checkLocalName(bytes, func, local, status, expected = '') {
      name = ''
      assert.deepEqual(api.localName(buffer(bytes), func, local), status)
      assert.equal(name, expected)
      name = ''
    }
    const debugLocals = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "host" "read" (func $read (param i32)))
      (func $measure (param $"長さ" i32) (local $count i32))
      (func $other (param $limit i32) (local i32)))`})
    checkLocalName(debugLocals, 0, 0, [0, 0])
    checkLocalName(debugLocals, 1, 0, [0, 1], '長さ')
    checkLocalName(debugLocals, 1, 1, [0, 1], 'count')
    checkLocalName(debugLocals, 2, 0, [0, 1], 'limit')
    checkLocalName(debugLocals, 2, 1, [0, 0])
    checkLocalName(debugLocals, 3, 0, [0, 0])
    const locals = (...payload) => [2, ...unsignedLeb(payload.length), ...payload]
    // Imported parameter names can be supplied by a producer in subsection 2.
    const importParamNames = nameSection(locals(1, 0, 1, 0, 4, 112, 111, 114, 116))
    checkLocalName([...debugLocals, ...importParamNames.slice(header.length)], 0, 0, [0, 1], 'port')
    checkLocalName(nameSection(locals(2, 0, 0, 0, 0)), 0, 0, [12, 20])
    checkLocalName(nameSection(locals(1, 0, 2, 9, 0, 5, 0)), 0, 9, [12, 22])
    checkLocalName(nameSection(locals(2, 0, 1, 0, 1, 65, 1, 1, 0, 2), named('X')), 0, 0, [6, 27])
    checkLocalName(nameSection(locals(1, 0, 0, 42)), 0, 0, [11, 20])
    function importsOf(bytes, status) {
      entries.length = 0
      assert.deepEqual(api.scanImports(buffer(bytes)), status)
      return entries.slice()
    }
    for (const [bytes] of artifacts) {
      const imports = importsOf(bytes, [0, 0])
      assert.deepEqual(imports.map(({module, name, kind}) => ({module, name, kind})),
        WebAssembly.Module.imports(new WebAssembly.Module(bytes)))
      if (importClient.includes(bytes)) {
        assert.deepEqual(imports.filter(x => x.kind === 'global').map(x => [x.type, x.mutable]),
          [[127, false], [126, true], [125, false], [124, true]])
      }
    }
    assert.deepEqual(importsOf(header, [0, 0]), [])
    assert.deepEqual(importsOf(framed([0], 2), [0, 0]), [])
    function groupsOf(bytes) {
      entries.length = 0
      assert.equal(api.scanGroups(buffer(bytes)), 1)
      return entries.slice()
    }
    checkCompactImports(header, framed, importsOf, groupsOf)
    checkMemories(framed, importsOf)
    checkReferenceTypes(header, framed, importsOf)
    for (const [element, jsType] of [[112, 'anyfunc'], [111, 'externref']]) {
      const bytes = Uint8Array.from(framed([1, 1, 109, 1, 116, 1, element, 1, 2, 5], 2))
      const mod = new WebAssembly.Module(bytes)
      new WebAssembly.Instance(mod, {m: {t: new WebAssembly.Table({element: jsType, initial: 2, maximum: 5})}})
      assert.deepEqual(importsOf(bytes, [0, 0]), WebAssembly.Module.imports(mod).map(entry => ({...entry,
        element: {nullable: true, code: element}, address: 32, minimum: 2n, maximum: 5n, shared: false})))
    }
    const ordinary64 = Uint8Array.from(framed([1, 1, 109, 1, 116, 1, 112, 5, 1, 2], 2))
    const tableModule = new WebAssembly.Module(ordinary64)
    new WebAssembly.Instance(tableModule, {m: {t: new WebAssembly.Table({element: 'anyfunc', address: 'i64',
      initial: 1n, maximum: 2n})}})
    assert.deepEqual(importsOf(ordinary64, [0, 0]), [{module: 'm', name: 't', kind: 'table',
      element: {nullable: true, code: 112}, address: 64, shared: false, minimum: 1n, maximum: 2n}])
    const table64 = [2, 0, 0, 1, 111, 7, ...unsignedLeb64(1n << 63n), ...unsignedLeb64((1n << 64n) - 1n),
      0, 0, 0, 3]
    assert.deepEqual(importsOf(framed(table64, 2), [0, 0]), [
      {module: '', name: '', kind: 'table', element: {nullable: true, code: 111}, address: 64, shared: true,
        minimum: 1n << 63n, maximum: (1n << 64n) - 1n},
      {module: '', name: '', kind: 'function', typeIndex: 3},
    ])
    for (const [fields, code, at] of [
      [[100], 1, 15], [[112], 1, 15], [[111, 8], 16, 15], [[111, 128], 16, 15],
      [[112, 0], 1, 16], [[112, 5, 0], 1, 17],
    ]) assert.deepEqual(importsOf(framed([1, 0, 0, 1, ...fields], 2), [code, at]), [])
    const tagImports = [2, 0, 0, 4, 0, 255, 255, 255, 255, 15, 0, 0, 0, 128, 1]
    assert.deepEqual(importsOf(framed(tagImports, 2), [0, 0]), [
      {module: '', name: '', kind: 'tag', typeIndex: 4294967295},
      {module: '', name: '', kind: 'function', typeIndex: 128},
    ])
    const mixed = [3, 0, 0, 4, 0, 0, 0, 0, 3, 126, 1, 0, 0, 0, 0]
    const validMixed = Uint8Array.from([...header, 1, 4, 1, 96, 0, 0, 2, mixed.length, ...mixed])
    assert.deepEqual(importsOf(validMixed, [0, 0]),
      WebAssembly.Module.imports(new WebAssembly.Module(validMixed)).map(entry => ({...entry,
        ...(entry.kind === 'global' ? {type: 126, mutable: true} : {typeIndex: 0})})))
    const manyImports = [...unsignedLeb(12000)]
    for (let i = 0; i < 12000; i++) manyImports.push(0, 0, 0, ...unsignedLeb(i))
    const importRows = importsOf(framed(manyImports, 2), [0, 0])
    assert.equal(importRows.length, 12000)
    importRows.forEach((entry, i) => assert.equal(entry.typeIndex, i))
    for (const [payload, code, offset] of [
      [[], 1, 10], [[128], 1, 11], [[1, 1, 255], 9, 12], [[1, 0, 1, 255], 9, 13],
      [[1, 0, 0], 1, 13], [[1, 0, 0, 0, 128], 1, 15],
      [[1, 0, 0, 3], 1, 14], [[1, 0, 0, 3, 127], 1, 15],
      [[1, 0, 0, 3, 127, 2], 14, 15], [[1, 0, 0, 3, 112], 1, 15],
      [[1, 0, 0, 1], 1, 14], [[1, 0, 0, 127], 1, 14],
      [[1, 0, 0, 4, 128, 0], 15, 14], [[1, 0, 0, 4, 0], 1, 15],
      [[0, 7], 11, 11], [[1, 0, 128, 1], 6, 14],
    ]) assert.deepEqual(importsOf(framed(payload, 2), [code, offset]), [])
    assert.deepEqual(inspect(header, [0, 0]), [])
    assert.deepEqual(inspect(framed([0]), [0, 0]), [])
    const labels = ['', 'a\0b', '数🙂', '\uFEFFhello', 'tag']
    const indices = [0, 127, 128, 16384, 0xffffffff]
    const encoded = [[0], [127], [128, 1], [128, 128, 1], [255, 255, 255, 255, 15]]
    const payload = [5]
    for (const [i, label] of labels.entries()) {
      const bytes = new TextEncoder().encode(label)
      payload.push(bytes.length, ...bytes, i, ...encoded[i])
    }
    assert.deepEqual(inspect(framed(payload), [0, 0]),
      labels.map((name, i) => ({name, kind: kinds[i], index: indices[i]})))
    // Import one of each kind, then re-export each at index zero.
    const typeSection = [1, 4, 1, 96, 0, 0]
    const importTypes = [[0, 0], [1, 112, 0, 0], [2, 0, 0], [3, 127, 0], [4, 0, 0]]
    const imports = [5, ...importTypes.flatMap(descriptor => [0, 0, ...descriptor])]
    const externalExports = [5, ...labels.flatMap((label, kind) => {
      const name = new TextEncoder().encode(label)
      return [name.length, ...name, kind, 0]
    })]
    const valid = Uint8Array.from([...header, ...typeSection, 2, imports.length, ...imports,
      7, externalExports.length, ...externalExports])
    const host = WebAssembly.Module.exports(new WebAssembly.Module(valid))
    assert.deepEqual(inspect(valid, [0, 0]), host.map(descriptor => ({...descriptor, index: 0})))

    const largeCount = 12000
    const rows = Array.from({length: largeCount}, (_, i) => ({name: String(i), kind: 'function', index: i}))
    const largePayload = [...unsignedLeb(largeCount)]
    for (const row of rows) {
      const nameBytes = new TextEncoder().encode(row.name)
      largePayload.push(nameBytes.length, ...nameBytes, 0, ...unsignedLeb(row.index))
    }
    assert.deepEqual(inspect(framed(largePayload), [0, 0]), rows)
    for (const [payload, code, offset] of [
      [[], 1, 10], [[128], 1, 11], [[1, 128], 1, 12], [[1, 2, 97], 6, 12],
      [[1, 0], 1, 12], [[1, 0, 0, 128], 1, 14], [[1, 0, 5, 0], 10, 12],
      [[1, 2, 97, 255, 0, 0], 9, 13], [[1, 1, 194, 0, 0], 9, 12],
      [[0, 0], 11, 11], [[255, 255, 255, 255, 15], 1, 15],
      [[1, 0, 0, 255, 255, 255, 255, 16], 5, 17],
    ]) assert.deepEqual(inspect(framed(payload), [code, offset]), [])
    check(header, [0, 0])
    for (let i = 0; i < 8; i++) check(header.slice(0, i), [1, i < 4 ? 0 : 4])
    // Mutate each header byte, including on short input.
    // A complete invalid magic takes precedence over a truncated or invalid version.
    for (let length = 1; length <= 8; length++) {
      for (let i = 0; i < length; i++) {
        const bytes = header.slice(0, length)
        bytes[i] = 255
        check(bytes, length < 4 ? [1, 0] : i < 4 ? [2, 0] : length < 8 ? [1, 4] : [3, 4])
      }
    }
    check([0, 97, 115, 110], [2, 0])
    check([...header.slice(0, 7), 1], [3, 4])
    check([255, 97, 115, 109, 255, 0, 0, 0], [2, 0])
    // A length may have redundant zero groups, up to five bytes total.
    check([...header, 0, 129, 128, 128, 128, 0, 0], [0, 0], [[0, 8, 14, 1]])
    for (let i = 0; i < 5; i++)
      check([...header, 1, ...Array(i).fill(128)], [1, 9 + i])
    check([...header, 1, 128, 128, 128, 128, 128], [4, 13])
    check([...header, 1, 128, 128, 128, 128, 16], [5, 13])
    check([...header, 0, 255, 255, 255, 255, 15], [6, 14])
    check([...header, 0, 128, 1, 0], [6, 11])
    check([...header, 14, 0], [7, 8])
    check([...header, 1, 0, 0, 1, 0, 1, 0], [8, 13])
    check([...header, 10, 0, 12, 0], [8, 10])
    const ids = [1, 2, 3, 4, 5, 13, 6, 7, 8, 9, 12, 10, 11]
    check([...header, ...ids.flatMap(id => [id, 0])], [0, 0],
      ids.map((id, i) => [id, 8 + 2 * i, 10 + 2 * i, 0]))
    const many = Array.from({length: 12000}, (_, i) => [0, 8 + 3 * i, 10 + 3 * i, 1])
    check([...header, ...many.flatMap(() => [0, 1, 0])], [0, 0], many)
  }
}

export function checkFunctionSections(compile) {
  const source = `
(import std/wasm)
(import std/pair)
(import std/list)
(import std/result)
(fn buffer [(length i32/T)] byte-array/T (byte-array/repeat 0 length))
(fn put [(b byte-array/T) (at i32/T) (v i32/T)] unit/T (byte-array/set b at v))
(fn decode [(b byte-array/T)] (array/T i32/T)
  (match (wasm/function-type-indices b)
    ((Ok entries) entries)
    ((Err _) (trap))))
(fn at [(entries (array/T i32/T)) (i i32/T)] i32/T (array/get entries i))
(fn length [(entries (array/T i32/T))] i32/T (array/length entries))
(fn bodies [(b byte-array/T)] (array/T wasm/CodeBody)
  (match (wasm/code-bodies b) ((Ok xs) xs) ((Err _) (trap))))
(fn body-count [(xs (array/T wasm/CodeBody))] i32/T (array/length xs))
(fn/private bounds [(xs (array/T wasm/CodeBody)) (i i32/T)] (pair/T i32/T i32/T)
  (let body (array/get xs i) (pair/make (get body offset) (get body length))))
(export/values "bounds" bounds)
(fn/private (status Item) [(r (result/T Item wasm/FunctionSectionError))] (pair/T i32/T i32/T)
  (match r
    ((Ok _) (pair/make 0 0))
    ((Err (Read (UnexpectedEnd at))) (pair/make 1 at))
    ((Err (Read (LengthTooLong at))) (pair/make 2 at))
    ((Err (Read (LengthOverflow at))) (pair/make 3 at))
    ((Err (TrailingBytes at)) (pair/make 4 at))
    ((Err (Read (SectionOutOfOrder at))) (pair/make 5 at))
    ((Err (Read (PayloadOutOfBounds at))) (pair/make 6 at))
    (_ (pair/make -1 -1))))
(fn/private failure [(b byte-array/T)] (pair/T i32/T i32/T) (status (wasm/function-type-indices b)))
(fn/private body-failure [(b byte-array/T)] (pair/T i32/T i32/T) (status (wasm/code-bodies b)))
(export/values "failure" failure)
(export/values "body-failure" body-failure)
(fn/private paired [(b byte-array/T) (i i32/T)] (pair/T i32/T i32/T)
  (match (wasm/defined-functions b)
    ((Ok xs)
      (if (< i 0) (pair/make (array/length xs) -1)
        (let f (array/get xs i) (pair/make (get f type-index) (get (get f body) offset)))))
    ((Err (CountMismatch decls bodies)) (pair/make decls bodies))
    ((Err (Section e)) (status (variant (result/T i32/T wasm/FunctionSectionError) Err e)))))
(export/values "paired" paired)
(import/fn group "test" "group" [i32/T i32/T] unit/T)
(fn/private kind [(ty wasm/ValueType)] i32/T
  (match ty
    ((Numeric (I32)) 127) ((Numeric (I64)) 126) ((Numeric (F32)) 125) ((Numeric (F64)) 124)
    ((Vector) 123)
    ((Reference r) (match (get r heap)
      ((Func) 112)
      ((TypeIndex i) (if (get r nullable) i (- 0 i)))
      (_ -99)))))
(fn/private report-source [(s text/T) (i i32/T)] unit/T
  (if (= i (text/code-unit-length s)) ()
    (do (group 0 (text/code-unit-at s i)) (report-source s (+ i 1)))))
(fn expression [(b byte-array/T) (index i32/T)] i32/T
  (let/* [
    (f (match (wasm/defined-functions b) ((Ok fs) (array/get fs index)) (_ (trap))))
    (types (match (wasm/type-section b) ((Ok ts) ts) (_ (trap))))
    (sig (match (wasm/function-type-at types (get f type-index)) ((Ok t) t) (_ (trap))))]
    (match (wasm/expression b (get f body) sig)
      ((Ok s) (do (report-source s 0) 0))
      ((Err (UnsupportedSignature)) 1)
      ((Err (CallbackDepthLimit _)) 22)
      ((Err (CallbackSizeLimit _)) 23)
      ((Err (UnsupportedLocalType _)) 2)
      ((Err (UnknownLocal _)) 3)
      ((Err (UninitializedLocal _)) 19)
      ((Err (MissingOperand _)) 4)
      ((Err (ResultArity)) 5)
      ((Err (Instructions _)) 6)
      ((Err (BranchTypeMismatch _)) 12)
      ((Err (UnknownLabel _)) 11)
      ((Err (DataIndex _)) 14)
      ((Err (Elements _)) 18)
      ((Err (UnsupportedElement _)) 16)
      ((Err (UnsupportedTable _)) 15)
      ((Err (UnsupportedMemory _)) 13)
      ((Err (UnsupportedControl _)) 10)
      ((Err (UnsupportedThrow _)) 17)
      ((Err (UnsupportedSuspend _)) 21)
      ((Err (UnsupportedCall _)) 9)
      ((Err (UnsupportedOperandType _)) 7)
      ((Err (UnsupportedAggregate _ _)) 20)
      ((Err (Globals (Imported origin))) (do (group 8 origin) 8))
      ((Err (Globals _)) 8))))
(fn/private report-block-type [(opcode i32/T) (ty wasm/BlockType)] unit/T
  (match ty
    ((Empty) (group opcode 64))
    ((Value value) (group opcode (kind value)))
    ((TypeIndex index) (group (+ 400 opcode) index))))
(fn/private report-memory [(opcode i32/T) (arg wasm/MemoryArgument)] unit/T
  (do (group opcode (get arg memory))
    (group (get arg alignment-log2) (i64/low-bits (get arg offset)))
    (group opcode (i64/high-bits (get arg offset)))))
(fn/private report-heap [(opcode i32/T) (heap wasm/HeapType)] unit/T
  (match heap
    ((TypeIndex i) (group (+ 256 opcode) i))
    ((Exact i) (group (+ 512 opcode) i))
    ((Any) (group opcode 110))
    ((I31) (group opcode 108))
    ((Struct) (group opcode 107))
    ((Array) (group opcode 106))
    ((Eq) (group opcode 109))
    ((Func) (group opcode 112))
    (_ (trap))))
(fn/private report-ref [(sub i32/T) (target wasm/RefType)] unit/T
  (report-heap (+ sub (if (get target nullable) 1 0)) (get target heap)))
(fn/private report-handlers [(handlers (list/T wasm/ResumeHandler))] unit/T
  (list/fold handlers () (lambda [acc handler]
    (match handler
      ((OnLabel tag depth) (do (group 0 tag) (group 0 depth)))
      ((OnSwitch tag) (group 1 tag))))))
(fn/private report-vector [(v byte-array/T) (i i32/T)] unit/T
  (if (= i (byte-array/length v)) ()
    (do (group 253 (byte-array/get v i)) (report-vector v (+ i 1)))))
(fn/private shape-id [(shape wasm/LaneShape)] i32/T
  (match shape ((I8x16) 0) ((I16x8) 1) ((I32x4) 2) ((I64x2) 3) ((F32x4) 4) ((F64x2) 5)))
(fn/private report-instructions [(xs (list/T wasm/Instruction))] unit/T
  (list/fold xs () (lambda [acc op]
    (match op
      ((LegacyTry ty body handlers)
        (do (report-block-type 6 ty)
          (report-instructions body)
          (list/for-each handlers (lambda [handler]
            (do (match (get handler tag) ((Some index) (group 7 index)) ((None) (group 25 0)))
              (report-instructions (get handler body)))))
          (group 11 0)))
      ((TryTable ty clauses body)
        (do (report-block-type 31 ty)
          (list/fold clauses () (lambda [_ clause] (match clause
            ((Catch tag depth) (do (group 0 tag) (group 0 depth)))
            ((CatchRef tag depth) (do (group 1 tag) (group 1 depth)))
            ((CatchAll depth) (group 2 depth))
            ((CatchAllRef depth) (group 3 depth)))))
          (report-instructions body) (group 11 0)))
      ((Block ty body) (do (report-block-type 2 ty) (report-instructions body) (group 11 0)))
      ((Loop _ ty body) (do (report-block-type 3 ty) (report-instructions body) (group 11 0)))
      ((If _ ty yes no)
        (do (report-block-type 4 ty)
          (report-instructions yes)
          (match no ((Some arm) (do (group 5 0) (report-instructions arm))) ((None) ()))
          (group 11 0)))
      ((MemoryInit data mem) (group data mem))
      ((MemoryCopy dst src) (group dst src))
      ((MemoryFill mem) (group 11 mem))
      ((CallIndirect _ ty table) (group ty table))
      ((ReturnCallIndirect _ ty table) (group ty table))
      ((StructNew ty) (group 251 ty))
      ((StructNewDefault ty) (group 1 ty))
      ((StructNewDesc ty) (group 32 ty))
      ((StructNewDefaultDesc ty) (group 33 ty))
      ((StructGet ty index) (do (group 251 ty) (group 2 index)))
      ((StructGetS ty index) (do (group 251 ty) (group 3 index)))
      ((StructGetU ty index) (do (group 251 ty) (group 4 index)))
      ((StructSet ty index) (do (group 251 ty) (group 5 index)))
      ((ArrayNew ty) (group 6 ty))
      ((ArrayNewDefault ty) (group 7 ty))
      ((ArrayNewFixed ty index) (do (group 251 ty) (group 8 index)))
      ((ArrayNewData ty index) (do (group 251 ty) (group 9 index)))
      ((ArrayNewElem ty index) (do (group 251 ty) (group 10 index)))
      ((ArrayGet ty) (group 11 ty))
      ((ArrayGetS ty) (group 12 ty))
      ((ArrayGetU ty) (group 13 ty))
      ((ArraySet ty) (group 14 ty))
      ((ArrayFill ty) (group 16 ty))
      ((ArrayCopy ty index) (do (group 251 ty) (group 17 index)))
      ((ArrayInitData ty index) (do (group 251 ty) (group 18 index)))
      ((ArrayInitElem ty index) (do (group 251 ty) (group 19 index)))
      ((I64Add128 at) (group 19 at))
      ((I64Sub128 at) (group 20 at))
      ((I64MulWideS at) (group 21 at))
      ((I64MulWideU at) (group 22 at))
      ((ContNew ty) (group 224 ty))
      ((ContBind before after) (do (group 225 before) (group 225 after)))
      ((Suspend tag) (group 226 tag))
      ((Resume ty handlers) (do (group 227 ty) (report-handlers handlers)))
      ((ResumeThrow ty tag handlers) (do (group 228 ty) (group 228 tag) (report-handlers handlers)))
      ((ResumeThrowRef ty handlers) (do (group 229 ty) (report-handlers handlers)))
      ((Switch ty tag) (do (group 230 ty) (group 230 tag)))
      ((TableGet index) (group 37 index))
      ((TableSet index) (group 38 index))
      ((TableSize index) (group 16 index))
      ((TableGrow index) (group 15 index))
      ((TableFill index) (group 17 index))
      ((TableCopy dst src) (group dst src))
      ((TableInit segment table) (group segment table))
      ((ElemDrop segment) (group 13 segment))
      ((MemorySize mem) (group 63 mem))
      ((MemoryGrow mem) (group 64 mem))
      ((DataDrop data) (group 252 data))
      ((AtomicFence) (group 254 3))
      ((Atomic op field arg)
        (do (group (match op ((Load) 0) ((Store) 1) ((Add) 2) ((Sub) 3) ((And) 4) ((Or) 5)
          ((Xor) 6) ((Exchange) 7) ((CompareExchange) 8) ((Notify) 9) ((Wait) 10))
          (match field ((I32) 0) ((I64) 1) ((I32Byte) 2) ((I32Half) 3)
            ((I64Byte) 4) ((I64Half) 5) ((I64Word) 6)))
          (report-memory 254 arg)))
      ((V128Load arg) (report-memory 0 arg))
      ((V128Load8x8S arg) (report-memory 1 arg))
      ((V128Load8x8U arg) (report-memory 2 arg))
      ((V128Load16x4S arg) (report-memory 3 arg))
      ((V128Load16x4U arg) (report-memory 4 arg))
      ((V128Load32x2S arg) (report-memory 5 arg))
      ((V128Load32x2U arg) (report-memory 6 arg))
      ((V128Load8Splat arg) (report-memory 7 arg))
      ((V128Load16Splat arg) (report-memory 8 arg))
      ((V128Load32Splat arg) (report-memory 9 arg))
      ((V128Load64Splat arg) (report-memory 10 arg))
      ((V128Store arg) (report-memory 11 arg))
      ((V128Load8Lane arg lane) (do (report-memory 84 arg) (group 253 lane)))
      ((V128Load16Lane arg lane) (do (report-memory 85 arg) (group 253 lane)))
      ((V128Load32Lane arg lane) (do (report-memory 86 arg) (group 253 lane)))
      ((V128Load64Lane arg lane) (do (report-memory 87 arg) (group 253 lane)))
      ((V128Store8Lane arg lane) (do (report-memory 88 arg) (group 253 lane)))
      ((V128Store16Lane arg lane) (do (report-memory 89 arg) (group 253 lane)))
      ((V128Store32Lane arg lane) (do (report-memory 90 arg) (group 253 lane)))
      ((V128Store64Lane arg lane) (do (report-memory 91 arg) (group 253 lane)))
      ((V128Load32Zero arg) (report-memory 92 arg))
      ((V128Load64Zero arg) (report-memory 93 arg))
      ((I32Load8S arg) (report-memory 44 arg))
      ((I32Load8U arg) (report-memory 45 arg))
      ((I32Load16S arg) (report-memory 46 arg))
      ((I32Load16U arg) (report-memory 47 arg))
      ((I32Store8 arg) (report-memory 58 arg))
      ((I32Store16 arg) (report-memory 59 arg))
      ((I32Load arg) (report-memory 40 arg))
      ((I64Load arg) (report-memory 41 arg))
      ((F32Load arg) (report-memory 42 arg))
      ((F64Load arg) (report-memory 43 arg))
      ((F32Store arg) (report-memory 56 arg))
      ((F64Store arg) (report-memory 57 arg))
      ((I64Load8S arg) (report-memory 48 arg))
      ((I64Load8U arg) (report-memory 49 arg))
      ((I64Load16S arg) (report-memory 50 arg))
      ((I64Load16U arg) (report-memory 51 arg))
      ((I64Load32S arg) (report-memory 52 arg))
      ((I64Load32U arg) (report-memory 53 arg))
      ((I64Store8 arg) (report-memory 60 arg))
      ((I64Store16 arg) (report-memory 61 arg))
      ((I64Store32 arg) (report-memory 62 arg))
      ((I64Store arg) (report-memory 55 arg))
      ((I32Store arg) (report-memory 54 arg))
      ((LocalGet index) (group 32 index))
      ((GlobalGet index) (group 35 index))
      ((Br depth) (group 12 depth))
      ((BrIf _ depth) (group 13 depth))
      ((BrOnNull _ depth) (group 213 depth))
      ((BrOnNonNull _ depth) (group 214 depth))
      ((BrTable labels fallback) (do (list/fold labels () (lambda [acc depth] (group 14 depth)))
        (group 414 fallback)))
      ((Call _ index) (group 16 index))
      ((ReturnCall _ index) (group 18 index))
      ((CallRef _ index) (group 20 index))
      ((ReturnCallRef _ index) (group 21 index))
      ((GlobalSet index) (group 36 index))
      ((LocalSet index) (group 33 index))
      ((LocalTee index) (group 34 index))
      ((I8x16ExtractLaneS lane) (group 21 lane))
      ((I8x16ExtractLaneU lane) (group 22 lane))
      ((I8x16ReplaceLane lane) (group 23 lane))
      ((I16x8ExtractLaneS lane) (group 24 lane))
      ((I16x8ExtractLaneU lane) (group 25 lane))
      ((I16x8ReplaceLane lane) (group 26 lane))
      ((I32x4ExtractLane lane) (group 27 lane))
      ((I32x4ReplaceLane lane) (group 28 lane))
      ((I64x2ExtractLane lane) (group 29 lane))
      ((I64x2ReplaceLane lane) (group 30 lane))
      ((F32x4ExtractLane lane) (group 31 lane))
      ((F32x4ReplaceLane lane) (group 32 lane))
      ((F64x2ExtractLane lane) (group 33 lane))
      ((F64x2ReplaceLane lane) (group 34 lane))
      ((LaneUnary shape _) (group (shape-id shape) 10))
      ((LaneReduce shape _) (group (shape-id shape) 11))
      ((LaneBinary shape _) (group (shape-id shape) 12))
      ((LaneShift shape _) (group (shape-id shape) 13))
      ((LaneTernary shape _) (group (shape-id shape) 14))
      ((LaneCompare shape cmp)
        (group (shape-id shape)
          (match cmp ((Eq) 0) ((Ne) 1) ((Lt) 2) ((Gt) 3) ((Le) 4) ((Ge) 5)
            ((LtU) 6) ((GtU) 7) ((LeU) 8) ((GeU) 9))))
      ((I8x16Shuffle mask) (do (group 253 13) (report-vector mask 0)))
      ((I8x16Swizzle) (group 253 14))
      ((I8x16RelaxedSwizzle) (group 253 256))
      ((I8x16Splat) (group 253 15))
      ((I16x8Splat) (group 253 16))
      ((I32x4Splat) (group 253 17))
      ((I64x2Splat) (group 253 18))
      ((F32x4Splat) (group 253 19))
      ((F64x2Splat) (group 253 20))
      ((V128Not) (group 253 77))
      ((V128And) (group 253 78))
      ((V128AndNot) (group 253 79))
      ((V128Or) (group 253 80))
      ((V128Xor) (group 253 81))
      ((V128BitSelect) (group 253 82))
      ((V128AnyTrue) (group 253 83))
      ((V128Const value) (report-vector value 0))
      ((F32Const value) (group 67 value))
      ((F64Const value) (group (i64/high-bits value) (i64/low-bits value)))
      ((F32Eq) (group 91 0))
      ((F32Ne) (group 92 0))
      ((F32Lt) (group 93 0))
      ((F32Gt) (group 94 0))
      ((F32Le) (group 95 0))
      ((F32Ge) (group 96 0))
      ((F32Abs) (group 139 0))
      ((F32Neg) (group 140 0))
      ((F32Ceil) (group 141 0))
      ((F32Floor) (group 142 0))
      ((F32Trunc) (group 143 0))
      ((F32Nearest) (group 144 0))
      ((F32Sqrt) (group 145 0))
      ((F32Add) (group 146 0))
      ((F32Sub) (group 147 0))
      ((F32Mul) (group 148 0))
      ((F32Div) (group 149 0))
      ((F32Min) (group 150 0))
      ((F32Max) (group 151 0))
      ((F32CopySign) (group 152 0))
      ((F64Eq) (group 97 0))
      ((F64Ne) (group 98 0))
      ((F64Lt) (group 99 0))
      ((F64Gt) (group 100 0))
      ((F64Le) (group 101 0))
      ((F64Ge) (group 102 0))
      ((F64Abs) (group 153 0))
      ((F64Neg) (group 154 0))
      ((F64Ceil) (group 155 0))
      ((F64Floor) (group 156 0))
      ((F64Trunc) (group 157 0))
      ((F64Nearest) (group 158 0))
      ((F64Sqrt) (group 159 0))
      ((F64Add) (group 160 0))
      ((F64Sub) (group 161 0))
      ((F64Mul) (group 162 0))
      ((F64Div) (group 163 0))
      ((F64Min) (group 164 0))
      ((F64Max) (group 165 0))
      ((F64CopySign) (group 166 0))
      ((F32ConvertI32S) (group 178 0))
      ((F32ConvertI32U) (group 179 0))
      ((F32ConvertI64S) (group 180 0))
      ((F32ConvertI64U) (group 181 0))
      ((F32DemoteF64) (group 182 0))
      ((F64ConvertI32S) (group 183 0))
      ((F64ConvertI32U) (group 184 0))
      ((F64ConvertI64S) (group 185 0))
      ((F64ConvertI64U) (group 186 0))
      ((F64PromoteF32) (group 187 0))
      ((I32ReinterpretF32) (group 188 0))
      ((I64ReinterpretF64) (group 189 0))
      ((F32ReinterpretI32) (group 190 0))
      ((F64ReinterpretI64) (group 191 0))
      ((I64Const value) (group (i64/high-bits value) (i64/low-bits value)))
      ((I32TruncSatF32S) (group 252 0))
      ((I32TruncSatF32U) (group 252 1))
      ((I32TruncSatF64S) (group 252 2))
      ((I32TruncSatF64U) (group 252 3))
      ((I64TruncSatF32S) (group 252 4))
      ((I64TruncSatF32U) (group 252 5))
      ((I64TruncSatF64S) (group 252 6))
      ((I64TruncSatF64U) (group 252 7))
      ((I32TruncF32S) (group 168 0))
      ((I32TruncF32U) (group 169 0))
      ((I32TruncF64S) (group 170 0))
      ((I32TruncF64U) (group 171 0))
      ((I64TruncF32S) (group 174 0))
      ((I64TruncF32U) (group 175 0))
      ((I64TruncF64S) (group 176 0))
      ((I64TruncF64U) (group 177 0))
      ((I32WrapI64) (group 167 0))
      ((I64ExtendI32S) (group 172 0))
      ((I64ExtendI32U) (group 173 0))
      ((I32Const value) (group 65 value))
      ((Throw index) (group 8 index))
      ((ThrowRef) (group 10 0))
      ((Unreachable) (group 0 0))
      ((Nop) (group 1 0))
      ((Return) (group 15 0))
      ((Drop) (group 26 0))
      ((Select) (group 27 0))
      ((RefNull heap) (report-heap 208 heap))
      ((RefIsNull) (group 209 0))
      ((RefFunc index) (group 210 index))
      ((RefEq) (group 211 0))
      ((RefAsNonNull) (group 212 0))
      ((BrOnCast pos depth source target) (do (group 24 pos) (group 24 depth) (report-ref 20 source) (report-ref 22 target)))
      ((BrOnCastFail pos depth source target) (do (group 25 pos) (group 25 depth) (report-ref 20 source) (report-ref 22 target)))
      ((BrOnCastDescEq pos depth source target) (do (group 37 pos) (group 37 depth) (report-ref 20 source) (report-ref 22 target)))
      ((BrOnCastDescEqFail pos depth source target) (do (group 38 pos) (group 38 depth) (report-ref 20 source) (report-ref 22 target)))
      ((AnyConvertExtern) (group 26 0))
      ((ExternConvertAny) (group 27 0))
      ((RefI31) (group 28 0))
      ((I31GetS) (group 29 0))
      ((I31GetU) (group 30 0))
      ((ArrayLen) (group 15 0))
      ((RefTest target) (report-ref 20 target))
      ((RefCast target) (report-ref 22 target))
      ((RefGetDesc ty) (group 34 ty))
      ((RefCastDescEq target) (report-ref 35 target))
      ((TypedSelect ty) (group 28 (kind ty)))
      ((I32Eqz) (group 69 0))
      ((I64Eqz) (group 80 0))
      ((I64Eq) (group 81 0))
      ((I64Ne) (group 82 0))
      ((I64LtS) (group 83 0))
      ((I64LtU) (group 84 0))
      ((I64GtS) (group 85 0))
      ((I64GtU) (group 86 0))
      ((I64LeS) (group 87 0))
      ((I64LeU) (group 88 0))
      ((I64GeS) (group 89 0))
      ((I64GeU) (group 90 0))
      ((I32Eq) (group 70 0))
      ((I32Ne) (group 71 0))
      ((I32LtS) (group 72 0))
      ((I32LtU) (group 73 0))
      ((I32GtS) (group 74 0))
      ((I32GtU) (group 75 0))
      ((I32LeS) (group 76 0))
      ((I32LeU) (group 77 0))
      ((I32GeS) (group 78 0))
      ((I32GeU) (group 79 0))
      ((I32Clz) (group 103 0))
      ((I32Ctz) (group 104 0))
      ((I32Popcnt) (group 105 0))
      ((I64Add) (group 124 0))
      ((I64Sub) (group 125 0))
      ((I64Mul) (group 126 0))
      ((I64DivS) (group 127 0))
      ((I64DivU) (group 128 0))
      ((I64RemS) (group 129 0))
      ((I64RemU) (group 130 0))
      ((I64And) (group 131 0))
      ((I64Or) (group 132 0))
      ((I64Xor) (group 133 0))
      ((I64Shl) (group 134 0))
      ((I64ShrS) (group 135 0))
      ((I64ShrU) (group 136 0))
      ((I64Rotl) (group 137 0))
      ((I64Rotr) (group 138 0))
      ((I64Clz) (group 121 0))
      ((I64Ctz) (group 122 0))
      ((I64Popcnt) (group 123 0))
      ((I64Extend8S) (group 194 0))
      ((I64Extend16S) (group 195 0))
      ((I64Extend32S) (group 196 0))
      ((I32Add) (group 106 0))
      ((I32Sub) (group 107 0))
      ((I32Mul) (group 108 0))
      ((I32DivS) (group 109 0))
      ((I32DivU) (group 110 0))
      ((I32RemS) (group 111 0))
      ((I32RemU) (group 112 0))
      ((I32And) (group 113 0))
      ((I32Or) (group 114 0))
      ((I32Xor) (group 115 0))
      ((I32Shl) (group 116 0))
      ((I32ShrS) (group 117 0))
      ((I32ShrU) (group 118 0))
      ((I32Rotl) (group 119 0))
      ((I32Rotr) (group 120 0))
      ((I32Extend8S) (group 192 0))
      ((I32Extend16S) (group 193 0))
      ((End) (group 11 0))))))
(fn/private instructions [(b byte-array/T) (at i32/T) (length i32/T)] (pair/T i32/T i32/T)
  (match (wasm/body-instructions b (new wasm/CodeBody at length))
    ((Ok xs) (do (report-instructions xs)
      (pair/make 0 0)))
    ((Err (Locals _)) (pair/make 1 at))
    ((Err (Read (UnexpectedEnd pos))) (pair/make 2 pos))
    ((Err (Read (LengthOverflow pos))) (pair/make 3 pos))
    ((Err (Read (LengthTooLong pos))) (pair/make 4 pos))
    ((Err (UnsupportedOpcode pos)) (pair/make 5 pos))
    ((Err (TrailingBytes pos)) (pair/make 6 pos))
    ((Err (UnexpectedElse pos)) (pair/make 9 pos))
    ((Err (InvalidFenceFlags pos)) (pair/make 16 pos))
    ((Err (InvalidLaneIndex pos)) (pair/make 15 pos))
    ((Err (InvalidCastFlags pos)) (pair/make 13 pos))
    ((Err (InvalidCatchClause pos)) (pair/make 14 pos))
    ((Err (InvalidResumeHandler pos)) (pair/make 12 pos))
    ((Err (InvalidMemoryFlags pos)) (pair/make 11 pos))
    ((Err (InvalidBlockType pos)) (pair/make 10 pos))
    ((Err (InvalidSelectArity pos)) (pair/make 7 pos))
    ((Err (UnsupportedValueType pos)) (pair/make 8 pos))
    (_ (pair/make -1 -1))))
(export/values "instructions" instructions)
(fn/private locals [(b byte-array/T) (at i32/T) (length i32/T)] (pair/T i32/T i32/T)
  (match (wasm/body-locals b (new wasm/CodeBody at length))
    ((Ok l) (do
      (list/fold (get l groups) () (lambda [acc g] (group (get g count) (kind (get g type)))))
      (pair/make (get l count) (get l instructions-offset))))
    ((Err (TooManyLocals pos)) (pair/make -2 pos))
    ((Err (UnsupportedValueType pos)) (pair/make -3 pos))
    ((Err (Read (UnexpectedEnd pos))) (pair/make -4 pos))
    ((Err (Read (PayloadOutOfBounds pos))) (pair/make -5 pos))
    (_ (pair/make -6 -1))))
(export/values "locals" locals)
(fn/private signature [(b byte-array/T) (at i32/T) (end i32/T)] (pair/T i32/T i32/T)
  (match (wasm/function-type b at end)
    ((Ok entry)
      (let [sig next] entry
        (do
          (list/fold (get sig parameters) () (lambda [acc ty] (group 0 (kind ty))))
          (list/fold (get sig results) () (lambda [acc ty] (group 1 (kind ty))))
          (pair/make 0 next))))
    ((Err (ExpectedFunction pos)) (pair/make 1 pos))
    ((Err (UnsupportedValueType pos)) (pair/make 2 pos))
    ((Err (Read (UnexpectedEnd pos))) (pair/make 3 pos))
    ((Err (Read (PayloadOutOfBounds pos))) (pair/make 4 pos))
    ((Err (Read (LengthOverflow pos))) (pair/make 5 pos))
    (_ (pair/make -1 -1))))
(export/values "signature" signature)
(fn/private field [(f wasm/FieldType)] unit/T
  (group (if (get f mutable) 1 0)
    (match (get f storage)
      ((I8) 120) ((I16) 119) ((Value ty) (kind ty)))))
(fn/private composite [(b byte-array/T) (at i32/T) (end i32/T)] (pair/T i32/T i32/T)
  (match (wasm/composite-type b at end)
    ((Ok entry) (let [ty next] entry
      (let tag (match ty
        ((Array f) (do (field f) 94))
        ((Struct fields) (do (list/fold fields () (lambda [acc f] (field f))) 95))
        ((Continuation index) (do (group index 93) 93))
        ((Function _) 96))
        (pair/make tag next))))
    ((Err (UnsupportedComposite pos)) (pair/make -1 pos))
    ((Err (InvalidMutability pos)) (pair/make -2 pos))
    ((Err (Read (UnexpectedEnd pos))) (pair/make -3 pos))
    ((Err (UnsupportedValueType pos)) (pair/make -4 pos))
    (_ (pair/make -5 -1))))
(export/values "composite" composite)`
  const groups = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    test: {group: (count, kind) => groups.push([count >>> 0, kind])},
  }).exports
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  const section = (id, payload) => [id, ...unsignedLeb(payload.length), ...payload]
  const framed = (payload, id = 3) => [...header, ...section(id, payload), ...section(0, [0])]
  function input(bytes) {
    const b = api.buffer(bytes.length)
    bytes.forEach((value, i) => api.put(b, i, value))
    return b
  }
  function read(bytes) {
    const entries = api.decode(input(bytes))
    return Array.from({length: api.length(entries)}, (_, i) => api.at(entries, i) >>> 0)
  }
  const valid = Uint8Array.from([...header,
    ...section(1, [3, 96, 1, 127, 1, 127, 96, 0, 1, 126, 96, 0, 1, 127]),
    ...section(2, [1, 1, 109, 1, 102, 0, 0]),
    ...section(3, [3, 2, 1, 2]),
    ...section(10, [3, 4, 0, 65, 1, 11, 4, 0, 66, 2, 11, 4, 0, 65, 3, 11])])
  assert.ok(WebAssembly.validate(valid))
  assert.deepEqual(read(valid), [2, 1, 2])
  assert.deepEqual(read(header), [])
  assert.deepEqual(read(framed([0])), [])
  assert.deepEqual(read(framed([2, 128, 0, ...unsignedLeb(0xffffffff)])), [0, 0xffffffff])
  for (const [payload, expected] of [
    [[], [1, 10]], [[128], [1, 11]], [[1, 128], [1, 12]], [[0, 0], [4, 11]],
    [[1, 0, 0], [4, 12]], [[1, 128, 128, 128, 128, 128], [2, 15]],
    [[1, 128, 128, 128, 128, 16], [3, 15]], [unsignedLeb(0xffffffff), [1, 15]],
  ]) assert.deepEqual(api.failure(input(framed(payload))), expected)
  assert.deepEqual(api.failure(input([...header, 3, 1, 0, 3, 1, 0])), [5, 11])
  const many = Array(50_000).fill(1)
  assert.deepEqual(read(framed([...unsignedLeb(many.length), ...many])), many)

  function bounds(bytes) {
    const bodies = api.bodies(input(bytes))
    return Array.from({length: api['body-count'](bodies)}, (_, i) => api.bounds(bodies, i))
  }
  // Put a valid end byte beyond the declared span to catch cross-body reads.
  function instructions(body, expected, status = [0, 0]) {
    groups.length = 0
    assert.deepEqual(api.instructions(input([99, ...body, 11]), 1, body.length), status)
    assert.deepEqual(groups, expected)
    groups.length = 0
  }
  instructions([1, 1, 127, 32, 128, 1, 65, 127, 106, 11],
    [[32, 128], [65, -1], [106, 0], [11, 0]])
  {
    const lanes = [11, 0, 128, 255, 253, 12, 5, 64, 1, 2, 3, 4, 127, 254, 129, 11]
    const binary = execFileSync('wasm-tools', ['parse'], {input:
      `(module (func (result v128) v128.const i8x16 ${lanes.join(' ')}))`})
    assert.ok(WebAssembly.validate(binary))
    const [[at, size]] = bounds(binary)
    const expected = [...lanes.map(byte => [253, byte]), [11, 0]]
    instructions(binary.subarray(at, at + size), expected)
    for (const prefix of [[253, 12], [253, 140, 128, 128, 128, 0]]) {
      const body = [0, ...prefix, ...lanes]
      for (let n = 2; n <= body.length; n++) {
        instructions(body.slice(0, n), [], [2, n + 1])
      }
      instructions([...body, 11], expected)
      instructions([...body, 11, 11], [], [6, body.length + 2])
    }
    const mask = [31, 0, 1, 16, 17, 2, 15, 30, 11, 5, 22, 3, 4, 4, 5, 6]
    for (const prefix of [[253, 13], [253, 141, 0]]) {
      instructions([0, ...prefix, ...mask, 11], [[253, 13], ...mask.map(x => [253, x]), [11, 0]])
      for (let i = 0; i < 16; i++) {
        const at = prefix.length + 2 + i
        instructions([0, ...prefix, ...mask.slice(0, i)], [], [2, at])
        instructions([0, ...prefix, ...mask.with(i, i % 2 ? 255 : 32), 11], [], [15, at])
      }
    }
    instructions([0, 253, 14, 253, 128, 2, 11], [[253, 14], [253, 256], [11, 0]])
    for (const [shape, base] of [35, 45, 55, 214, 65, 71].entries()) {
      const comparisons = shape < 3 ? [0, 1, 2, 6, 3, 7, 4, 8, 5, 9] : [0, 1, 2, 3, 4, 5]
      for (const [index, cmp] of comparisons.entries()) {
        const op = base + index
        instructions([0, 253, op | 128, (op >> 7) | 128, 0, 11], [[shape, cmp], [11, 0]])
      }
    }
    for (const op of [...Array.from({length: 12}, (_, i) => i), 92, 93]) {
      instructions([0, 253, op + 128, 0, 64, 2, 128, 128, 128, 128, 16, 11],
        [[op, 2], [0, 0], [op, 1], [11, 0]])
    }
    for (let op = 84; op <= 91; op++) {
      const limit = 16 >> (op & 3)
      const prefix = [0, 253, op + 128, 0, 64, 1, 19]
      for (let size = 4; size <= prefix.length; size++) instructions(prefix.slice(0, size), [], [2, size + 1])
      for (const lane of [0, limit - 1]) instructions([...prefix, lane, 11],
        [[op, 1], [0, 19], [op, 0], [253, lane], [11, 0]])
      for (const lane of [limit, 255]) instructions([...prefix, lane, 11], [], [15, prefix.length + 1])
    }
    checkAtomicEncodings(instructions)
    checkLaneEncodings(instructions)
    const counts = [16, 16, 16, 8, 8, 8, 4, 4, 2, 2, 4, 4, 2, 2]
    for (const [index, count] of counts.entries()) {
      const code = index + 21
      for (const prefix of [[253, code], [253, code + 128, 0]]) {
        const at = prefix.length + 2
        instructions([0, ...prefix], [], [2, at])
        for (const lane of [0, count - 1]) {
          instructions([0, ...prefix, lane, 11], [[code, lane], [11, 0]])
        }
        for (const lane of [count, 128, 255]) instructions([0, ...prefix, lane, 0, 11], [], [15, at])
      }
    }
    for (const op of [15, 16, 17, 18, 19, 20, 77, 78, 79, 80, 81, 82, 83]) {
      instructions([0, 253, op + 128, 0, 11], [[253, op], [11, 0]])
    }
    for (const sub of [[154, 1], [226, 1], [148, 2]]) instructions([0, 253, ...sub, 11], [], [5, 2])
    instructions([0, 253, 140, 128, 128, 128, 16], [], [3, 7])
    instructions([0, 253, 140, 128, 128, 128, 128], [], [4, 7])
  }
  for (const [opcode, width] of [[67, 4], [68, 8]]) {
    for (let available = 0; available < width; available++) {
      instructions([0, opcode, ...Array(available).fill(255)], [], [2, 3 + available])
    }
  }
  const floatComparisons = [91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102]
  instructions([0, ...floatComparisons, 11], [...floatComparisons, 11].map(opcode => [opcode, 0]))
  const floatUnary = [141, 142, 143, 144, 145, 155, 156, 157, 158, 159]
  instructions([0, ...floatUnary, 11], [...floatUnary, 11].map(opcode => [opcode, 0]))
  const floatArithmetic = [146, 147, 148, 149, 150, 151, 160, 161, 162, 163, 164, 165]
  instructions([0, ...floatArithmetic, 11], [...floatArithmetic, 11].map(opcode => [opcode, 0]))
  instructions([0, 67, 1, 0, 128, 255, 188, 11], [[67, -8388607], [188, 0], [11, 0]])
  instructions([0, 68, 1, 0, 0, 0, 0, 0, 240, 255, 189, 11], [[0xfff00000, 1], [189, 0], [11, 0]])
  instructions([0, 66, ...Array(9).fill(128), 127, 167, 11], [[0x80000000, 0], [167, 0], [11, 0]])
  instructions([0, 66, ...Array(9).fill(255), 0, 11], [[2147483647, -1], [11, 0]])
  instructions([0, 66, ...Array(9).fill(255), 127, 11], [[0xffffffff, -1], [11, 0]])
  for (const last of [1, 126, 128, 255]) {
    instructions([0, 66, ...Array(9).fill(128), last], [], [last < 128 ? 3 : 4, 12])
  }
  instructions([0, 66, 128], [], [2, 4])
  for (const [encoded, value] of [
    [[0xff, 0xff, 0xff, 0xff, 7], 2147483647],
    [[0x80, 0x80, 0x80, 0x80, 120], -2147483648],
    [[0xff, 0xff, 0xff, 0xff, 127], -1], [[0x80, 0], 0],
  ]) instructions([0, 65, ...encoded, 11], [[65, value], [11, 0]])
  instructions([0, 4, 64, 2, 127, 3, 128, 1, 1, 11, 11, 5, 3, 99, 0, 11, 11, 11],
    [[4, 64], [2, 127], [403, 128], [1, 0], [11, 0], [11, 0], [5, 0], [3, 0], [11, 0], [11, 0], [11, 0]])
  for (const opcode of [2, 3]) {
    instructions([0, 4, 64, opcode, 64, 5, 11, 11, 11], [], [9, 6])
    instructions([0, opcode, 64, 11], [], [2, 5])
    instructions([0, opcode, 128], [], [2, 4])
  }
  instructions([0, 4, 127, 4, 64, 11, 5, 4, 99, 0, 5, 11, 11, 1, 11],
    [[4, 127], [4, 64], [11, 0], [5, 0], [4, 0], [5, 0], [11, 0], [11, 0], [1, 0], [11, 0]])
  for (const [encoded, index] of [[[0], 0], [[0xff, 0], 127], [[255, 255, 255, 255, 15], -1]]) {
    instructions([0, 4, ...encoded, 11, 11], [[404, index], [11, 0], [11, 0]])
  }
  for (const [body, status] of [
    [[0, 5, 11], [9, 2]], [[0, 4, 64, 5, 5, 11, 11], [9, 5]],
    [[0, 4, 64, 11], [2, 5]], [[0, 4], [2, 3]], [[0, 4, 99], [2, 4]],
    [[0, 4, 255, 127], [10, 3]], [[0, 4, 128, 128, 128, 128, 16], [3, 7]],
    [[0, 4, 64, 11, 11, 1], [6, 6]],
  ]) instructions(body, [], status)
  instructions([0, 6, 127, 65, 42, 7, 129, 1, 1, 7, 3, 25, 6, 64, 11, 11, 11],
    [[6, 127], [65, 42], [7, 129], [1, 0], [7, 3], [25, 0], [6, 64], [11, 0], [11, 0], [11, 0]])
  instructions([0, 6, 64, 25, 7, 0, 11, 11], [], [14, 5])
  instructions([0, 6, 64, 7, 129], [], [2, 6])
  instructions([0, 6, 64, 24, 0, 11], [], [5, 4])
  instructions([0, 31, 64, 4, 0, 2, 0, 1, 3, 1, 2, 2, 3, 3, 1, 11, 11],
    [[31, 64], [0, 2], [0, 0], [1, 3], [1, 1], [2, 2], [3, 3], [1, 0], [11, 0], [11, 0]])
  instructions([0, 31, 64, 1, 4, 11], [], [14, 5])
  instructions([0, 31, 64, 1, 0, 129], [], [2, 7])
  instructions([0, 31, 64, 0, 5, 11], [], [9, 5])
  instructions([0, 10, 11], [[10, 0], [11, 0]])
  instructions([0, 8, 129, 1, 11], [[8, 129], [11, 0]])
  instructions([0, 8, 128], [], [2, 4])
  instructions([0, 28, 129, 0, 127, 28, 1, 126, 28, 1, 99, 5, 11],
    [[28, 127], [28, 126], [28, 5], [11, 0]])
  for (const [body, status] of [
    [[0, 28], [2, 3]], [[0, 28, 128], [2, 4]], [[0, 28, 1], [2, 4]],
    [[0, 28, 1, 99], [2, 5]], [[0, 28, 0], [7, 3]], [[0, 28, 2, 127, 127], [7, 3]],
    [[0, 28, 1, 0], [8, 4]], [[0, 28, 128, 128, 128, 128, 16], [3, 7]],
  ]) instructions(body, [], status)
  for (const sub of [20, 21, 22, 23, 35, 36]) {
    instructions([0, 251, sub, 108, 1, 11], [[sub, 108], [1, 0], [11, 0]])
    instructions([0, 251, sub | 128, 0, 255, 0, 11], [[256 + sub, 127], [11, 0]])
    instructions([0, 251, sub, 255, 255, 255, 255, 15, 11], [[256 + sub, -1], [11, 0]])
    instructions([0, 251, sub, 98, 128, 1, 11], [[512 + sub, 128], [11, 0]])
    instructions([0, 251, sub], [], [2, 4])
    instructions([0, 251, sub, 128], [], [2, 5])
    instructions([0, 251, sub, 98], [], [2, 5])
    instructions([0, 251, sub, 125], [], [8, 4])
    instructions([0, 251, sub, 128, 128, 128, 128, 16], [], [3, 8])
  }
  instructions([0, 251, 143, 0, 11], [[15, 0], [11, 0]])
  instructions([0, 251, 154, 0, 251, 27, 11], [[26, 0], [27, 0], [11, 0]])
  instructions([0, 251, 28, 251, 157, 0, 251, 30, 11], [[28, 0], [29, 0], [30, 0], [11, 0]])
  instructions([0, 251, 128], [], [2, 4])
  for (const op of [24, 25, 37, 38]) {
    for (let flags = 0; flags < 4; flags++) {
      instructions([0, 1, 251, op | 128, 0, flags, 129, 1, 108, 255, 0, 11],
        [[1, 0], [op, 3], [op, 129], [20 + (flags & 1), 108], [278 + (flags >> 1), 127], [11, 0]])
    }
    instructions([0, 251, op, 3, ...unsignedLeb(0xffffffff), 98, 128, 1, 98, 129, 1, 11],
      [[op, 2], [op, -1], [533, 128], [535, 129], [11, 0]])
    for (const [tail, status] of [
      [[], [2, 4]], [[4], [13, 4]], [[128, 0], [13, 4]], [[0], [2, 5]],
      [[0, 128], [2, 6]], [[0, 0], [2, 6]], [[0, 0, 128], [2, 7]],
      [[0, 0, 108], [2, 7]], [[0, 0, 108, 98], [2, 8]],
      [[0, 0, 125], [8, 6]], [[0, 0, 108, 125], [8, 7]],
      [[0, 0, 108, 128, 128, 128, 128, 16], [3, 11]],
    ]) instructions([0, 251, op, ...tail], [], status)
  }
  // Both paths of this multi-value cast branch carry the first operand alongside the tested reference.
  // Dropping the latter exposes it.
  for (const [mnemonic, op] of [['br_on_cast', 24], ['br_on_cast_fail', 25]]) {
    const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
      (func (export "first") (param anyref anyref) (result anyref)
        (block (result anyref anyref)
          local.get 0 local.get 1
          ${mnemonic} 0 (ref null any) (ref i31))
        drop))`})
    const first = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.first
    assert.equal(first(42, 7), 42)
    assert.equal(first(42, null), 42)
    const [[at, length]] = bounds(binary)
    const offset = binary.indexOf(Buffer.from([251, op]), at)
    assert.ok(offset >= at && offset < at + length)
    groups.length = 0
    assert.deepEqual(api.instructions(input(binary), at, length), [0, 0])
    const branch = groups.findIndex(([kind]) => kind === op)
    assert.ok(branch >= 0)
    assert.deepEqual(groups.slice(branch, branch + 4), [[op, offset], [op, 0], [21, 110], [22, 108]])
    groups.length = 0
  }
  instructions([0, 208, 112, 209, 210, 128, 1, 212, 211, 11],
    [[208, 112], [209, 0], [210, 128], [212, 0], [211, 0], [11, 0]])
  instructions([0, 208, 255, 0, 208, 98, 128, 1, 11], [[464, 127], [720, 128], [11, 0]])
  instructions([0, 210, 255, 255, 255, 255, 15, 11], [[210, -1], [11, 0]])
  for (const [body, status] of [
    [[0, 208], [2, 3]], [[0, 208, 128], [2, 4]], [[0, 208, 98], [2, 4]],
    [[0, 208, 125], [8, 3]], [[0, 208, 128, 128, 128, 128, 16], [3, 7]],
    [[0, 210, 128], [2, 4]], [[0, 210, 128, 128, 128, 128, 16], [3, 7]],
  ]) instructions(body, [], status)
  for (const opcode of [20, 21, 213, 214]) {
    instructions([0, opcode, 129, 1, 11], [[opcode, 129], [11, 0]])
    instructions([0, opcode, 128], [], [2, 4])
    instructions([0, opcode, 128, 128, 128, 128, 16], [], [3, 7])
  }
  for (const op of [224, 226]) {
    instructions([0, op, ...unsignedLeb(0xffffffff), 11], [[op, -1], [11, 0]])
    instructions([0, op, 128], [], [2, 4])
    instructions([0, op, 255, 255, 255, 255, 16], [], [3, 7])
  }
  for (const op of [225, 230]) {
    instructions([0, op, 129, 1, 130, 2, 11], [[op, 129], [op, 258], [11, 0]])
    instructions([0, op], [], [2, 3])
    instructions([0, op, 3, 128], [], [2, 5])
    instructions([0, op, 3, 128, 128, 128, 128, 128], [], [4, 8])
  }
  for (const op of [227, 228, 229]) {
    const indices = op === 228 ? [1, 9] : [1]
    const prefix = [0, op, ...indices]
    const next = 1 + prefix.length
    instructions([...prefix, 0, 11], [...indices.map(i => [op, i]), [11, 0]])
    instructions([...prefix, 2, 1, 129, 1, 0, 3, 130, 1, 11],
      [...indices.map(i => [op, i]), [1, 129], [0, 3], [0, 130], [11, 0]])
    instructions([...prefix, 1, 2], [], [12, next + 1])
    instructions([...prefix, 128], [], [2, next + 1])
    instructions([...prefix, 1, 0, 3], [], [2, next + 3])
    instructions([...prefix, 1, 1], [], [2, next + 2])
    instructions([...prefix, ...unsignedLeb(0xffffffff)], [], [2, next + 5])
  }
  instructions([0, 252, 19, 252, 148, 0, 252, 21, 252, 22, 11],
    [[19, 2], [20, 4], [21, 7], [22, 9], [11, 0]])
  instructions([0, 252, 150], [], [2, 4])
  instructions([0, 252, 23], [], [5, 2])
  instructions([0, 251, 0, 129, 1, 251, 2, 129, 1, 130, 1, 11],
    [[251, 129], [251, 129], [2, 130], [11, 0]])
  instructions([0, 251, 0, 128], [], [2, 5])
  instructions([0, 251, 2, 1, 128], [], [2, 6])
  for (const opcode of [32, 33, 34]) {
    instructions([0, 251, opcode, 129, 1, 11], [[opcode, 129], [11, 0]])
    instructions([0, 251, opcode | 128, 0, ...unsignedLeb(0xffffffff), 11], [[opcode, -1], [11, 0]])
    instructions([0, 251, opcode], [], [2, 4])
    instructions([0, 251, opcode, 128], [], [2, 5])
    instructions([0, 251, opcode, 128, 128, 128, 128, 16], [], [3, 8])
  }

  {
    const aggregates = [
      ['struct.new', 0], ['struct.new_default', 0], ['struct.get', 0, 0],
      ['struct.get_s', 0, 1], ['struct.get_u', 0, 1], ['struct.set', 0, 0],
      ['array.new', 1], ['array.new_default', 1], ['array.new_fixed', 1, 3],
      ['array.new_data', 1, 0], ['array.new_elem', 3, 0], ['array.get', 1],
      ['array.get_s', 2], ['array.get_u', 2], ['array.set', 1], ['array.len'],
      ['array.fill', 1], ['array.copy', 1, 4], ['array.init_data', 1, 0], ['array.init_elem', 3, 0],
    ]
    // Unreachable supplies polymorphic operands without introducing extra type or field immediates.
    // Validate each instruction in its own body.
    const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
      (type (struct (field (mut i32)) (field i8)))
      (type (array (mut i32))) (type (array (mut i8)))
      (type (array (mut funcref))) (type (array i32))
      (data "data") (elem func)
      ${aggregates.map(parts => `(func unreachable ${parts.join(' ')} unreachable)`).join('\n')})`})
    assert.ok(WebAssembly.validate(binary))
    const bodies = bounds(binary)
    assert.equal(bodies.length, aggregates.length)
    for (const [code, [, ...args]] of aggregates.entries()) {
      const [at, size] = bodies[code]
      function report(fields) {
        if (!fields.length) return [[15, 0]]
        if (fields.length === 2) return [[251, fields[0]], [code, fields[1]]]
        return [[code || 251, fields[0]]]
      }
      instructions(binary.subarray(at, at + size), [[0, 0], ...report(args), [0, 0], [11, 0]])
      const fields = [0xffffffff, 0x80000001].slice(0, args.length)
      const body = [0, 251, code | 128, 0, ...fields.flatMap(unsignedLeb)]
      instructions([...body, 11], [...report(fields.map(n => n | 0)), [11, 0]])
      for (let n = 2; n < body.length; n++) instructions(body.slice(0, n), [], [2, n + 1])
    }
    instructions([0, 251, 10, 3, 128, 128, 128, 128, 16], [], [3, 9])
    instructions([0, 251, 10, 3, 128, 128, 128, 128, 128], [], [4, 9])
    // 0x0a is throw_ref only outside the GC prefix.
    instructions([0, 251, 10, 3, 0, 10, 11], [[251, 3], [10, 0], [10, 0], [11, 0]])
  }

  const wideOps = ['add128', 'sub128', 'mul-wide', 'mul-wide-unsigned']
  const wideSource = wideOps.map((op, i) => {
    const args = i < 2 ? ['a', 'b', 'c', 'd'] : ['a', 'b']
    return `(fn op${i} [${args.map(x => `(${x} i64/T)`).join(' ')}] i64/T
      (get (i64/${op} ${args.join(' ')}) ${i % 2 ? 'second' : 'first'}))`
  }).join('\n')
  const wideBinary = compile('(import std/pair)\n' + wideSource)
  execFileSync('wasm-tools', ['validate', '--features', 'wide-arithmetic'], {input: wideBinary})
  const wideInput = input(wideBinary)
  const wideBodies = bounds(wideBinary)
  for (const [i, op] of wideOps.entries()) {
    const locals = Array.from({length: i < 2 ? 4 : 2}, (_, n) => [32, n])
    const prefix = Buffer.from([0, ...locals.flat(), 252, 19 + i])
    const matches = wideBodies.filter(([at]) => wideBinary.subarray(at, at + prefix.length).equals(prefix))
    assert.equal(matches.length, 1, op)
    const [start, length] = matches[0]
    const opcodeAt = start + prefix.length - 2
    assert.deepEqual(api.instructions(wideInput, start, length), [0, 0])
    const events = groups.splice(0)
    const recordType = events[locals.length + 1][1]
    assert.deepEqual(events, [...locals, [19 + i, opcodeAt], [251, recordType],
      [251, recordType], [2, i % 2], [11, 0]], op)
  }
  const boundContinuation = execFileSync('wasm-tools', ['parse'], {input: boundContinuationWat})
  execFileSync('wasm-tools', ['validate', '--features', 'stack-switching'], {input: boundContinuation})
  groups.length = 0
  assert.deepEqual(api.instructions(input(boundContinuation), ...bounds(boundContinuation)[1]), [0, 0])
  assert.deepEqual(groups.splice(0), [[65, 42], [210, 0], [224, 2], [225, 2], [225, 3], [227, 3], [11, 0]])
  const nullableRefs = compile(`(fn same [(v (Nullable eq/T))] bool/T
    (if (ref/is-null v) (ref/is-null (ref/null eq/T))
      (ref/same (ref/require-non-null v) (ref/require-non-null v))))`)
  assert.deepEqual(api.instructions(input(nullableRefs), ...bounds(nullableRefs)[0]), [0, 0])
  assert.deepEqual(groups.splice(0), [
    [32, 0], [209, 0], [4, 127], [208, 109], [209, 0], [5, 0],
    [32, 0], [212, 0], [32, 0], [212, 0], [211, 0], [11, 0], [11, 0],
  ])
  const refModule = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $record (struct (field i32)))
    (func (param (ref null eq)) (result i32)
      local.get 0 ref.cast (ref null eq) ref.cast (ref $record) ref.test (ref struct))
    (func (param (ref null eq)) (result i32)
      local.get 0 ref.test (ref null array)))`})
  assert.ok(WebAssembly.validate(refModule))
  const refBodies = bounds(refModule)
  for (const [i, expected] of [
    [0, [[32, 0], [23, 109], [278, 0], [20, 107], [11, 0]]],
    [1, [[32, 0], [21, 106], [11, 0]]],
  ]) {
    assert.deepEqual(api.instructions(input(refModule), ...refBodies[i]), [0, 0])
    assert.deepEqual(groups.splice(0), expected)
  }
  const classify = compile('(fn classify [(v eq/T)] i32/T (match v ((array a) (do (eq/of-ref a) 1)) (_ 0)))')
  assert.deepEqual(api.instructions(input(classify), ...bounds(classify)[0]), [0, 0])
  const heapOps = groups.splice(0).filter(([op]) => op >= 20 && op <= 23)
  assert.deepEqual(heapOps, [[20, 106], [22, 106]])
  const tableSize = compile('(table first funcref 1) (table second funcref 3) (fn size [] i32/T (table/size second))')
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(tableSize)).exports.size(), 3)
  // Fix the table index independently of whether the compiler removes the unused first table.
  const indexedSize = execFileSync('wasm-tools', ['parse'], {input: `(module
    (table 1 funcref) (table 3 funcref) (func (result i32) table.size 1))`})
  assert.deepEqual(api.instructions(input(indexedSize), ...bounds(indexedSize)[0]), [0, 0])
  assert.deepEqual(groups.splice(0), [[16, 1], [11, 0]])
  assert.equal(api.expression(input(indexedSize), 0), 15)
  instructions([0, 252, 12, 128, 1, 129, 1, 252, 13, 130, 1, 11], [[128, 129], [13, 130], [11, 0]])
  instructions([0, 252, 14, 128, 1, 129, 1, 11], [[128, 129], [11, 0]])
  instructions([0, 252, 17, 128, 1, 11], [[17, 128], [11, 0]])
  instructions([0, 252, 143, 0, 128, 1, 11], [[15, 128], [11, 0]])
  instructions([0, 252, 15, 128, 128, 128, 128, 16], [], [3, 8])
  instructions([0, 252, 16, 0, 252, 144, 0, 128, 1, 11], [[16, 0], [16, 128], [11, 0]])
  instructions([0, 252, 16, 128, 128, 128, 128, 16], [], [3, 8])
  instructions([0, 252, 127], [], [5, 2])
  instructions([0, 252, 8, 128, 1, 129, 1, 252, 9, 130, 1, 11], [[128, 129], [252, 130], [11, 0]])
  instructions([0, 252, 10, 129, 1, 130, 1, 252, 11, 131, 1, 11], [[129, 130], [11, 131], [11, 0]])
  for (const tail of [[], [128], [8], [8, 128], [8, 1], [8, 1, 128], [9], [9, 128], [10], [10, 128], [10, 1], [10, 1, 128], [11], [11, 128], [12], [12, 128], [12, 1], [12, 1, 128], [13], [13, 128], [14], [14, 128], [14, 1], [14, 1, 128], [15], [15, 128], [16], [16, 128], [17], [17, 128]]) {
    instructions([0, 252, ...tail], [], [2, 3 + tail.length])
  }
  for (const op of [17, 19]) {
    instructions([0, op, 128, 1, 129, 1, 11], [[128, 129], [11, 0]])
    instructions([0, op, 128], [], [2, 4])
    instructions([0, op, 1, 128], [], [2, 5])
  }
  for (const op of [37, 38, 63, 64]) {
    instructions([0, op, 128, 1, 11], [[op, 128], [11, 0]])
    instructions([0, op, 128], [], [2, 4])
    instructions([0, op, 128, 128, 128, 128, 16], [], [3, 7])
  }
  for (let op = 40; op <= 62; op++) {
    instructions([0, op, 2, 0, 11], [[op, 0], [2, 0], [op, 0], [11, 0]])
    instructions([0, op, 65, 128, 1, ...unsignedLeb(0xffffffff), 11],
      [[op, 128], [1, -1], [op, 0], [11, 0]])
    instructions([0, op, 0, ...Array(9).fill(255), 1, 11], [[op, 0], [0, -1], [op, -1], [11, 0]])
    for (const suffix of [[], [128], [64], [64, 128], [64, 1], [1, 128], [64, 1, 128]]) {
      instructions([0, op, ...suffix], [], [2, 3 + suffix.length])
    }
    instructions([0, op, 128, 1, 0], [], [11, 3])
    instructions([0, op, 64, ...Array(4).fill(128), 16, 0], [], [3, 8])
    instructions([0, op, 2, ...Array(9).fill(128), 2], [], [3, 13])
    instructions([0, op, 2, ...Array(10).fill(128)], [], [4, 13])
  }
  const memoryModule = execFileSync('wasm-tools', ['parse'], {input: `(module
    (memory 1) (memory $other 1) (func (param i32)
      local.get 0 local.get 0 i32.load $other offset=8 i32.store align=2))`})
  const [[memoryAt, memoryLength]] = bounds(memoryModule)
  assert.deepEqual(api.instructions(input(memoryModule), memoryAt, memoryLength), [0, 0])
  assert.deepEqual(groups.splice(0), [[32, 0], [32, 0], [40, 1], [2, 8], [40, 0],
    [54, 0], [1, 0], [54, 0], [11, 0]])
  instructions([0, 35, 128, 1, 11], [[35, 128], [11, 0]])
  instructions([0, 35, 128], [], [2, 4])
  instructions([0, 14, 3, 128, 1, 0, 128, 1, 255, 255, 255, 255, 15, 11],
    [[14, 128], [14, 0], [14, 128], [414, -1], [11, 0]])
  instructions([0, 14, 0, 0, 11], [[414, 0], [11, 0]])
  for (const suffix of [[], [128], [0], [1, 128], [1, 0], [255, 255, 255, 255, 15]]) {
    instructions([0, 14, ...suffix], [], [2, 3 + suffix.length])
  }
  for (const op of [12, 13]) {
    instructions([0, op, 255, 255, 255, 255, 15, 11], [[op, -1], [11, 0]])
    instructions([0, op, 128], [], [2, 4])
  }
  instructions([0, 18, 128, 1, 1, 11], [[18, 128], [1, 0], [11, 0]])
  instructions([0, 18, 128], [], [2, 4])
  instructions([0, 16, 128], [], [2, 4])
  instructions([0, 16, 128, 1, 11], [[16, 128], [11, 0]])
  instructions([0, 36, 128], [], [2, 4])
  instructions([0, 36, 128, 1, 11], [[36, 128], [11, 0]])
  instructions([0, 192, 193, 11], [[192, 0], [193, 0], [11, 0]])
  instructions([0, 103, 104, 105, 11], [[103, 0], [104, 0], [105, 0], [11, 0]])
  instructions([0, 109, 110, 111, 112, 11], [[109, 0], [110, 0], [111, 0], [112, 0], [11, 0]])
  instructions([0, 113, 114, 115, 11], [[113, 0], [114, 0], [115, 0], [11, 0]])
  instructions([0, 116, 117, 118, 119, 120, 11],
    [[116, 0], [117, 0], [118, 0], [119, 0], [120, 0], [11, 0]])
  instructions([0, 11], [[11, 0]])
  for (const [body, status] of [
    [[0, 65, 128], [2, 4]], [[0, 32, 128], [2, 4]], [[0, 106], [2, 3]],
    [[0, 11, 11], [6, 3]], [[0, 255], [5, 2]], [[1, 1], [1, 1]],
    ...[8, 119, 128].map(last => [[0, 65, 128, 128, 128, 128, last], [last === 128 ? 4 : 3, 7]]),
  ]) instructions(body, [], status)
  const increment = compile('(fn increment [(n i32/T)] i32/T (+ n -1))')
  const [incrementBody] = bounds(increment)
  assert.deepEqual(api.instructions(input(increment), ...incrementBody), [0, 0])
  assert.deepEqual(groups.splice(0), [[32, 0], [65, -1], [106, 0], [11, 0]])
  const emittedText = () => groups.splice(0).map(([, unit]) => String.fromCharCode(unit)).join('')
  for (const imported of [false, true]) {
    const seed = imported ? '(import "h" "v" (global $seed i64))'
      : '(global $seed i64 (i64.const -9007199254740993))'
    const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "h" "unused" (global i32)) ${seed}
      (global $first i64 (global.get $seed)) (global $last i64 (global.get $first))
      (func (export "run") (result i64) global.get $last))`})
    assert.equal(api.expression(input(binary), 0), imported ? 8 : 0)
    if (imported) assert.deepEqual(groups.splice(0), [[8, 1]])
    else {
      const rebuilt = compile(`(fn run [] i64/T ${emittedText()})`)
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports.run(), -9007199254740993n)
    }
  }
  for (const width of [32, 64]) {
    const raw = execFileSync('wasm-tools', ['parse'], {input: `(module
      (global f${width} (f${width}.const -nan:0x42))
      (global f${width} (global.get 0)) (global f${width} (global.get 1))
      (func (result i${width}) global.get 2 i${width}.reinterpret_f${width}))`})
    assert.equal(api.expression(input(raw), 0), 0)
    const rebuilt = compile(`(fn run [] i${width}/T ${emittedText()})`)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports.run(),
      width === 32 ? -8388542 : -4503599627370430n)
  }
  for (const width of [32, 64]) {
    const bytes = execFileSync('wasm-tools', ['parse'], {input: `(module
      (import "h" "unused" (global i32)) (import "h" "seed" (global f${width}))
      (global f${width} (global.get 1)) (global f${width} (global.get 2))
      (func (result f${width}) global.get 3))`})
    assert.equal(api.expression(input(bytes), 0), 8)
    assert.deepEqual(groups.splice(0), [[8, 1]])
  }
  const hintedExpression = compile('(fn value [(x i32/T)] i32/T (if/unlikely (= x 0) 7 9))')
  assert.equal(api.expression(input(hintedExpression), 0), 0)
  assert.match(emittedText(), /\(if\/unlikely /)
  const pairedHints = execFileSync('wasm-tools', ['parse'], {input: String.raw`(module
    (func (param i32) (result i32)
      local.get 0 (@metadata.code.branch_hint "\01") if (result i32) i32.const 42 else i32.const 7 end)
    (@custom "metadata.code.instr_freq" (before code) "\01\00\01\03\01\10"))`})
  assert.equal(api.expression(input(pairedHints), 0), 0)
  assert.match(emittedText(), /\(if\/likely :frequency 16 /)
  const trap = Symbol('expected Wasm trap')
  function roundTrip(body, expectedSource, evaluate) {
    const original = compile(`(fn value [(x i32/T) (y i32/T)] i32/T ${body})`)
    checkRoundTrip(original, expectedSource, evaluate)
  }
  function checkRoundTrip(original, expectedSource, evaluate) {
    assert.equal(api.expression(input(original), 0), 0)
    const expression = emittedText()
    assert.equal(expression, expectedSource)
    const rebuilt = compile(`(fn value [(p0 i32/T) (p1 i32/T)] i32/T ${expression})`)
    const [raw, recovered] = [original, rebuilt].map(binary =>
      new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.value)
    const inputs = [-2147483648, -3, -1, 0, 1, 7, 31, 32, 127, 128, 32767, 32768,
      0x1234567f, 0x12345680, 0x12347fff, 0x12348000, 2147483647]
    for (const x of inputs) for (const y of inputs) {
      const expected = evaluate(x, y)
      if (expected === trap) {
        let cause
        assert.throws(() => raw(x, y), error => {
          cause = error.message
          return error instanceof WebAssembly.RuntimeError
        })
        assert.throws(() => recovered(x, y), {name: 'RuntimeError', message: cause})
      } else {
        assert.equal(raw(x, y), expected)
        assert.equal(recovered(x, y), expected)
      }
    }
  }
  const countTrailingZeros = x => x === 0 ? 32 : 31 - Math.clz32(x & -x)
  const countOnes = x => (x >>> 0).toString(2).replaceAll('0', '').length
  for (const [name, evaluate] of [
    ['count-leading-zeros', Math.clz32],
    ['count-trailing-zeros', countTrailingZeros],
    ['count-ones', countOnes],
    ['sign-extend-8', x => Number(BigInt.asIntN(8, BigInt(x)))],
    ['sign-extend-16', x => Number(BigInt.asIntN(16, BigInt(x)))],
  ]) roundTrip(`(i32/${name} x)`, `(i32/${name} p0)`, x => evaluate(x))
  roundTrip('(- x (i32/count-ones (i32/count-trailing-zeros y)))',
    '(i32/- p0 (i32/count-ones (i32/count-trailing-zeros p1)))',
    (x, y) => (x - countOnes(countTrailingZeros(y))) | 0)
  roundTrip('(+ x (+ -2147483648 y))', '(i32/+ p0 (i32/+ -2147483648 p1))',
    (x, y) => (x + y - 2147483648) | 0)
  roundTrip('(- (* x y) (- x (+ y 1)))', '(i32/- (i32/* p0 p1) (i32/- p0 (i32/+ p1 1)))',
    (x, y) => (Math.imul(x, y) - (x - (y + 1))) | 0)
  roundTrip('(i32/^ (i32/& x y) (i32/| x -8))', '(i32/^ (i32/& p0 p1) (i32/| p0 -8))',
    (x, y) => (x & y) ^ (x | -8))
  for (const [op, evaluate] of [
    ['/', (x, y) => y === 0 || (x === -2147483648 && y === -1) ? trap : (x / y) | 0],
    ['div-unsigned', (x, y) => y === 0 ? trap : ((x >>> 0) / (y >>> 0)) | 0],
    ['%', (x, y) => y === 0 ? trap : (x % y) | 0],
    ['rem-unsigned', (x, y) => y === 0 ? trap : ((x >>> 0) % (y >>> 0)) | 0],
    ['<<', (x, n) => x << n],
    ['>>', (x, n) => x >> n],
    ['>>>', (x, n) => (x >>> n) | 0],
    ['rotate-left', (x, n) => (x << n) | (x >>> (32 - n))],
    ['rotate-right', (x, n) => (x >>> n) | (x << (32 - n))],
  ]) roundTrip(`(i32/${op} x y)`, `(i32/${op} p0 p1)`, evaluate)
  function rawFunction(body) {
    return Uint8Array.from([...header, ...section(1, [1, 96, 2, 127, 127, 1, 127]),
      ...section(3, [1, 0]), ...section(7, [1, 5, ...Buffer.from('value'), 0, 0]),
      ...section(10, [1, ...unsignedLeb(body.length), ...body])])
  }
  for (const heap of [109, 111, 112, 0]) {
    checkRoundTrip(rawFunction([0, 208, heap, 209, 11]), '1', () => 1)
  }
  checkRoundTrip(rawFunction([0, 208, 109, 65, 1, 32, 0, 109, 26, 209, 11]),
    '(let/* [(v3 (i32// 1 p0))] 1)', x => x === 0 ? trap : 1)
  for (const [left, right] of [[109, 109], [108, 106], [107, 113]]) {
    checkRoundTrip(rawFunction([0, 208, left, 208, right, 211, 11]), '1', () => 1)
  }
  for (const heap of [110, 111, 112, 114, 115, 105, 104, 116, 117, 0, 31]) {
    for (const [left, right] of [[heap, 109], [109, heap]]) {
      assert.equal(expressionStatus([0, 208, left, 208, right, 211, 11]), 7)
    }
  }
  for (const values of [[], [208, 109]]) assert.equal(expressionStatus([0, ...values, 211, 11]), 4)
  assert.equal(expressionStatus([0, 65, 0, 208, 109, 211, 11]), 7)
  for (const [opcode, expected] of [[20, 0], [21, 1]]) {
    for (const [source, target] of [[107, 106], [113, 109], [112, 0], [114, 111]]) {
      checkRoundTrip(rawFunction([0, 208, source, 251, opcode, target, 11]), String(expected), () => expected)
    }
    for (const [source, target] of [[109, 111], [111, 109], [0, 106], [109, 31], [31, 109], [104, 104]]) {
      assert.equal(expressionStatus([0, 208, source, 251, opcode, target, 11]), 7)
    }
    assert.equal(expressionStatus([0, 251, opcode, 109, 11]), 4)
    assert.equal(expressionStatus([0, 65, 0, 251, opcode, 109, 11]), 7)
  }
  for (const [source, target] of [[110, 107], [113, 106], [112, 0], [114, 111]]) {
    checkRoundTrip(rawFunction([0, 208, source, 251, 23, target, 209, 11]), '1', () => 1)
    checkRoundTrip(rawFunction([0, 208, source, 251, 22, target, 26, 65, 7, 11]),
      '(do (ref/cast i31/T (ref/null eq/T)) (trap))', () => trap)
  }
  // The cast changes the static type consumed by ref.eq.
  checkRoundTrip(rawFunction([0, 208, 110, 251, 23, 107, 208, 109, 211, 11]), '1', () => 1)
  assert.equal(expressionStatus([0, 208, 109, 251, 23, 110, 208, 109, 211, 11]), 7)
  for (const opcode of [22, 23]) {
    for (const [source, target] of [[109, 111], [111, 109], [109, 31], [31, 109], [104, 104]]) {
      assert.equal(expressionStatus([0, 208, source, 251, opcode, target, 209, 11]), 7)
    }
    assert.equal(expressionStatus([0, 251, opcode, 109, 209, 11]), 4)
    assert.equal(expressionStatus([0, 65, 0, 251, opcode, 109, 209, 11]), 7)
  }
  checkRoundTrip(rawFunction([0, 210, 0, 212, 209, 11]), '0', () => 0)
  // An exported function already has declaration evidence.
  // Its recovery can proceed even when an unrelated element contains an unsupported GC opcode.
  const exportedRef = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $record (struct))
    (elem (ref $record) (item (struct.new $record)))
    (func $f (export "value") (param i32 i32) (result i32) ref.func $f ref.is_null))`})
  checkRoundTrip(exportedRef, '0', () => 0)
  for (const [init, expected] of [['ref.func $value', 0], ['ref.null $f', 1]]) {
    const module = execFileSync('wasm-tools', ['parse'], {input: `(module
      (type $f (func (param i32 i32) (result i32)))
      (global $root (ref null $f) (${init}))
      (global $alias (ref null $f) (global.get $root))
      (func $value (export "value") (type $f) global.get $alias ref.is_null))`})
    assert.equal(api.expression(input(module), 0), 0)
    const expression = emittedText()
    const rebuilt = compile(`(fn value [(p0 i32/T) (p1 i32/T)] i32/T ${expression})`)
    for (const binary of [module, rebuilt]) {
      const {value} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.equal(value(0, 0), expected)
    }
  }
  for (const declaration of [
    '(global (mut funcref) (ref.func $target))',
    '(table 0 funcref) (table 1 (ref func) (ref.func $target))',
    '(type $box (struct (field funcref))) (global (ref $box) (struct.new $box (ref.func $target)))',
    '(type $array (array funcref)) (global (ref $array) (array.new_fixed $array 1 (ref.func $target)))',
  ]) {
    for (const referenced of ['$target', '$other']) {
      const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
        (func (export "value") (param i32 i32) (result i32) ref.func ${referenced} ref.is_null)
        (func $target) (func $other)
        (global i64 (i64.const -9223372036854775808))
        (global v128 (v128.const i32x4 0x0b02d2 0 0 0))
        ${declaration})`})
      if (referenced === '$target') checkRoundTrip(binary, '0', () => 0)
      else {
        assert.equal(WebAssembly.validate(binary), false)
        assert.equal(api.expression(input(binary), 0), 7)
      }
    }
  }
  // Neither a bad table prefix nor an incomplete section supplies evidence.
  for (const bad of [section(4, [1, 64, 1, 112, 0, 0, 210, 1, 11]),
    section(6, [1, 112, 0, 210, 1]), section(6, [1, 112, 0, 210, 1, 11, 0])]) {
    const bytes = Uint8Array.from([...header, ...section(1, [1, 96, 0, 1, 127]),
      ...section(3, [2, 0, 0]), ...bad, ...section(10, [2, 5, 0, 210, 1, 209, 11, 4, 0, 65, 0, 11])])
    assert.equal(api.expression(input(bytes), 0), 7)
  }
  for (const suffix of [[11], [69, 11], [33, 0, 65, 0, 11]]) {
    assert.equal(api.expression(input(rawFunction([0, 210, 0, ...suffix])), 0), 7)
  }
  const refModuleWith = (index, elem) => {
    const body = [0, 210, index, 209, 11]
    return Uint8Array.from([...header, ...section(1, [1, 96, 0, 1, 127]),
      ...section(3, [2, 0, 0]), ...section(7, [1, 5, ...Buffer.from('value'), 0, 0]),
      ...section(9, [1, ...elem]), ...section(10, [2, body.length, ...body, 4, 0, 65, 7, 11])])
  }
  for (const elem of [[3, 0, 1, 1], [7, 112, 1, 210, 1, 11], [1, 0, 1, 1]]) {
    checkRoundTrip(refModuleWith(1, elem), '0', () => 0)
  }
  for (const [index, elem] of [[1, [3, 0, 1, 0]], [2, [3, 0, 1, 2]]]) {
    const bytes = refModuleWith(index, elem)
    assert.equal(WebAssembly.validate(bytes), false)
    assert.equal(api.expression(input(bytes), 0), 7)
  }
  for (const op of [20, 21]) {
    assert.equal(expressionStatus([0, op, 0, 11]), 4)
    assert.equal(expressionStatus([0, 208, 0, op, 0, 11]), 4)
    assert.equal(expressionStatus([0, 65, 0, 208, 112, op, 0, 11]), 7)
    assert.equal(expressionStatus([0, 65, 0, 208, 109, op, 0, 11]), 7)
    assert.equal(expressionStatus([0, 65, 0, 208, 115, op, 31, 11]), 9)
  }
  // The two type indices refer to different members of the same recursion group.
  const eqTypes = section(1, [2, 78, 2, 95, 0, 94, 127, 0, 96, 0, 1, 127])
  for (const operands of [[208, 0, 208, 1], [208, 98, 1, 208, 98, 0]]) {
    const body = [0, ...operands, 211, 11]
    const bytes = [...header, ...eqTypes, ...section(3, [1, 2]), ...section(10, [1, body.length, ...body])]
    assert.equal(api.expression(input(bytes), 0), 0)
    assert.equal(emittedText(), '1')
  }
  for (const heap of [109, 111, 112, 0]) {
    checkRoundTrip(rawFunction([0, 208, heap, 212, 26, 65, 7, 11]),
      '(do (ref/require-non-null (ref/null eq/T)) (trap))', () => trap)
  }
  assert.equal(expressionStatus([0, 212, 11]), 4)
  assert.equal(expressionStatus([0, 65, 0, 212, 11]), 7)
  assert.equal(expressionStatus([0, 208, 109, 212, 26, 65, 128]), 6)
  assert.equal(expressionStatus([0, 209, 11]), 4)
  for (const suffix of [
    [11], [15, 11], [69, 11], [65, 0, 106, 11], [33, 0, 65, 1, 11],
    [4, 127, 65, 1, 5, 65, 0, 11, 11], [12, 0, 11],
    [65, 1, 65, 0, 27, 11],
  ]) assert.equal(expressionStatus([0, 208, 109, ...suffix]), 7)
  assert.equal(expressionStatus([0, 65, 0, 209, 11]), 7)
  // Start with actual comparison opcodes so a compiler's bool-to-i32 lowering cannot obscure the instruction being tested.
  // Add 7 to consume the result.
  for (const [opcode, predicate, compare] of [
    [69, '(i32/is-zero p0)', x => x === 0],
    [70, '(= p0 p1)', (x, y) => x === y],
    [71, '(!= p0 p1)', (x, y) => x !== y],
    [72, '(< p0 p1)', (x, y) => x < y],
    [73, '(i32/less-unsigned p0 p1)', (x, y) => (x >>> 0) < (y >>> 0)],
    [74, '(> p0 p1)', (x, y) => x > y],
    [75, '(i32/greater-unsigned p0 p1)', (x, y) => (x >>> 0) > (y >>> 0)],
    [76, '(<= p0 p1)', (x, y) => x <= y],
    [77, '(i32/less-equal-unsigned p0 p1)', (x, y) => (x >>> 0) <= (y >>> 0)],
    [78, '(>= p0 p1)', (x, y) => x >= y],
    [79, '(i32/greater-equal-unsigned p0 p1)', (x, y) => (x >>> 0) >= (y >>> 0)],
  ]) {
    const operands = opcode === 69 ? [32, 0] : [32, 0, 32, 1]
    const body = [0, ...operands, opcode, 65, 7, 106, 11]
    checkRoundTrip(rawFunction(body), `(i32/+ (if ${predicate} 1 0) 7)`, (x, y) => Number(compare(x, y)) + 7)
    const incomplete = opcode === 69 ? [] : [32, 0]
    assert.equal(expressionStatus([0, ...incomplete, opcode, 11]), 4)
  }
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 26, 32, 1, 26, 65, 7, 11]),
    '(do (i32// 1 p0) p1 7)', x => x === 0 ? trap : 7)
  checkRoundTrip(rawFunction([0, 32, 0, 65, 1, 32, 1, 109, 26, 11]),
    '(let held p0 (do (i32// 1 p1) held))', (x, y) => y === 0 ? trap : x)
  checkRoundTrip(rawFunction([0, 32, 1, 32, 0, 65, 1, 32, 0, 109, 26, 26, 11]),
    '(let held p1 (do (let held p0 (do (i32// 1 p0) held)) held))',
    (x, y) => x === 0 ? trap : y)
  assert.equal(expressionStatus([0, 26, 11]), 4)
  assert.equal(expressionStatus([0, 65, 0, 26, 11]), 5)
  instructions([0, 1, 15, 1, 11], [[1, 0], [15, 0], [1, 0], [11, 0]])
  checkRoundTrip(rawFunction([0, 1, 32, 0, 1, 11]), 'p0', x => x)
  // Division below the returned value still executes.
  // The second division is dead.
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 65, 4, 32, 1, 15,
    65, 1, 65, 0, 109, 11]), '(do (i32// 1 p0) 4 (return p1))',
    (x, y) => x === 0 ? trap : y)
  checkRoundTrip(rawFunction([0, 32, 0, 32, 1, 106, 15, 65, 1, 33, 0, 11]),
    '(return (i32/+ p0 p1))', (x, y) => (x + y) | 0)
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 34, 1, 65, 7, 15, 11]),
    '(let/* [(v2 (i32// 1 p0))] (return 7))', x => x === 0 ? trap : 7)
  assert.equal(expressionStatus([0, 1, 15, 11]), 4)
  assert.equal(expressionStatus([0, 65, 1, 15, 32, 128]), 6)
  checkRoundTrip(rawFunction([0, 0, 11]), '(trap)', () => trap)
  checkRoundTrip(rawFunction([0, 32, 0, 15, 0, 11]), '(return p0)', x => x)
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 0, 11]),
    '(do (i32// 1 p0) (trap))', () => trap)
  assert.equal(expressionStatus([0, 0, 32, 128]), 6)
  // The first alternative traps for x == 0, even when y selects the second.
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 65, 9, 32, 1, 27, 11]),
    '(select (i32// 1 p0) 9 (!= p1 0))',
    (x, y) => x === 0 ? trap : y === 0 ? 9 : (1 / x) | 0)
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 65, 9, 32, 1, 28, 1, 127, 11]),
    '(select (i32// 1 p0) 9 (!= p1 0))',
    (x, y) => x === 0 ? trap : y === 0 ? 9 : (1 / x) | 0)
  assert.equal(expressionStatus([0, 28, 1, 127, 11]), 4)
  assert.equal(expressionStatus([0, 28, 1, 126, 11]), 4)
  for (const [yes, no, cond, type] of [
    ['ref.null eq', 'ref.null eq', 'i32.const 0', '(ref eq)'],
    ['ref.null array', 'ref.null struct', 'i32.const 1', 'structref'],
    ['ref.null i31', 'ref.null i31', 'ref.null eq', 'i31ref'],
  ]) {
    const invalid = execFileSync('wasm-tools', ['parse'], {input: `(module
      (func (result i32) ${yes} ${no} ${cond} select (result ${type}) ref.is_null))`})
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(api.expression(input(invalid), 0), 7)
  }
  // The second alternative can also trap when the first is selected.
  checkRoundTrip(rawFunction([0, 65, 9, 65, 1, 32, 0, 109, 32, 1, 27, 11]),
    '(select 9 (i32// 1 p0) (!= p1 0))',
    (x, y) => x === 0 ? trap : y === 0 ? (1 / x) | 0 : 9)
  for (const operands of [[], [32, 0], [32, 0, 32, 0]])
    assert.equal(expressionStatus([0, ...operands, 27, 11]), 4)
  function expressionStatus(body, params = [127], results = [127]) {
    assert.equal(groups.length, 0, 'consume the previous expression with emittedText() before decoding another body')
    const bytes = [...header, ...section(1, [1, 96, params.length, ...params.flat(), results.length, ...results.flat()]),
      ...section(3, [1, 0]), ...section(10, [1, ...unsignedLeb(body.length), ...body])]
    return api.expression(input(bytes), 0)
  }
  for (const op of [24, 25]) {
    const expr = (operand, flags, source, target, depth = 0, block = 109) =>
      expressionStatus([0, 2, block, ...operand, 251, op, flags, depth, source, target, 11, 209, 11])
    assert.equal(expr([], 1, 109, 108), 4)
    assert.equal(expr([65, 1], 1, 109, 108), 7)
    assert.equal(expr([208, 109], 0, 109, 108), 7)
    assert.equal(expr([208, 109], 1, 108, 108), 7)
    assert.equal(expr([208, 109], 1, 109, 112), 7)
    assert.equal(expr([208, 109], 1, 109, 108, 42), 11)
    assert.equal(expr([208, 109], 1, 109, 108, 0, 64), 12)
    assert.equal(expr([208, 109], 3, 109, 108, 0, 127), 12)
  }
  // Indexed sources follow their declared chain.
  // Two sibling structs have distinct types here, even though both lie in the same abstract hierarchy.
  for (const [dest, expected] of [['$leaf', 0], ['$other', 7]]) {
    const binary = execFileSync('wasm-tools', ['parse'], {input: `(module
      (type $root (sub (struct)))
      (type $mid (sub $root (struct (field i32))))
      (type $leaf (sub $mid (struct (field i32) (field i64))))
      (type $other (sub $root (struct (field f64))))
      (func (result i32)
        (block (result eqref)
          ref.null $leaf br_on_cast 0 (ref null $mid) (ref null ${dest})
          drop ref.null eq)
        ref.is_null))`})
    if (expected === 0) {
      assert.ok(WebAssembly.validate(binary))
    }
    assert.equal(api.expression(input(binary), 0), expected)
    if (expected === 0) emittedText()
  }
  assert.equal(expressionStatus([0, 251, 10, 3, 0, 11]), 20)
  for (const op of [15, 26, 27, 28, 29, 30]) assert.equal(expressionStatus([0, 251, op, 11]), 4)
  assert.equal(expressionStatus([0, 66, 1, 251, 28, 11]), 7)
  for (const [op, input, output] of [[26, 111, 110], [27, 110, 111]]) {
    assert.equal(expressionStatus([0, 32, 0, 251, op, 11], [input], [output]), 0)
    assert.ok(emittedText().includes(op === 26 ? '(any/of-extern p0)' : '(extern/of-any p0)'))
    assert.equal(expressionStatus([0, 32, 0, 251, op, 11], [output], [input]), 7)
    assert.equal(expressionStatus([0, 208, output, 251, op, 11], [], [output]), 7)
    assert.equal(expressionStatus([0, 65, 0, 251, op, 11]), 7)
  }
  for (const op of [15, 29, 30]) {
    assert.equal(expressionStatus([0, 65, 1, 251, op, 11]), 7)
    assert.equal(expressionStatus([0, 208, 109, 251, op, 11]), 7)
  }
  for (const op of [24, 25]) {
    const body = (flags, block, target) => [0, 2, block, 32, 0, 251, op, flags, 0, 109, target, 11, 209, 11]
    assert.equal(expressionStatus(body(0, 109, 108), [109]), 7)
    assert.equal(expressionStatus(body(3, 127, 108), [109]), 12)
    assert.equal(expressionStatus(body(1, 109, 112), [109]), 7)
  }
  // A known-null operand cannot narrow the failure branch's declared residual.
  assert.equal(expressionStatus([0, 2, 109, 208, 109, 251, 25, 3, 0, 110, 108, 11, 209, 11]), 12)
  for (const [op, name, arity] of [[19, 'add128', 4], [20, 'sub128', 4],
    [21, 'mul-wide', 2], [22, 'mul-wide-unsigned', 2]]) {
    const args = Array.from({length: arity}, (_, i) => [32, i]).flat()
    const params = Array(arity).fill(126)
    const tail = [252, op, 125, 11] // subtract the high word from the low word
    assert.equal(expressionStatus([0, ...args, ...tail], params, [126]), 0)
    const source = emittedText()
    assert.equal(source.split(`(i64/${name} `).length - 1, 1, source)
    assert.match(source, /\(\[(v\d+)_0 \1_1\] \(i64\/.*\(i64\/- \1_0 \1_1\)/s)
    assert.equal(expressionStatus([0, ...args.slice(2), ...tail], params, [126]), 4)
    for (let i = 0; i < arity; i++) {
      const mixed = params.with(i, 127)
      assert.equal(expressionStatus([0, ...args, ...tail], mixed, [126]), 7)
    }
  }
  assert.equal(expressionStatus([0, 167, 11]), 4)
  assert.equal(expressionStatus([0, 65, 1, 167, 11]), 7)
  assert.equal(expressionStatus([0, 66, 1, 11]), 7)
  assert.equal(expressionStatus([0, 66, 1, 69, 11]), 7)
  checkRoundTrip(rawFunction([0, 66, 127, 65, 3, 26, 167, 11]),
    '(i64/low-bits (let held (i64/literal "-1") (do 3 held)))', () => -1)
  assert.equal(expressionStatus([0, 32, 0, 40, 2, 0, 11]), 13)
  for (const opcode of [2, 3]) {
    assert.equal(expressionStatus([0, 65, 9, opcode, 64, 26, 11, 11]), 4)
    assert.equal(expressionStatus([0, opcode, 127, 11, 11]), 5)
    assert.equal(expressionStatus([0, opcode, 64, 65, 1, 11, 11]), 5)
  }
  assert.equal(expressionStatus([0, 65, 5, 65, 0, 14, 1, 1, 0, 11]), 11)
  assert.equal(expressionStatus([0, 65, 5, 65, 0, 14, 0, 1, 11]), 11)
  assert.equal(expressionStatus([0, 14, 0, 0, 11]), 4)
  assert.equal(expressionStatus([0, 65, 0, 14, 0, 0, 11]), 4)
  for (const [entry, fallback] of [[0, 1], [1, 0]]) {
    assert.equal(expressionStatus([0, 2, 64, 65, 5, 65, 0, 14, 1, entry, fallback, 11, 65, 0, 11]), 12)
  }
  assert.equal(expressionStatus([0, 12, 1, 11]), 11)
  assert.equal(expressionStatus([0, 2, 64, 12, 2, 11, 11]), 11)
  assert.equal(expressionStatus([0, 12, 0, 11]), 4)
  assert.equal(expressionStatus([0, 2, 127, 65, 1, 13, 0, 11, 11]), 4)
  for (const body of [[0, 11], [0, 65, 1, 11], [0, 65, 1, 65, 2, 65, 3, 11]]) {
    assert.equal(expressionStatus(body, [], [127, 127]), 5)
  }
  assert.equal(expressionStatus([0, 65, 1, 15, 11], [], [127, 127]), 4)
  assert.equal(expressionStatus([0, 65, 10, 65, 20, 11], [], [127, 127]), 0)
  assert.equal(emittedText(), '(pair/make 10 20)')
  assert.equal(expressionStatus([0, 2, 0, 65, 10, 65, 20, 12, 0, 11, 11], [], [127, 127]), 0)
  assert.ok(emittedText().includes('(leave :b0 (new pair/T 10 20))'))
  // Each nested void if consumes its own condition.
  // The final constant is the function result.
  const depth = 12_000
  const nested = Array.from({length: depth}, () => [65, 1, 4, 64]).flat()
  assert.equal(expressionStatus([0, ...nested, ...Array(depth).fill(11), 65, 7, 11]), 0)
  assert.equal(emittedText().match(/\(if /g).length, depth)
  assert.equal(expressionStatus([0, 65, 7, 15, ...nested, ...Array(depth).fill(11), 11]), 0)
  assert.equal(emittedText(), "(return 7)")
  assert.equal(expressionStatus([0, 32, 0, 4, 127, 65, 1, 5, 65, 2, 11, 11]), 0)
  assert.match(emittedText(), /\(if \(!= p0 0\) 1 2\)/)
  assert.equal(expressionStatus([0, 4, 127, 65, 1, 5, 65, 2, 11, 11]), 4)
  // A result-only arm cannot consume an operand below the block entry height.
  assert.equal(expressionStatus([0, 65, 9, 32, 0, 4, 127, 26, 65, 1, 5, 65, 2, 11, 11]), 4)
  assert.equal(expressionStatus([0, 32, 0, 4, 127, 65, 1, 5, 11, 11]), 5)
  for (const arms of [[65, 1], [5, 65, 2]]) {
    assert.equal(expressionStatus([0, 32, 0, 4, 64, ...arms, 11, 65, 7, 11]), 5)
  }
  assert.equal(expressionStatus([0, 32, 0, 4, 127, 65, 1, 11, 11]), 5)
  assert.equal(expressionStatus([0, 65, 9, 32, 0, 4, 64, 26, 11, 11]), 4)
  assert.equal(expressionStatus([0, 32, 0, 11], [126]), 7)
  assert.equal(expressionStatus([0, 32, 0, 11], [127], [126]), 7)
  assert.equal(expressionStatus([0, 11], [], [126, 125]), 5)
  assert.equal(expressionStatus([0, 32, 0, 32, 1, 11], [126, 125], [126, 125]), 0)
  assert.equal(emittedText(), '(pair/make p0 p1)')
  assert.equal(expressionStatus([0, 32, 1, 32, 0, 11], [126, 125], [126, 125]), 7)
  // funcref has no indexed dependency, even when the reader gets only a body.
  assert.equal(expressionStatus([0, 11], [112], []), 0)
  assert.equal(emittedText(), "()")
  assert.equal(expressionStatus([0, 32, 0, 11], [112], [112]), 0)
  assert.equal(emittedText(), 'p0')
  assert.equal(expressionStatus([1, 1, 112, 32, 0, 11], [], [112]), 0)
  assert.equal(emittedText(), '(ref/null-func)')
  assert.equal(expressionStatus([0, 32, 0, 11], [123], [123]), 0)
  assert.equal(emittedText(), 'p0')
  assert.equal(expressionStatus([0, 32, 0, 32, 1, 11], [126, 123], [126, 123]), 0)
  assert.equal(emittedText(), '(pair/make p0 p1)')
  assert.equal(expressionStatus([0, 32, 0, 11], [111], [111]), 0)
  assert.equal(emittedText(), "p0")
  assert.equal(expressionStatus([0, 32, 0, 11], [110], [110]), 0)
  assert.equal(emittedText(), 'p0')
  assert.equal(expressionStatus([0, 32, 0, 11], [109], [110]), 0)
  assert.equal(emittedText(), '(any/of-ref p0)')
  assert.equal(expressionStatus([0, 32, 0, 11], [110], [109]), 7)
  // Recursive signatures cannot be expanded into finite callback annotations.
  const recursiveRef = [99, 0]
  for (const [params, results] of [[[recursiveRef], [127]], [[recursiveRef], []], [[], [126, recursiveRef]]]) {
    assert.equal(expressionStatus([0, 11], params, results), 1)
  }
  const mixedParams = '[(p0 i64/T) (p1 i32/T) (p2 i64/T)]'
  const wideBody = '(if (!= p1 0) (i64/+ p0 p2) (i64// p0 p2))'
  const wideOriginal = compile(`(fn value ${mixedParams} i64/T ${wideBody})`)
  assert.equal(api.expression(input(wideOriginal), 0), 0)
  const wideRebuilt = compile(`(fn value ${mixedParams} i64/T ${emittedText()})`)
  for (const binary of [wideOriginal, wideRebuilt]) {
    const {value} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(value(1n << 53n, 1, 1n), (1n << 53n) + 1n)
    assert.equal(value(-(1n << 63n), -1, -1n), (1n << 63n) - 1n)
    assert.equal(value(1n << 48n, 0, 4n), 1n << 46n)
    assert.throws(() => value(1n, 0, 0n), WebAssembly.RuntimeError)
  }
  assert.equal(expressionStatus([0, 65, 0, 11], [], []), 5)
  checkRoundTrip(rawFunction([1, 2, 127, 32, 0, 34, 3, 32, 3, 106, 11]),
    '(let/* [(v3 (i32/+ p0 p0))] v3)', x => (x + x) | 0)
  checkRoundTrip(rawFunction([1, 2, 127, 32, 0, 33, 3, 32, 3, 11]), 'p0', x => x)
  checkRoundTrip(rawFunction([0, 32, 0, 32, 1, 33, 0, 32, 0, 107, 11]),
    '(let/* [(v4 (i32/- p0 p1))] v4)', (x, y) => (x - y) | 0)
  checkRoundTrip(rawFunction([1, 1, 127, 32, 0, 32, 1, 106, 34, 2, 32, 0, 33, 2, 32, 2, 107, 11]),
    '(let/* [(v2 (i32/+ p0 p1)) (v7 (i32/- v2 p0))] v7)', (x, y) => y)
  checkRoundTrip(rawFunction([0, 65, 1, 32, 0, 109, 33, 1, 65, 7, 11]),
    '(let/* [(v2 (i32// 1 p0))] 7)', x => x === 0 ? trap : 7)
  for (const opcode of [33, 34]) {
    assert.equal(expressionStatus([0, opcode, 0, 11]), 4)
    assert.equal(expressionStatus([0, 65, 0, opcode, 1, 11]), 3)
    assert.equal(expressionStatus([1, 1, 126, 65, 0, opcode, 1, 11]), 7)
    instructions([0, opcode, 128], [], [2, 4])
    instructions([0, opcode, 128, 1, 11], [[opcode, 128], [11, 0]])
  }
  for (const write of ['local.set', 'local.tee']) {
    for (const operand of ['i32.const 1', 'ref.null array']) {
      const invalid = execFileSync('wasm-tools', ['parse'], {input: `(module
        (func (local structref) ${operand} ${write} 0 ${write === 'local.tee' ? 'drop' : ''}))`})
      assert.equal(WebAssembly.validate(invalid), false)
      assert.equal(api.expression(input(invalid), 0), 7)
    }
  }
  assert.equal(expressionStatus([1, 1, 113, 32, 1, 11], [127], [113]), 0)
  assert.equal(emittedText(), '(ref/null none/T)')
  assert.equal(expressionStatus([0, 32, 0, 11], [113], [113]), 0)
  assert.equal(emittedText(), 'p0')
  assert.equal(expressionStatus([0, 32, 0, 11], [110], [113]), 7)
  assert.equal(expressionStatus([1, 1, 114, 32, 1, 11], [127], [114]), 0)
  assert.equal(emittedText(), '(ref/null noextern/T)')
  assert.equal(expressionStatus([0, 32, 0, 11], [114], [111]), 0)
  assert.equal(emittedText(), 'p0')
  for (const [from, to] of [[111, 114], [114, 113], [113, 114], [114, 110]]) {
    assert.equal(expressionStatus([0, 32, 0, 11], [from], [to]), 7)
  }
  assert.equal(expressionStatus([1, 1, 116, 32, 1, 11], [127], [116]), 0)
  assert.equal(emittedText(), '(ref/null noexn/T)')
  assert.equal(expressionStatus([0, 32, 0, 11], [116], [105]), 0)
  assert.equal(emittedText(), 'p0')
  for (const [from, to] of [[105, 116], [116, 115], [113, 116], [116, 111]]) {
    assert.equal(expressionStatus([0, 32, 0, 11], [from], [to]), 7)
  }
  assert.equal(expressionStatus([1, 1, 117, 32, 1, 11], [127], [117]), 0)
  assert.equal(emittedText(), '(ref/null nocont/T)')
  assert.equal(expressionStatus([0, 32, 0, 11], [117], [117]), 0)
  assert.equal(emittedText(), 'p0')
  for (const [from, to] of [[116, 117], [117, 115], [113, 117], [117, 111]]) {
    assert.equal(expressionStatus([0, 32, 0, 11], [from], [to]), 7)
  }
  assert.equal(expressionStatus([1, 1, 104, 32, 1, 11], [127], [104]), 0)
  assert.equal(emittedText(), '(ref/null contref/T)')
  assert.equal(expressionStatus([0, 32, 0, 11], [117], [104]), 0)
  assert.equal(emittedText(), 'p0')
  assert.equal(expressionStatus([0, 32, 0, 11], [104], [117]), 7)
  assert.equal(expressionStatus([1, 1, 99, 1, 32, 1, 11]), 2)
  assert.equal(expressionStatus([1, 1, 110, 32, 1, 11], [127], [110]), 0)
  assert.equal(emittedText(), '(ref/null any/T)')
  assert.equal(expressionStatus([1, 1, 123, 32, 1, 11]), 7)
  assert.equal(expressionStatus([1, 1, 123, 32, 1, 11], [127], [123]), 0)
  assert.equal(emittedText(), `(v128/literal [${Array(16).fill(0).join(' ')}])`)
  for (const [type, other, opcode] of [[125, 124, 67], [124, 125, 68]]) {
    const literal = [opcode, ...Array(type === 125 ? 4 : 8).fill(0)]
    assert.equal(expressionStatus([1, 1, type, 32, 0, 33, 1, 32, 1, 11], [other], [type]), 7)
    assert.equal(expressionStatus([0, 32, 0, 11], [type], [other]), 7)
    for (const select of [[27], [28, 1, type]]) {
      assert.equal(expressionStatus([0, 32, 0, ...literal, 65, 0, ...select, 11], [type], [type]), 0)
      emittedText()
    }
  }
  assert.equal(expressionStatus([1, 1, 126, 32, 1, 167, 11]), 0)
  assert.equal(emittedText(), '(i64/low-bits (i64/literal "0"))')
  // Parameters occupy indices 0 and 1.
  // Two i32 groups surround a valid, unused i64 group.
  // A zero-length group contributes no indices.
  checkRoundTrip(rawFunction([4, 1, 127, 2, 126, 0, 125, 2, 127,
    32, 1, 32, 2, 106, 32, 6, 106, 11]), '(i32/+ (i32/+ p1 0) 0)', (x, y) => y)
  assert.equal(expressionStatus([1, 1, 126, 32, 1, 11]), 7)
  assert.equal(expressionStatus([1, 1, 127, 32, 2, 11]), 3)
  // Decode a large local range without asking the execution engine to allocate it.
  const max = unsignedLeb(0xffffffff)
  const large = [1, ...max, 127, 32]
  assert.equal(expressionStatus([...large, ...max, 11]), 0)
  assert.equal(emittedText(), '0')
  assert.equal(expressionStatus([...large, ...max, 11], []), 3)
  assert.equal(expressionStatus([0, 32, 1, 11]), 3)
  for (const [unary, binaryOps, type, other] of [
    [[139, 140, 141, 142, 143, 144, 145], [146, 147, 148, 149, 150, 151, 152], 125, 124],
    [[153, 154, 155, 156, 157, 158, 159], [160, 161, 162, 163, 164, 165, 166], 124, 125],
  ]) {
    for (const opcode of unary) {
      assert.equal(expressionStatus([0, opcode, 11], [], [type]), 4)
      assert.equal(expressionStatus([0, 32, 0, opcode, 11], [other], [type]), 7)
    }
    for (const binary of binaryOps) {
      assert.equal(expressionStatus([0, 32, 0, binary, 11], [type], [type]), 4)
      for (const params of [[type, other], [other, type]]) {
        assert.equal(expressionStatus([0, 32, 0, 32, 1, binary, 11], params, [type]), 7)
      }
    }
  }
  for (const [op, source, destination] of [
    [168, 125, 127], [169, 125, 127], [170, 124, 127], [171, 124, 127],
    [174, 125, 126], [175, 125, 126], [176, 124, 126], [177, 124, 126],
    [178, 127, 125], [179, 127, 125], [180, 126, 125], [181, 126, 125], [182, 124, 125],
    [183, 127, 124], [184, 127, 124], [185, 126, 124], [186, 126, 124], [187, 125, 124],
    [190, 127, 125], [191, 126, 124],
  ]) {
    instructions([0, op, 11], [[op, 0], [11, 0]])
    const body = [0, 32, 0, op, 11]
    assert.equal(expressionStatus([0, op, 11], [], [destination]), 4)
    assert.equal(expressionStatus(body, [destination], [destination]), 7)
    assert.equal(expressionStatus(body, [source], [source]), 7)
  }
  for (let sub = 0; sub < 8; sub++) {
    const source = (sub & 2) === 0 ? 125 : 124
    const destination = sub < 4 ? 127 : 126
    instructions([0, 252, sub, 11], [[252, sub], [11, 0]])
    const body = [0, 32, 0, 252, sub, 11]
    assert.equal(expressionStatus([0, 252, sub, 11], [], [destination]), 4)
    assert.equal(expressionStatus(body, [source === 125 ? 124 : 125], [destination]), 7)
    assert.equal(expressionStatus(body, [source], [source]), 7)
  }
  for (const op of floatComparisons) {
    const [type, other] = op < 97 ? [125, 124] : [124, 125]
    const body = [0, 32, 0, 32, 1, op, 11]
    assert.equal(expressionStatus([0, 32, 0, op, 11], [type], [127]), 4)
    assert.equal(expressionStatus(body, [type, other], [127]), 7)
    assert.equal(expressionStatus(body, [other, type], [127]), 7)
    assert.equal(expressionStatus(body, [type, type], [type]), 7)
  }
  for (const opcode of [103, 104, 105, 192, 193]) assert.equal(expressionStatus([0, opcode, 11]), 4)
  for (const opcode of [106, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120])
    assert.equal(expressionStatus([0, 65, 0, opcode, 11]), 4)
  assert.equal(expressionStatus([0, 11]), 5)
  assert.equal(expressionStatus([0, 65, 1, 32, 0, 11]), 5)
  assert.equal(expressionStatus([0, 65, 128]), 6)
  const additions = 4096
  const chain = [0, 32, 0]
  for (let i = 0; i < additions; i++) chain.push(65, 1, 106)
  assert.equal(expressionStatus([...chain, 11]), 0)
  assert.equal(emittedText(),
    '(i32/+ '.repeat(additions) + 'p0' + ' 1)'.repeat(additions))
  const paired = (bytes, i = -1) => api.paired(input(bytes), i)
  assert.deepEqual(paired(valid), [3, -1])
  for (const [i, type] of [2, 1, 2].entries())
    assert.deepEqual(paired(valid, i), [type, valid.length - [14, 9, 4][i]])
  assert.deepEqual(paired(header), [0, -1])
  assert.deepEqual(paired(framed([1, 0])), [1, 0])
  assert.deepEqual(paired(framed([1, 0], 10)), [0, 1])
  const sections = (types, bodies) => [...header, ...section(3, types), ...section(10, bodies)]
  assert.deepEqual(paired(sections([2, 0, 0], [1, 0])), [2, 1])
  assert.deepEqual(paired(sections([1, 0], [1, 5])), [6, 16])
  assert.deepEqual(paired(sections([1, 0, 0], [1, 0])), [4, 12])
  function locals(bytes, at = 0, length = bytes.length) {
    groups.length = 0
    return api.locals(input(bytes), at, length)
  }
  function signature(bytes, at = 0, end = bytes.length) {
    groups.length = 0
    return api.signature(input(bytes), at, end)
  }
  const numeric = [96, 3, 126, 125, 127, 2, 124, 126]
  const types = section(1, [2, ...numeric, 96, 0, 0])
  const module = Uint8Array.from([...header, ...types])
  assert.ok(WebAssembly.validate(module))
  const start = 11
  const next = start + numeric.length
  assert.deepEqual(signature(module, start), [0, next])
  assert.deepEqual(groups, [[0, 126], [0, 125], [0, 127], [1, 124], [1, 126]])
  assert.deepEqual(signature(module, next), [0, module.length])
  assert.deepEqual(groups, [])
  assert.deepEqual(signature([96, 2, 123, 99, 0xc0, 0, 2, 100, 7, 112]), [0, 10])
  assert.deepEqual(groups, [[0, 123], [0, 64], [1, -7], [1, 112]])
  const recursiveType = [96, 2, 99, 1, 123, 1, 100, 1]
  const recursiveModule = Uint8Array.from([...header, ...section(1, [2, 96, 0, 0, ...recursiveType])])
  assert.ok(WebAssembly.validate(recursiveModule))
  assert.deepEqual(signature(recursiveModule, recursiveModule.length - recursiveType.length), [0, recursiveModule.length])
  assert.deepEqual(groups, [[0, 1], [0, 123], [1, -1]])
  for (const [bytes, at, end, expected] of [
    [[95], 0, 1, [1, 0]],
    [[96, 1, 127, 0], 0, 2, [3, 2]],
    [[96, 0, 1, 99, 112], 0, 4, [3, 4]],
    [[96, 0, 1, 33], 0, 4, [2, 3]],
    [[96, 255, 255, 255, 255, 16], 0, 6, [5, 5]],
    [[96], 1, 0, [4, 1]], [[96], -1, 1, [4, -1]], [[96], 0, 2, [4, 0]],
  ]) assert.deepEqual(signature(bytes, at, end), expected)
  function composite(bytes, at = 0, end = bytes.length) {
    groups.length = 0
    return api.composite(input(bytes), at, end)
  }
  const struct = [95, 4, 120, 0, 127, 1, 99, 0, 0, 123, 1]
  const packedArray = [94, 119, 1]
  const gcTypes = Uint8Array.from([...header, ...section(1, [2, ...struct, ...packedArray])])
  assert.ok(WebAssembly.validate(gcTypes))
  assert.deepEqual(composite(gcTypes, 11), [95, 11 + struct.length])
  assert.deepEqual(groups, [[0, 120], [1, 127], [0, 0], [1, 123]])
  assert.deepEqual(composite(gcTypes, 11 + struct.length), [94, gcTypes.length])
  assert.deepEqual(groups, [[1, 119]])
  assert.deepEqual(composite([95, 0]), [95, 2])
  assert.deepEqual(groups, [])
  assert.deepEqual(composite(numeric), [96, numeric.length])
  assert.deepEqual(composite([94, 127, 2]), [-2, 2])
  assert.deepEqual(composite([94, 255, 0, 0]), [-4, 1])
  assert.deepEqual(composite([95, 1, 119, 1], 0, 3), [-3, 3])
  assert.deepEqual(composite([95, 2, 120, 1]), [-3, 4])
  for (const [encoding, target] of [[[0], 0], [[192, 0], 64], [[255, 255, 255, 255, 15], 0xffffffff]]) {
    groups.length = 0
    assert.deepEqual(composite([93, ...encoding]), [93, 1 + encoding.length])
    assert.deepEqual(groups, [[target, 93]])
  }
  assert.deepEqual(composite([93, 112]), [-4, 1])
  assert.deepEqual(composite([93, 98, 1]), [-4, 1])
  assert.deepEqual(composite([93, 128, 0], 0, 2), [-3, 2])
  assert.deepEqual(composite([78]), [-1, 0])
  const arity = 20000
  const wide = [96, ...unsignedLeb(arity), ...Array(arity).fill(127), 0]
  assert.deepEqual(signature(wide), [0, wide.length])
  assert.equal(groups.length, arity)
  const mixed = [5, 2, 127, 0, 126, 9, 123, 3, 112, 1, 100, 0xc0, 0, 11]
  assert.deepEqual(locals(mixed), [15, 13])
  assert.deepEqual(groups, [[2, 127], [0, 126], [9, 123], [3, 112], [1, -64]])
  assert.deepEqual(locals([1, ...unsignedLeb(70000), 127, 11]), [70000, 5])
  assert.deepEqual(locals([1, ...unsignedLeb(0xffffffff), 127, 11]), [-1, 7])
  assert.deepEqual(locals([2, ...unsignedLeb(0xffffffff), 127, 1, 127, 11]), [-2, 7])
  assert.deepEqual(locals([0, 0, 11], 1, 2), [0, 2])
  assert.deepEqual(locals([0, 11], 0, 1), [-4, 1])
  assert.deepEqual(locals([1, 1, 99, 112], 0, 3), [-4, 3])
  assert.deepEqual(locals([1, 1, 0, 11]), [-3, 2])
  assert.deepEqual(locals([0], -1, 1), [-5, -1])
  assert.deepEqual(locals([0], 1, -1), [-5, 1])
  const body = [2, 1, 127, 2, 124, 65, 42, 11]
  const executable = Uint8Array.from([...header, ...section(1, [1, 96, 0, 1, 127]),
    ...section(3, [1, 0]), ...section(7, [1, 1, 102, 0, 0]), ...section(10, [1, body.length, ...body])])
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(executable)).exports.f(), 42)
  const [[bodyAt, bodySize]] = bounds(executable)
  assert.deepEqual(locals(executable, bodyAt, bodySize), [3, executable.length - 3])
  assert.deepEqual(groups, [[1, 127], [2, 124]])
  const groupCount = 20000
  const manyGroups = [...unsignedLeb(groupCount), ...Array(groupCount).fill([1, 127]).flat(), 11]
  assert.deepEqual(locals(manyGroups), [groupCount, manyGroups.length - 1])
  assert.equal(groups.length, groupCount)
  const positions = bounds(valid)
  assert.deepEqual(positions, [14, 9, 4].map(fromEnd => [valid.length - fromEnd, 4]))
  assert.deepEqual(positions.map(([at, n]) => [...valid.slice(at, at + n)]),
    [[0, 65, 1, 11], [0, 66, 2, 11], [0, 65, 3, 11]])
  assert.deepEqual(bounds(header), [])
  assert.deepEqual(bounds(framed([0], 10)), [])
  const largeBody = [0, ...Array(128).fill(1), 11]
  assert.deepEqual(bounds(framed([1, ...unsignedLeb(largeBody.length), ...largeBody], 10)), [[14, 130]])
  // Body indexing inspects sizes only, even when an instruction is unknown.
  assert.deepEqual(bounds(framed([2, 0, 1, 255], 10)), [[12, 0], [13, 1]])
  for (const [payload, expected] of [
    [[], [1, 10]], [[1, 128], [1, 12]], [[2, 1, 11], [1, 13]],
    [[1, 2, 11], [6, 12]], [[1, ...unsignedLeb(0xffffffff)], [6, 16]],
    [[1, 128, 128, 128, 128, 128], [2, 15]], [[1, 128, 128, 128, 128, 16], [3, 15]],
    [[0, 0], [4, 11]], [[1, 1, 11, 0], [4, 13]], [unsignedLeb(0xffffffff), [1, 15]],
  ]) assert.deepEqual(api['body-failure'](input(framed(payload, 10))), expected)
  const n = 20_000
  const entries = api.bodies(input(framed([...unsignedLeb(n), ...Array(n).fill(0)], 10)))
  assert.equal(api['body-count'](entries), n)
  assert.deepEqual(api.bounds(entries, n - 1), [8 + 1 + 3 + 3 + n, 0])
}

export function checkTypeSection(compile) {
  const source = `(import std/wasm)
(import std/pair)
(import std/list)
(import std/array)
(import/fn emit-group "test" "group" [i32/T i32/T i32/T] unit/T)
(import/fn emit-type "test" "type" [i32/T i32/T i32/T] unit/T)
(fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
(fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
(fn/private inspect [(b byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/type-section b)
    ((Ok s) (do
      (array/fold (get s groups) () (lambda [acc g] (emit-group (if (get g explicit) 1 0) (get g first) (get g count))))
      (array/fold (get s types) () (lambda [acc t]
        (emit-type (if (get t final) 1 0) (match (get t supertype) ((None) -1) ((Some i) i))
          (match (get t composite) ((Function _) 96) ((Struct _) 95) ((Array _) 94) ((Continuation _) 93)))))
      (pair/make (array/length (get s groups)) (array/length (get s types)))))
    ((Err (MultipleSupertypes at)) (pair/make -1 at))
    ((Err (TrailingBytes at)) (pair/make -2 at))
    ((Err (Read (UnexpectedEnd at))) (pair/make -3 at))
    ((Err (UnsupportedComposite at)) (pair/make -4 at))
    (_ (pair/make -5 -1))))
(export/values "inspect" inspect)
(fn/private links [(b byte-array/T) (i i32/T)] (pair/T i32/T i32/T)
  (match (wasm/type-section b)
    ((Ok s)
      (let t (array/get (get s types) i)
        (pair/make (match (get t describes) ((None) -1) ((Some n) n))
          (match (get t descriptor) ((None) -1) ((Some n) n)))))
    (_ (trap))))
(export/values "links" links)
(fn defined-type-index [(b byte-array/T) (i i32/T)] i32/T
  (match (wasm/function-type-indices b)
    ((Ok indices) (array/get indices i))
    ((Err _) (trap))))
(fn/private lookup [(b byte-array/T) (i i32/T)] (pair/T i32/T i32/T)
  (match (wasm/type-section b)
    ((Err _) (pair/make -3 0))
    ((Ok s) (match (wasm/function-type-at s i)
      ((Err (UnknownTypeIndex n)) (pair/make -1 n))
      ((Err (NotFunctionType n)) (pair/make -2 n))
      ((Ok sig) (pair/make (list/length (get sig parameters))
        (list/length (get sig results))))))))
(export/values "lookup" lookup)`
  const groups = [], types = []
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source)), {
    test: {group: (...row) => groups.push(row), type: (...row) => types.push(row)},
  }).exports
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  const module = payload => Uint8Array.from([...header, 1, ...unsignedLeb(payload.length), ...payload])
  function input(bytes) {
    const b = api.buffer(bytes.length)
    bytes.forEach((v, i) => api.put(b, i, v))
    return b
  }
  function inspect(bytes) {
    types.length = groups.length = 0
    return api.inspect(input(bytes))
  }
  const continuation = execFileSync('wasm-tools', ['parse'], {input: `(module
    (type $step (func (param i32) (result i32))) (type $task (cont $step)))`})
  assert.deepEqual(inspect(continuation), [2, 2])
  assert.deepEqual(types, [[1, -1, 96], [1, -1, 93]])
  assert.deepEqual(api.lookup(input(continuation), 1), [-2, 1])
  assert.deepEqual(api.lookup(input(continuation), 0), [1, 1])
  const descriptors = execFileSync('wasm-tools', ['parse'], {input: `(module
    (rec (type $base (sub (descriptor $meta) (struct)))
         (type $meta (sub (describes $base) (struct))))
    (rec (type $child (sub final $base (descriptor $extra) (struct (field i32))))
         (type $extra (sub final $meta (describes $child) (struct (field f32)))))
    (type (func)))`})
  execFileSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input: descriptors})
  assert.deepEqual(inspect(descriptors), [3, 5])
  assert.deepEqual(groups, [[1, 0, 2], [1, 2, 2], [0, 4, 1]])
  assert.deepEqual(types, [[0, -1, 95], [0, -1, 95], [1, 0, 95], [1, 1, 95], [1, -1, 96]])
  const indexedDescriptors = input(descriptors)
  assert.deepEqual(types.map((_, i) => api.links(indexedDescriptors, i)), [[-1, 1], [0, -1], [-1, 3], [2, -1], [-1, -1]])
  assert.deepEqual(api.lookup(indexedDescriptors, 4), [0, 0])
  // The headers are well formed, but only structs may participate in descriptor links.
  const invalid = module([1, 78, 2, 77, 1, 94, 127, 0, 76, 0, 95, 0])
  assert.deepEqual(inspect(invalid), [1, 2])
  assert.deepEqual(types, [[1, -1, 94], [1, -1, 95]])
  assert.deepEqual(api.links(input(invalid), 0), [-1, 1])
  assert.deepEqual(api.links(input(invalid), 1), [0, -1])
  assert.equal(spawnSync('wasm-tools', ['validate', '--features', 'custom-descriptors'], {input: invalid}).status, 1)
  const records = [80, 0, 95, 0, 78, 2, 79, 1, 0, 95, 1, 99, 2, 0, 94, 99, 1, 0]
  const fixture = module([3, ...records, 96, 0, 0])
  assert.ok(WebAssembly.validate(fixture))
  assert.deepEqual(inspect(fixture), [3, 4])
  assert.deepEqual(groups, [[0, 0, 1], [1, 1, 2], [0, 3, 1]])
  assert.deepEqual(types, [[0, -1, 95], [1, 0, 95], [1, -1, 94], [1, -1, 96]])
  const indexed = input(fixture)
  assert.deepEqual(api.lookup(indexed, 3), [0, 0])
  assert.deepEqual(api.lookup(indexed, 1), [-2, 1])
  assert.deepEqual(api.lookup(indexed, -1), [-1, -1])
  assert.deepEqual(api.lookup(indexed, 4), [-1, 4])
  assert.deepEqual(api.lookup(input(module([1, 96, 2, 127, 126, 1, 125])), 0), [2, 1])
  const body = [0, 65, 42, 11]
  const linked = Uint8Array.from([...module([3, ...records, 96, 0, 1, 127]),
    3, 2, 1, 3, 7, 5, 1, 1, 102, 0, 0, 10, 6, 1, body.length, ...body])
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(linked)).exports.f(), 42)
  const linkedInput = input(linked)
  const index = api['defined-type-index'](linkedInput, 0)
  assert.equal(index, 3)
  assert.deepEqual(api.lookup(linkedInput, index), [0, 1])
  assert.deepEqual(inspect(header), [0, 0])
  assert.deepEqual(inspect(module([0])), [0, 0])
  assert.deepEqual(inspect(module([2, 78, 0, 78, 1, 80, 128, 0, 95, 0])), [2, 1])
  assert.deepEqual(groups, [[1, 0, 0], [1, 0, 1]])
  for (const [payload, expected] of [
    [[1, 80, 2, 0, 0, 95, 0], [-1, 12]], [[1, 79, 1], [-3, 13]],
    [[1, 78, 2, 96, 0, 0], [-3, 16]], [[0, 95, 0], [-2, 11]],
    [[1, 78, 1, 78, 0], [-4, 13]], [[1, 78, ...unsignedLeb(0xffffffff)], [-3, 17]],
  ]) assert.deepEqual(inspect(module(payload)), expected)
  const n = 20000
  const many = module([1, 78, ...unsignedLeb(n), ...Array(n).fill([95, 0]).flat()])
  assert.deepEqual(inspect(many), [1, n])
  assert.deepEqual(groups, [[1, 0, n]])
  const dx = compile('(struct Node [(next (Nullable Node))]) (fn make [] Node (new Node (ref/null Node)))')
  assert.ok(WebAssembly.validate(dx))
  const [groupCount, typeCount] = inspect(dx)
  assert.ok(groupCount > 0 && typeCount >= groupCount)
  assert.ok(types.some(([, , tag]) => tag === 95))
  assert.ok(types.some(([, , tag]) => tag === 96))
}

export function interfaceFixture(compile) {
  const source = `(import std/text)
(import std/wasm)
(import std/list)
(import std/pair)
(import std/utf8)
(fn buffer [(n i32/T)] byte-array/T (byte-array/repeat 0 n))
(fn put [(b byte-array/T) (i i32/T) (v i32/T)] unit/T (byte-array/set b i v))
(fn payloads [(data byte-array/T) (label byte-array/T)] (array/T byte-array/T)
  (let name (match (utf8/decode label) ((Ok s) s) (_ (trap)))
    (match (wasm/custom-sections data name) ((Ok xs) xs) (_ (trap)))))
(fn count-payloads [(xs (array/T byte-array/T))] i32/T (array/length xs))
(fn payload-at [(xs (array/T byte-array/T)) (i i32/T)] byte-array/T (array/get xs i))
(fn failure [(data byte-array/T)] i32/T
  (match (wasm/custom-sections data "")
    ((Err (InvalidUtf8 at)) at)
    ((Err (Read (PayloadOutOfBounds at))) (+ 100 at))
    ((Err (Read (UnexpectedEnd at))) (+ 200 at))
    (_ -1)))
(fn custom [(label byte-array/T) (payload byte-array/T)] byte-array/T
  (let name (match (utf8/decode label) ((Ok s) s) (_ (trap)))
    (match (wasm/encode-custom-section name payload) ((Ok bytes) bytes) (_ (trap)))))
(fn size [(b byte-array/T)] i32/T (byte-array/length b))
(fn byte [(b byte-array/T) (i i32/T)] i32/T (byte-array/get b i))
(fn load [(b byte-array/T)] wasm/FunctionInterface
  (match (wasm/function-interface b) ((Ok view) view) ((Err _) (trap))))
(fn/private status [(b byte-array/T)] (pair/T i32/T i32/T)
  (match (wasm/function-interface b)
    ((Ok _) (pair/make 0 0))
    ((Err (UnknownFunctionIndex i)) (pair/make 1 i))
    ((Err (Signature (UnknownTypeIndex i))) (pair/make 2 i))
    ((Err (Signature (NotFunctionType i))) (pair/make 3 i))
    ((Err (DuplicateExport name)) (pair/make 4 (text/code-unit-length name)))
    ((Err (Types _)) (pair/make 5 0))
    ((Err (Imports _)) (pair/make 6 0))
    ((Err (Functions _)) (pair/make 7 0))
    ((Err (Exports _)) (pair/make 8 0))
    ((Err (Read _)) (pair/make 9 0))))
(export/values "status" status)
(fn/private kinds [(xs (list/T wasm/ValueType))] i32/T
  (list/fold xs 0 (lambda [n ty] (+ (* 10 n) (match ty
    ((Numeric (I32)) 1) ((Numeric (I64)) 2) ((Numeric (F64)) 3) (_ 9))))))
(fn/private lookup [(view wasm/FunctionInterface) (key byte-array/T)] (pair/T i32/T i32/T)
  (let name (match (utf8/decode key) ((Ok n) n) ((Err _) (trap)))
    (match (wasm/exported-function view name)
      ((Ok sig) (pair/make (kinds (get sig parameters)) (kinds (get sig results))))
      ((Err (NotFunctionExport (Global))) (pair/make -2 3))
      ((Err (UnknownExport _)) (pair/make -1 0))
      (_ (pair/make -3 0)))))
(fn declarations [(b byte-array/T)] text/T
  (match (wasm/all-declarations b)
    ((Ok source) source)
    ((Err (Expression (Globals (UnsupportedType _)))) "unsupported global type")
    ((Err (Expression (UnsupportedSignature))) "signature")
    (_ (trap))))
(fn declaration [(b byte-array/T) (key byte-array/T)] text/T
  (let name (match (utf8/decode key) ((Ok s) s) (_ (trap)))
    (match (wasm/declaration b name)
      ((Ok source) source)
      ((Err (DataSection _)) "data error")
      ((Err (MemorySection _)) "memory error")
      ((Err (UnknownExport _)) "missing")
      ((Err (Expression (Globals (UnsupportedType _)))) "unsupported global type")
      ((Err (Expression (DataIndex _))) "data index")
      ((Err (Expression (UnsupportedElement index))) (text/of-i32 index))
      ((Err (Expression (UnsupportedTable index))) (text/join (array/literal text/T "unsupported table" (text/of-i32 index)) " "))
      ((Err (Expression (UnsupportedMemory _))) "unsupported memory")
      ((Err (Expression (UnsupportedCall _))) "unsupported call")
      ((Err (Expression (Globals (Immutable _)))) "immutable global")
      ((Err (Expression (BranchTypeMismatch _))) "branch type mismatch")
      ((Err (Expression (ResultArity))) "wrong result count")
      ((Err (Expression (MissingOperand _))) "missing operand")
      ((Err (Expression (UninitializedLocal index))) (text/format "uninitialized " index))
      ((Err (Expression (Globals (Mutable _)))) "mutable global")
      ((Err (Expression (Globals (Imported origin)))) (text/of-i32 origin))
      ((Err (Expression (Globals (Unknown _)))) "unknown global")
      ((Err (Expression (Globals (InvalidDeclaration _)))) "invalid global")
      ((Err (Expression (Globals (Read _)))) "global read error")
      ((Err (Expression (Globals (UnsupportedInitializer _)))) "unsupported initializer")
      ((Err (Bodies (CountMismatch _ _))) "count")
      ((Err (Expression (CallbackDepthLimit limit))) (text/format "depth " limit))
      ((Err (Expression (CallbackSizeLimit limit))) (text/format "size " limit))
      ((Err (Expression (UnsupportedSignature))) "signature")
      (_ "invalid"))))
(fn units [(s text/T)] i32/T (text/code-unit-length s))
(fn read-unit [(s text/T) (i i32/T)] i32/T (text/code-unit-at s i))
(export/values "lookup" lookup)`
  const api = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
  const encoder = new TextEncoder()
  function input(bytes) {
    const b = api.buffer(bytes.length)
    bytes.forEach((v, i) => api.put(b, i, v))
    return b
  }
  const assemble = wat => execFileSync('wasm-tools', ['parse'], {input: wat})
  function readText(s) {
    return Array.from({length: api.units(s)}, (_, i) => String.fromCharCode(api['read-unit'](s, i))).join('')
  }
  const recover = (bytes, label) => readText(api.declaration(input(bytes), input(encoder.encode(label))))
  const recoverAll = bytes => readText(api.declarations(input(bytes)))
  return {api, input, encoder, assemble, recover, recoverAll}
}

// Read the final opcodes independently of the dX instruction decoder.
function instructionHints(bytes, label) {
  const module = new WebAssembly.Module(bytes)
  const [section] = WebAssembly.Module.customSections(module, label)
  const imports = WebAssembly.Module.imports(module).filter(entry => entry.kind === 'function').length
  const [, , start] = knownSections(bytes).find(([id]) => id === 10)
  const reader = (input, at) => ({
    position: () => at,
    word() {
      let n = 0
      for (let factor = 1; at < input.length; factor *= 128) {
        const byte = input[at++]
        n += (byte & 127) * factor
        if (byte < 128) return n
      }
      assert.fail('truncated instruction metadata')
    },
    body() {
      const length = this.word()
      at += length
      return input.subarray(at - length, at)
    },
  })
  const code = reader(bytes, start)
  const bodies = Array.from({length: code.word()}, () => code.body())
  const hints = reader(new Uint8Array(section), 0)
  const entries = []
  for (let n = hints.word(); n > 0; n--) {
    const index = hints.word()
    const body = bodies[index - imports]
    for (let left = hints.word(); left > 0; left--) {
      const offset = hints.word()
      const payload = hints.body()
      if (label === 'metadata.code.call_targets') {
        const targets = reader(payload, 0)
        const pairs = []
        while (targets.position() < payload.length) pairs.push([targets.word(), targets.word()])
        assert.equal(targets.position(), payload.length)
        entries.push([body[offset], pairs, index, offset])
      } else {
        assert.equal(payload.length, 1)
        entries.push([body[offset], payload[0], index, offset])
      }
    }
  }
  assert.equal(hints.position(), section.byteLength)
  return entries
}

function instructionFrequencies(bytes) {
  return instructionHints(bytes, 'metadata.code.instr_freq').map(([op, value]) => [op, value])
}

function checkCallTargets(compile, {assemble, recover, recoverAll}) {
  const read = bytes => instructionHints(bytes, 'metadata.code.call_targets')
  const table = payload => assemble(String.raw`(module
    (type $sig (func (param i32) (result i32)))
    (func $a (type $sig) local.get 0 i32.const 42 i32.add)
    (func $b (type $sig) i32.const 7)
    (func $unused (type $sig) i32.const 99)
    (table 2 funcref) (elem (i32.const 0) func $a $b)
    (func (export "run") (type $sig)
      local.get 0 local.get 0 call_indirect (type $sig))
    (@custom "metadata.code.instr_freq" (before code) "\01\03\01\05\01\10")
    (@custom "metadata.code.call_targets" (before code) "\01\03\01\05${payload}"))`)
  const raw = table(String.raw`\06\00\49\01\15\02\05`)
  const selected = recover(raw, 'run')
  assert.match(selected, /call\/targets \[\(a 73\) \(b 21\)\] :frequency 16/)
  assert.doesNotMatch(selected, /unused/)
  assert.deepEqual(read(raw), [[17, [[0, 73], [1, 21], [2, 5]], 3, 5]])
  for (const bytes of [compile(selected), compile(recoverAll(raw))]) {
    const [[op, hint, index, offset]] = instructionHints(bytes, 'metadata.code.instr_freq')
    assert.equal(hint, 16)
    assert.equal(op, 17)
    assert.deepEqual(read(bytes), [[op, [[1, 73], [2, 21]], index, offset]])
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual([run(0), run(1)], [42, 7])
    assert.throws(() => run(2), WebAssembly.RuntimeError)
  }
  for (const payload of [String.raw`\01\80`, String.raw`\02\00\65`, String.raw`\04\00\01\00\02`,
    String.raw`\04\00\60\01\60`, String.raw`\02\7f\01`]) {
    const plain = recover(table(payload), 'run')
    assert.doesNotMatch(plain, /call\/targets/)
    assert.match(plain, /call\/frequency 16/)
  }
  const multi = compile(`(import std/pair)
    (fn/private supply [(n i32/T)] (pair/T i32/T i64/T) (pair/make n (i64/from-i32 7)))
    (table slots funcref 1 :init (ref/values supply))
    (fn/private dispatch [(n i32/T)] (pair/T i32/T i64/T)
      (call/targets [(supply 100)] :frequency 12
        (table/call-values slots 0 [i32/T] (pair/T i32/T i64/T) n)))
    (export/values "dispatch" dispatch)`)
  for (const bytes of [multi, compile(recoverAll(multi))]) {
    const [[op, hint, index, offset]] = instructionHints(bytes, 'metadata.code.instr_freq')
    assert.deepEqual([op, hint], [19, 12])
    assert.deepEqual(read(bytes), [[op, [[1, 100]], index, offset]])
    assert.deepEqual(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.dispatch(42), [42, 7n])
  }
  const helper = '(fn/private inc [(n i32/T)] i32/T (+ n 1))'
  const parameter = '(fn run [(f (FnRef i32/T i32/T))] i32/T '
  const invoke = '(call/targets [(inc 95)] (apply f 40))'
  // A predicted function can acquire its slot from a later operand.
  const late = compile(helper + parameter + '(+ ' + invoke + ' (inc 0)))')
  const {step} = new WebAssembly.Instance(new WebAssembly.Module(assemble(
    '(module (func (export "step") (param i32) (result i32) local.get 0 i32.const 1 i32.add))'))).exports
  for (const bytes of [late, compile(recover(late, 'run'))]) {
    assert.deepEqual(read(bytes).map(([op, pairs]) => [op, pairs]), [[20, [[1, 95]]]])
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(step), 42)
  }
  assert.deepEqual(compile(helper + parameter + invoke + ')'), compile(helper + parameter + '(apply f 40))'))
  const imports = Array.from({length: 130}, (_, i) => `(import/fn ext${i} "m" "step" [i32/T] i32/T)`).join('\n')
  const wide = compile(imports + parameter + '(call/targets [(ext129 100)] (apply f (ext129 40))))')
  for (const [bytes, base] of [[wide, 130], [compile(recover(wide, 'run')), 1]]) {
    assert.deepEqual(read(bytes).map(([op, pairs, i]) => [op, pairs, i]), [[21, [[base - 1, 100]], base]])
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {step}}).exports.run(step), 42)
  }
}

function checkConditionalFrequencies(compile, {assemble, recover, recoverAll}) {
  const direction = 'metadata.code.branch_hint'
  const frequency = 'metadata.code.instr_freq'
  const raw = compile(`(fn run [(x i32/T)] i32/T
    (if/likely :frequency 255 (= x 0) 42
      (if/unlikely :frequency 0 (= x 1) 7
        (if :frequency 32 (= x 2) 9 3))))`)
  for (const bytes of [raw, compile(recoverAll(raw))]) {
    const entries = instructionHints(bytes, frequency)
    assert.deepEqual(instructionFrequencies(bytes), [[4, 255], [4, 0], [4, 32]])
    assert.deepEqual(instructionHints(bytes, direction),
      entries.slice(0, 2).map(([op, , index, offset], i) => [op, 1 - i, index, offset]))
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.deepEqual([run(0), run(1), run(2), run(3)], [42, 7, 9, 3])
  }
  const predicates = assemble(`(module
    (func (export "numeric") (param i32 i32) (result i32)
      local.get 0 local.get 1 i32.eq if (result i32) i32.const 1 else i32.const 0 end)
    (func (export "reference") (param eqref eqref) (result i32)
      local.get 0 local.get 1 ref.eq if (result i32) i32.const 1 else i32.const 0 end)
    (func (export "ordinary") (param i32) (result i32)
      local.get 0 if (result i32) i32.const 1 else i32.const 0 end)
    (func (export "reversed") (param i32) (result i32)
      local.get 0 i32.eqz if (result i32) i32.const 0 else i32.const 1 end))`)
  for (const [label, cases] of [
    ['numeric', [[1, 1, 1], [2, 3, 0]]],
    ['reference', [[null, null, 1], [1, null, 0], [2, 2, 1]]],
    ['ordinary', [[-1, 1], [0, 0], [42, 1]]],
    ['reversed', [[-1, 1], [0, 0], [42, 1]]],
  ]) {
    const source = recover(predicates, label)
    const first = compile(source)
    const second = compile(recover(first, label))
    assert.deepEqual(second, first, label)
    for (const bytes of [predicates, first]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      for (const entry of cases) assert.equal(api[label](...entry.slice(0, -1)), entry.at(-1), label)
    }
  }
  const annotated = compile(`(fn directed [(x i32/T)] i32/T (if/unlikely (= x 0) 1 0))
    (fn frequent [(x i32/T)] i32/T (if :frequency 0 (= x 0) 1 0))`)
  for (const bytes of [annotated, compile(recoverAll(annotated))]) {
    assert.deepEqual(instructionHints(bytes, direction).map(([op, hint]) => [op, hint]), [[4, 0]])
    assert.deepEqual(instructionFrequencies(bytes), [[4, 0]])
  }
  const folded = new WebAssembly.Module(compile('(fn run [] i32/T (if/likely :frequency 32 true 42 (trap)))'))
  for (const label of [direction, frequency]) assert.deepEqual(WebAssembly.Module.customSections(folded, label), [])
  assert.equal(new WebAssembly.Instance(folded).exports.run(), 42)
}

function checkStartFunctions(compile, {assemble, recoverAll}) {
  for (const source of [
    '(module (import "host" "boot" (func $boot)) (start $boot))',
    `(module (import "host" "record" (func $record (param i32)))
      (func $boot i32.const 7 call $record) (start $boot))`,
  ]) {
    const first = compile(recoverAll(assemble(source)))
    assert.deepEqual(compile(recoverAll(first)), first)
    assert.ok(!knownSections(first).some(([id]) => id === 9))
    const events = []
    const host = {boot() { events.push(7) }, record(value) { events.push(value) }}
    const module = new WebAssembly.Module(first)
    for (let i = 0; i < 2; i++) new WebAssembly.Instance(module, {host})
    assert.deepEqual(events, [7, 7])
  }

  // Ordinary callers and the initializer must share the same stateful function.
  const shared = compile(`(global (mut count) i32/T 0)
    (fn boot [] unit/T (global/set count (+ 1 (global/get count)))) (start boot)
    (fn read [] i32/T (global/get count))`)
  const first = compile(recoverAll(shared))
  assert.deepEqual(compile(recoverAll(first)), first)
  for (const input of [shared, first]) {
    const {boot, read} = new WebAssembly.Instance(new WebAssembly.Module(input)).exports
    assert.equal(read(), 1)
    boot()
    assert.equal(read(), 2)
  }
}

function checkLoopFrequencies(compile, {assemble, recoverAll}) {
  const unconditional = compile('(fn run [] i32/T (do (while :frequency 47 true (break)) 7))')
  const first = compile(recoverAll(unconditional))
  assert.deepEqual(compile(recoverAll(first)), first)
  for (const input of [unconditional, first]) {
    const wat = execFileSync('wasm-tools', ['print'], {input, encoding: 'utf8'})
    assert.doesNotMatch(wat, /\bbr_if\b/)
    assert.deepEqual(instructionFrequencies(input), [[3, 47]])
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(input)).exports.run(), 7)
  }

  // The first hint points to the loop and the second points into its block type.
  const countdown = assemble(String.raw`(module
    (func (export "run") (param i32) (result i32)
      (loop local.get 0 i32.const 1 i32.sub local.tee 0 br_if 0)
      local.get 0)
    (@custom "metadata.code.instr_freq" (before code) "\01\00\02\01\01\20\02\01\30"))`)
  const rebuilt = compile(recoverAll(countdown))
  assert.deepEqual(instructionFrequencies(rebuilt), [[3, 32]])
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports.run(4), 0)

  const source = `
    (global (mut count) i32/T 0)
    (fn run [] i32/T
      (do
        (while :outer :frequency 255 (< (global/get count) 5)
          (do
            (while :frequency 0 true
              (do
                (global/set count (+ (global/get count) 1))
                (if (> (global/get count) 5) (trap) ())
                (if (< (global/get count) 3) (continue :outer) (break :outer))))
            (trap)))
        (global/get count)))`
  const plain = compile(source.replaceAll(/ :frequency [0-9]+/g, ''))
  const raw = compile(source)
  const code = bytes => {
    const [, , start, length] = knownSections(bytes).find(([id]) => id === 10)
    return bytes.slice(start, start + length)
  }
  assert.deepEqual(code(raw), code(plain))
  assert.equal(WebAssembly.Module.customSections(new WebAssembly.Module(plain), 'metadata.code.instr_freq').length, 0)
  for (const bytes of [raw, compile(recoverAll(raw))]) {
    assert.deepEqual(instructionFrequencies(bytes), [[3, 255], [3, 0]])
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(), 3)
  }
}

function checkIndirectFrequencies(compile, {assemble, recover, recoverAll}) {
  const raw = compile(`
    (global (mut trace) i32/T 0)
    (fn/private record [(n i32/T)] i32/T
      (do (global/set trace (+ (* (global/get trace) 10) n)) n))
    (fn/private add [(n i32/T)] i32/T (+ n (record 3)))
    (fn/private choose [] (FnRef i32/T i32/T) (do (record 1) (ref/func add)))
    (table t funcref 2)
    (elements t 1 [add])
    (fn run [] i32/T (do (global/set trace 0)
      (+ (call/frequency 12 (apply (choose) (record 2))) (global/get trace))))
    (fn via [] i32/T (do (global/set trace 0)
      (+ (call/frequency 37 (table/call t (record 1) [i32/T] i32/T (record 2))) (global/get trace))))
    (fn tail [] i32/T (call/frequency 0 (apply (choose) 39)))
    (fn slot [] i32/T (call/frequency 255 (table/call t 1 [i32/T] i32/T 39)))`)
  for (const bytes of [raw, compile(recoverAll(raw))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.run(), 123 + 5)
    assert.equal(api.via(), 123 + 5)
    assert.equal(api.tail(), 42)
    assert.equal(api.slot(), 42)
    assert.deepEqual(instructionFrequencies(bytes).sort((a, b) => a[0] - b[0]),
      [[17, 37], [19, 255], [20, 12], [21, 0]])
  }

  // Selection drops padding types and tables and resolves the known reference to a direct call.
  const wide = assemble(String.raw`(module
    ${'(type (func)) '.repeat(130)}
    (type $sig (func (param i32) (result i32)))
    (func $inc (type $sig) local.get 0 i32.const 1 i32.add)
    ${'(table 0 funcref) '.repeat(130)}
    (table $t 1 funcref)
    (elem (table $t) (i32.const 0) func $inc)
    (func (export "run") (result i32)
      i32.const 40 ref.func $inc call_ref $sig
      i32.const 0 return_call_indirect $t (type $sig))
    (@custom "metadata.code.instr_freq" (before code) "\01\01\02\05\01\10\0a\01\20"))`)
  const rebuilt = compile(recover(wide, 'run'))
  assert.deepEqual(instructionFrequencies(wide), [[20, 16], [19, 32]])
  assert.deepEqual(instructionFrequencies(rebuilt), [[16, 16], [19, 32]])
  for (const bytes of [wide, rebuilt]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(), 42)
  }

  const steps = Array.from({length: 12}, (_, i) => i)
  const chain = steps.reduce((arg, i) => `(call/frequency ${i} (apply f ${arg}))`, '30')
  const calls = compile(`(fn run [(f (FnRef i32/T i32/T))] i32/T ${chain})`)
  const inc = assemble('(module (func (export "inc") (param i32) (result i32) local.get 0 i32.const 1 i32.add))')
  const {inc: step} = new WebAssembly.Instance(new WebAssembly.Module(inc)).exports
  for (const bytes of [calls, compile(recover(calls, 'run'))]) {
    assert.deepEqual(instructionFrequencies(bytes), steps.map(i => [i === 11 ? 21 : 20, i]))
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(step), 42)
  }
}

function checkReferenceDispatch(compile, {assemble, recover}) {
  for (const reversed of [false, true]) {
    const labels = reversed ? '$outer $inner' : '$inner $outer'
    const original = assemble(`(module
      (import "env" "observe" (func $observe (param i32) (result i32)))
      (func (export "pick") (param i32) (result anyref)
        block $outer (result anyref)
          block $inner (result eqref)
            i32.const 12 call $observe ref.i31
            local.get 0 call $observe br_table ${labels}
          end
          drop ref.null any
        end))`)
    const rebuilt = compile(recover(original, 'pick'))
    for (const binary of [original, rebuilt]) {
      const calls = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {observe(n) { calls.push(n); return n }},
      }).exports
      for (const selector of [0, 1, -1, -2147483648]) {
        calls.length = 0
        assert.equal(api.pick(selector), (selector === 0) === reversed ? 12 : null)
        assert.deepEqual(calls, [12, selector])
      }
    }
    // Even a statically known selector must satisfy every label.
    const bad = assemble(`(module (func (export "bad") (param anyref) (result anyref)
      block $outer (result anyref)
        block $inner (result eqref)
          local.get 0 i32.const ${reversed ? 0 : 1} br_table ${labels}
        end
      end))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'branch type mismatch')
  }
  const loop = assemble(`(module (func (export "repeat") (result anyref)
    ref.null eq
    loop $again (param eqref) (result anyref)
      ref.is_null
      if
        i32.const 9 ref.i31 i32.const 0 br_table $again 2
      end
      i32.const 13 ref.i31 i32.const 1 br_table $again 1
    end))`)
  for (const binary of [loop, compile(recover(loop, 'repeat'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.repeat(), 13)
  }
  const mixed = assemble(`(module (func (export "mixed") (param i32) (result i32 anyref)
    block $outer (result i32 anyref)
      block $inner (result i32 (ref i31))
        i32.const 3 i32.const 12 ref.i31 local.get 0 br_table $inner $outer
      end
      drop i32.const 4 i32.add ref.null any
    end))`)
  for (const binary of [mixed, compile(recover(mixed, 'mixed'))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.deepEqual(api.mixed(0), [7, null])
    assert.deepEqual(api.mixed(-1), [3, 12])
  }
}

function checkReferenceInputs(compile, {assemble, recover, recoverAll}) {
  const original = assemble(`(module
    (type $produce (func (result externref)))
    (import "env" "source" (func $source (result externref)))
    (import "env" "flag" (func $flag (result i32)))
    (func (export "external") (result externref)
      call $source call $flag
      if (param externref) (result externref) drop call $source end)
    (func (export "callback") (param funcref i32) (result funcref)
      local.get 0 local.get 1
      if (param funcref) (result funcref) drop ref.null func end)
    (func (export "typed") (param (ref null $produce) i32) (result (ref null $produce))
      local.get 0 local.get 1
      if (param (ref null $produce)) (result (ref null $produce)) drop ref.null $produce end)
    (func (export "again") (param externref externref i32) (result externref)
      local.get 0
      loop (param externref) (result externref)
        local.get 2
        if (param externref) (result externref)
          drop i32.const 0 local.set 2 local.get 1 br 1
        end
      end)
    (func (export "mixed") (param externref i32 i32) (result externref)
      local.get 0 local.get 1 local.get 2
      if (param externref i32) (result externref)
        drop
      else
        drop drop ref.null extern
      end))`)
  for (const bytes of [original, compile(recoverAll(original))]) {
    const first = {}, second = {}
    const trace = []
    let flag = 0
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {
      source() { trace.push('source'); return trace.length === 1 ? first : second },
      flag() { trace.push('flag'); return flag },
    }}).exports
    for (flag of [0, 1]) {
      trace.length = 0
      assert.equal(api.external(), flag ? second : first)
      assert.deepEqual(trace, flag ? ['source', 'flag', 'source'] : ['source', 'flag'])
      assert.equal(api.callback(api.external, flag), flag ? null : api.external)
      assert.equal(api.typed(api.external, flag), flag ? null : api.external)
      assert.equal(api.again(first, second, flag), flag ? second : first)
      assert.equal(api.mixed(first, 42, flag), flag ? first : null)
    }
  }
  const gc = assemble(`(module
    (func (export "object") (param anyref i32) (result anyref)
      local.get 0 local.get 1
      if (param anyref) (result anyref) drop ref.null any end)
    (func (export "widen") (param i32 i32) (result anyref)
      local.get 0 ref.i31 local.get 1
      if (param anyref) (result anyref) drop ref.null any end))`)
  const source = recoverAll(gc)
  assert.match(source, /any\/of-ref/)
  for (const bytes of [gc, compile(source)]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    const value = {}
    for (const flag of [0, 1]) {
      assert.equal(api.object(value, flag), flag ? null : value)
      assert.equal(api.object(null, flag), null)
      assert.equal(api.widen(42, flag), flag ? null : 42)
    }
  }
  for (const body of [
    'ref.null func i32.const 0 if (param externref) (result externref) end',
    'ref.null extern i32.const 0 if (param externref) (result funcref) drop ref.null func end',
    'i32.const 1 ref.i31 i32.const 0 if (param anyref) (result i31ref) drop ref.null i31 end',
  ]) {
    const bad = assemble(`(module (func (export "bad") ${body} drop))`)
    assert.equal(WebAssembly.validate(bad), false)
    assert.equal(recover(bad, 'bad'), 'invalid')
  }
}

function checkGc(compile, fixture) {
  checkReferenceInputs(compile, fixture)
  checkReferenceDispatch(compile, fixture)
  checkNumericRecords(compile, fixture)
  checkNumericArrays(compile, fixture)
  checkByteArrays(compile, fixture)
  checkFunctionArrays(compile, fixture)
  checkTypedArrays(compile, fixture)
  checkArrayBoundary(compile, fixture)
  checkReferenceArrayRecovery(compile, fixture)
  checkReferenceFields(compile, fixture)
  checkNestedArrays(compile, fixture)
  checkTypedTables(compile, fixture)
  checkGcRecovery(compile, fixture.recover, fixture.recoverAll)
}

// Focused runs and the complete interface suite share the same checks.
export const interfaceChecks = {
  'gc-recovery': checkGc,
  'callback-recovery': checkCallbackRecovery,
  'atomic-recovery': checkAtomicRecovery,
  'simd-recovery': checkSimdRecovery,
}

/** Checks the common interface cases and the recoveries assigned to this runner. */
export function checkFunctionInterface(compile, work, checks = interfaceChecks) {
  const fixture = interfaceFixture(compile)
  const {api, input, encoder, assemble, recover} = fixture
  const header = [0, 97, 115, 109, 1, 0, 0, 0]
  const section = (id, payload) => [id, ...unsignedLeb(payload.length), ...payload]
  const name = text => {
    const b = encoder.encode(text)
    return [...unsignedLeb(b.length), ...b]
  }
  for (const [label, count] of [['', 0], ['🙂', 122], ['🙂', 123], ['λ'.repeat(64), 128], ['x', 16382]]) {
    const payload = Uint8Array.from({length: count}, (_, i) => i & 255)
    const data = input(payload)
    const output = api.custom(input(encoder.encode(label)), data)
    if (count) api.put(data, 0, 99)
    const bytes = Array.from({length: api.size(output)}, (_, i) => api.byte(output, i))
    assert.deepEqual(bytes, section(0, [...name(label), ...payload]))
    const module = new WebAssembly.Module(Uint8Array.from([...header, ...bytes]))
    const sections = WebAssembly.Module.customSections(module, label)
    assert.equal(sections.length, 1)
    assert.deepEqual(new Uint8Array(sections[0]), payload)
  }
  for (const label of ['', '🙂', 'λ'.repeat(64), 'a\0b']) {
    const custom = data => section(0, [...name(label), ...data])
    const bytes = Uint8Array.from([...header, ...custom([255, 0]), ...section(1, [0]),
      ...section(0, name('other')), ...custom([]), ...custom([1, 2, 3])])
    const module = new WebAssembly.Module(bytes)
    for (const query of [label, 'absent']) {
      const data = input(bytes)
      const matches = api.payloads(data, input(encoder.encode(query)))
      const expected = WebAssembly.Module.customSections(module, query)
      assert.equal(api['count-payloads'](matches), expected.length)
      api.put(data, bytes.length - 1, 99)
      expected.forEach((buffer, i) => {
        const b = api['payload-at'](matches, i)
        assert.deepEqual(Array.from({length: api.size(b)}, (_, j) => api.byte(b, j)), [...new Uint8Array(buffer)])
      })
    }
  }
  // Continue checking labels after a match, bounded by each section's own end.
  const customPrefix = [...header, ...section(0, name(''))]
  const customStart = customPrefix.length + 2
  for (const [bad, status] of [[[1, 255], customStart + 1], [[2, 65], 100 + customStart + 1], [[128], 200 + customStart + 1]]) {
    assert.equal(api.failure(input([...customPrefix, ...section(0, bad), ...section(0, name(''))])), status)
  }
  const types = section(1, [4, 95, 0, 96, 1, 127, 1, 126, 96, 1, 124, 1, 124, 96, 1, 126, 2, 126, 127])
  const imports = section(2, [3, ...name('m'), ...name('first'), 0, 1, ...name('m'), ...name('g'), 3, 127, 0,
    ...name('m'), ...name('last'), 0, 2])
  const exports = (entries) => section(7, [...unsignedLeb(entries.length), ...entries.flatMap(([n,k,i]) => [...name(n), k, ...unsignedLeb(i)])])
  const names = [['local', 0, 2], ['広', 0, 0], ['last', 0, 1], ['global', 3, 0], ['', 0, 0]]
  const body = [0, 32, 0, 65, 42, 11]
  const bytes = Uint8Array.from([...header, ...types, ...imports, ...section(3, [1, 3]), ...exports(names),
    ...section(10, [1, body.length, ...body])])
  const runtime = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {first: BigInt, last: x => x, g: 4}}).exports
  assert.deepEqual(runtime.local(17n), [17n, 42])
  assert.equal(runtime['広'](3), 3n)
  assert.equal(runtime.last(2.5), 2.5)
  for (const [mnemonic, onSuccess] of [['br_on_cast', true], ['br_on_cast_fail', false]]) {
    for (const nullable of [false, true]) {
      const wat = `(module
        (type $a (array i32))
        (import "trace" "visit" (func $visit (param eqref) (result eqref)))
        (func (export "probe") (param eqref) (result i32) (local i32)
          (block (result eqref eqref)
            local.get 0 call $visit ref.null none
            ${mnemonic} 0 (ref null eq) (ref ${nullable ? 'null ' : ''}$a)
            drop drop ref.null eq local.get 0)
          ref.is_null local.set 1 ref.is_null i32.const 10 i32.mul local.get 1 i32.add))`
      const original = execFileSync('wasm-tools', ['parse'], {input: wat})
      const source = recover(original, 'probe')
      assert.match(source, /\(pair\/T \(Nullable eq\/T\) \(Nullable eq\/T\)\)/, source)
      for (const bytes of [original, compile(source)]) {
        const visits = []
        const api = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
          trace: {visit(value) { visits.push(value); return value }},
        }).exports
        assert.equal(api.probe(42), nullable === onSuccess ? 1 : 10)
        assert.equal(api.probe(null), 11)
        assert.deepEqual(visits, [42, null])
      }
    }
  }
  const makeStruct = new WebAssembly.Instance(new WebAssembly.Module(execFileSync('wasm-tools', ['parse'],
    {input: '(module (type $s (struct)) (func (export "make") (result eqref) struct.new $s))'}))).exports.make
  for (const [branch, success] of [['br_on_cast', true], ['br_on_cast_fail', false]]) {
    for (const nullable of [false, true]) {
      const matched = nullable ? 'i31ref' : '(ref i31)'
      const residual = nullable ? '(ref eq)' : 'eqref'
      const original = execFileSync('wasm-tools', ['parse'], {input: `(module
        (import "m" "read" (func $read (param eqref) (result eqref)))
        (import "m" "hit" (func $hit (param ${matched}) (result i32)))
        (import "m" "miss" (func $miss (param ${residual}) (result i32)))
        (func (export "probe") (param eqref) (result i32)
          (block (result ${success ? matched : residual})
            local.get 0 call $read
            ${branch} 0 (ref null eq) ${matched}
            call ${success ? '$miss' : '$hit'} return)
          call ${success ? '$hit' : '$miss'}))`})
      const recovered = recover(original, 'probe')
      assert.match(recovered, /\(ref\/test /, recovered)
      for (const bytes of [original, compile(recovered)]) {
        const visits = []
        const {probe} = new WebAssembly.Instance(new WebAssembly.Module(bytes), {m: {
          read(value) { visits.push(['read', value]); return value },
          hit(value) { visits.push(['hit', value]); return 42 },
          miss(value) { visits.push(['miss', value]); return 17 },
        }}).exports
        for (const value of [null, -1073741824, 0, 1073741823, makeStruct()]) {
          const hit = typeof value === 'number' || (nullable && value === null)
          assert.equal(probe(value), hit ? 42 : 17)
          const calls = visits.splice(0)
          assert.deepEqual(calls.map(([name]) => name), ['read', hit ? 'hit' : 'miss'])
          assert.equal(calls[0][1], value)
          assert.equal(calls[1][1], value)
        }
      }
    }
  }
  const i31Module = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (export "packed") (result (ref i31))
      i64.const 6945585311769240651 i32.wrap_i64 ref.i31)
    (func (export "pack") (param i32) (result i31ref) local.get 0 ref.i31)
    (func (export "signed") (param i31ref) (result i32) local.get 0 i31.get_s)
    (func (export "unsigned") (param i31ref) (result i32) local.get 0 i31.get_u)
    (func (export "discard") (param i31ref) (result i32) local.get 0 i31.get_u drop i32.const 42)
    (func (export "compute") (param i32) (result i32)
      i32.const 42 local.get 0 i32.div_s ref.i31 ref.is_null)
    (func (export "unpack") (param eqref) (result i32)
      (block (result (ref i31))
        local.get 0 br_on_cast 0 (ref null eq) (ref i31)
        drop i32.const -1 return)
      i31.get_u))`})
  const originalI31 = new WebAssembly.Instance(new WebAssembly.Module(i31Module)).exports
  const casesI31 = {
    packed: [[[], Number(BigInt.asIntN(31, 6945585311769240651n))]],
    pack: [0, -1, 0x40000000, 0x7fffffff, -2147483648].map(n => [[n], Number(BigInt.asIntN(31, BigInt(n)))]),
    signed: [[[-1073741824], -1073741824], [[-1], -1], [[null], WebAssembly.RuntimeError]],
    unsigned: [[[-1073741824], 0x40000000], [[-1], 0x7fffffff], [[null], WebAssembly.RuntimeError]],
    discard: [[[1], 42], [[null], WebAssembly.RuntimeError]],
    compute: [[[7], 0], [[0], WebAssembly.RuntimeError]],
    unpack: [[[-1], 0x7fffffff], [[makeStruct()], -1], [[null], -1]],
  }
  for (const [name, cases] of Object.entries(casesI31)) {
    const rebuilt = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(i31Module, name)))).exports
    for (const fn of [originalI31[name], rebuilt[name]]) {
      for (const [args, expected] of cases) {
        if (expected === WebAssembly.RuntimeError) assert.throws(() => fn(...args), expected)
        else assert.equal(fn(...args), expected)
      }
    }
  }
  const refineEq = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (export "present") (param eqref) (result eqref)
      local.get 0 ref.as_non_null))`})
  const refineSource = recover(refineEq, 'present')
  for (const bytes of [refineEq, compile(refineSource)]) {
    const {present} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(present(42), 42)
    assert.throws(() => present(null), WebAssembly.RuntimeError)
  }
  for (const check of Object.values(checks)) check(compile, fixture)
  checkRecoveredWide(compile, recover, work)
  assert.equal(recover(bytes, 'absent'), 'missing')
  const reexported = new WebAssembly.Module(compile(recover(bytes, '広')))
  const host = new WebAssembly.Instance(reexported, {m: {first: BigInt}})
  assert.equal(host.exports['広'](42), 42n)
  const globalSource = recover(bytes, 'global')
  const importedCell = new WebAssembly.Global({value: 'i32'}, 42)
  const globalInstance = new WebAssembly.Instance(new WebAssembly.Module(compile(globalSource)), {m: {g: importedCell}})
  assert.equal(globalInstance.exports.global, importedCell)
  const mixedResult = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(bytes, 'local'))))
  assert.deepEqual(mixedResult.exports.local(5000000000n), [5000000000n, 42])
  const oddLabel = 'quote"\\\n\u0000🙂'
  const localTypes = section(1, [2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127])
  const mixedImports = section(2, [2, ...name('m'), ...name('g'), 3, 127, 0, ...name('m'), ...name('f'), 0, 1])
  const prefix = [...header, ...localTypes, ...mixedImports, ...section(3, [2, 1, 0]),
    ...exports([['reconstructed', 0, 1], [oddLabel, 0, 2], ['', 0, 2]])]
  assert.equal(recover(prefix, oddLabel), 'count')
  const originalBytes = Uint8Array.from([...prefix, ...section(10, [2, 4, 0, 65, 33, 11, 7, 0, 32, 1, 32, 0, 107, 11])])
  const original = new WebAssembly.Instance(new WebAssembly.Module(originalBytes), {m: {g: 1, f: () => 5}}).exports
  for (const label of ['reconstructed', oddLabel, '']) {
    const recovered = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(originalBytes, label)))).exports
    assert.deepEqual(Object.keys(recovered), [label])
    for (const [x, y] of [[7, 11], [-2147483648, 7], [0, -1]]) {
      assert.equal(recovered[label](x, y), original[label](x, y))
    }
  }
  function localNames(payload) {
    return section(0, [...name('name'), 2, ...unsignedLeb(payload.length), ...payload])
  }
  for (const [labels, expected] of [
    [['left', '右'], ['left', '右']],
    [['width', 'width'], ['width', 'p1']],
    [['p1', 'v3'], ['p0', 'p1']],
    [['bad);(', 'true'], ['p0', 'p1']],
    [['a2_0', 'held'], ['p0', 'p1']],
    [['f32-value'], ['f32-value', 'p1']],
  ]) {
    const payload = [1, 2, labels.length, ...labels.flatMap((label, i) => [i, ...name(label)])]
    const source = recover([...originalBytes, ...localNames(payload)], oddLabel)
    assert.ok(source.includes(`[(${expected[0]} i32/T) (${expected[1]} i32/T)]`), source)
    assert.ok(source.includes(`(i32/- ${expected[1]} ${expected[0]})`), source)
    const rebuilt = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
    assert.equal(rebuilt[oddLabel](7, 11), 4)
  }
  const highSlot = [1, 2, 2, 0, ...name('left'), ...unsignedLeb(0xffffffff), ...name('left')]
  assert.match(recover([...originalBytes, ...localNames(highSlot)], oddLabel), /\[\(left i32\/T\) \(p1 i32\/T\)\]/)
  const oldNames = localNames([1, 2, 2, 0, ...name('old'), 1, ...name('also-old')])
  const newNames = localNames([1, 2, 1, 1, ...name('fresh')])
  const replaced = recover([...originalBytes, ...oldNames, ...newNames], oddLabel)
  assert.ok(replaced.includes('[(p0 i32/T) (fresh i32/T)]'), replaced)
  const partialNames = [1, 2, 2, 0, ...name('early'), 1, 1, 255]
  assert.equal(recover([...originalBytes, ...localNames(partialNames)], oddLabel), recover(originalBytes, oddLabel))
  const twoNamedFunctions = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func $helper (param $base i32) (result i32)
      local.get $base i32.const 1 i32.add local.set $base local.get $base)
    (func (export "run") (param $amount i32) (result i32) local.get $amount call $helper))`})
  const namedHelperSource = recover(twoNamedFunctions, 'run')
  assert.ok(namedHelperSource.includes('[(base i32/T)]') && namedHelperSource.includes('[(amount i32/T)]'), namedHelperSource)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(namedHelperSource))).exports.run(40), 41)
  const recursiveNamed = execFileSync('wasm-tools', ['parse'], {input: `(module
    (import "host" "start-value" (func $seed (result i32)))
    (func $countdown (param $remaining i32) (result i32)
      local.get $remaining i32.eqz if (result i32) call $seed else
        local.get $remaining i32.const 1 i32.sub return_call $countdown end)
    (func $entry (export "run-counter") (param $countdown i32) (result i32)
      local.get $countdown call $countdown))`})
  const recursiveSource = recover(recursiveNamed, 'run-counter')
  for (const fragment of ['(import/fn seed "host" "start-value"', '(fn/private countdown [(remaining',
    '(fn/private entry [(p0', '(countdown p0)', '(seed)', '(export "run-counter" entry)']) {
    assert.ok(recursiveSource.includes(fragment), recursiveSource)
  }
  const recursiveApi = new WebAssembly.Instance(new WebAssembly.Module(compile(recursiveSource)),
    {host: {'start-value': () => 73}}).exports
  assert.deepEqual(Object.keys(recursiveApi), ['run-counter'])
  assert.equal(recursiveApi['run-counter'](10000), 73)

  const unnamedHelpers = execFileSync('wasm-tools', ['parse'], {input: `(module
    (func (result i32) i32.const 41)
    (func (result i32) i32.const 9)
    (func (export "difference") (result i32) call 1 call 0 i32.sub))`})
  function withFunctionNames(binary, entries) {
    const map = [...unsignedLeb(entries.length), ...entries.flatMap(([index, label]) => [...unsignedLeb(index), ...name(label)])]
    return [...binary, ...section(0, [...name('name'), 1, ...unsignedLeb(map.length), ...map])]
  }
  for (const [entries, labels] of [
    [[[0, 'value'], [1, 'value'], [2, 'difference']], ['value', 'f1', 'difference']],
    [[[0, 'f1'], [1, 'fn'], [2, 'unsafe name']], ['f0', 'f1', 'f2']],
    [[[0, 'old'], [0, 'bad-order']], ['f0', 'f1', 'f2']],
  ]) {
    const recoveredSource = recover(withFunctionNames(unnamedHelpers, entries), 'difference')
    for (const label of labels) assert.ok(recoveredSource.includes(`(fn/private ${label} `), recoveredSource)
    assert.ok(recoveredSource.includes(`(export "difference" ${labels[2]})`), recoveredSource)
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(recoveredSource))).exports.difference(), -32)
  }
  const debugName = '演算 "debug"\\\n\u0000🙂'
  function withDebugName(payload) {
    const subsection = [0, ...unsignedLeb(payload.length), ...payload]
    return Uint8Array.from([...originalBytes, ...section(0, [...name('name'), ...subsection])])
  }
  const anonymousSource = recover(originalBytes, oddLabel)
  assert.ok(!anonymousSource.includes('(module/name'))
  assert.equal(recover(withDebugName([0]), oddLabel), anonymousSource)
  assert.equal(recover(withDebugName([1, 255]), oddLabel), anonymousSource)
  const labeledSource = recover(withDebugName(name(debugName)), oddLabel)
  const nameLine = labeledSource.split('\n')[0]
  assert.ok(nameLine.startsWith('(module/name '))
  assert.equal(JSON.parse(nameLine.slice('(module/name '.length, -1)), debugName)
  const rebuiltNamed = compile(labeledSource)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(rebuiltNamed)).exports[oddLabel](7, 11), 4)
  assert.equal(recover(rebuiltNamed, oddLabel).split('\n')[0], nameLine)
  function readGlobal(index, globals, dependencies = mixedImports, code = [0, 35, ...unsignedLeb(index), 11]) {
    return Uint8Array.from([...header, ...localTypes, ...dependencies, ...section(3, [1, 1]),
      ...section(6, globals), ...exports([['read', 0, 1]]), ...section(10, [1, code.length, ...code])])
  }
  for (const [prefix, message] of [
    [[], 'invalid global'], [[65, 1, 65, 2], 'invalid global'],
    [[66, 1], 'unsupported initializer'], [[65, 1, 106], 'invalid global'],
    [[35, 9], 'unknown global'],
  ]) {
    const globals = [1, 100, 109, 1, ...prefix, 251, 156, 0, 11]
    assert.equal(recover(readGlobal(1, globals), 'read'), message)
  }
  const globals = [2, 127, 1, 65, 11, 11, 127, 0, 65, 127, 11]
  const mixedGlobals = [4, 126, 0, 66, 127, 11, 125, 0, 67, 11, 0, 0, 0, 11,
    124, 0, 68, 11, 0, 0, 0, 0, 0, 0, 0, 11, 127, 0, 65, 127, 11]
  const readModule = readGlobal(4, mixedGlobals)
  const recoveredRead = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(readModule, 'read')))).exports
  const originalRead = new WebAssembly.Instance(new WebAssembly.Module(readModule), {m: {g: 41, f: () => 5}}).exports
  assert.equal(originalRead.read(), -1)
  assert.equal(recoveredRead.read(), originalRead.read())
  assert.equal(recover(readGlobal(3, globals), 'read'), 'unknown global')
  assert.equal(recover(readGlobal(1, mixedGlobals), 'read'), 'invalid')
  for (const malformed of [[124, 0, 68, 0, 11], [126, 0, 66, ...Array(9).fill(128), 1, 11]])
    assert.equal(recover(readGlobal(1, [1, ...malformed]), 'read'), 'global read error')
  assert.equal(recover(readGlobal(1, [1, 127, 0, 65, 128]), 'read'), 'global read error')
  const ref = (i, mutable = 0) => [127, mutable, 35, ...unsignedLeb(i), 11]
  const chain = readGlobal(3, [3, 127, 0, 65, 125, 11, ...ref(1), ...ref(2)])
  const originalChain = new WebAssembly.Instance(new WebAssembly.Module(chain), {m: {g: 7, f: () => 5}}).exports
  const rebuiltChain = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(chain, 'read')))).exports
  assert.equal(originalChain.read(), -3)
  assert.equal(rebuiltChain.read(), originalChain.read())
  function checkImportedGlobal(binary, owner, field, evaluate) {
    const original = new WebAssembly.Module(binary)
    const rebuilt = new WebAssembly.Module(compile(recover(binary, 'read')))
    assert.deepEqual(WebAssembly.Module.imports(rebuilt), [{module: owner, name: field, kind: 'global'}])
    for (const x of [-2147483648, -3, 0, 5, 2147483647]) {
      const imports = {m: {f: () => 0}}
      imports[owner] ??= {}
      imports[owner][field] = new WebAssembly.Global({value: 'i32'}, x)
      for (const mod of [original, rebuilt])
        assert.equal(new WebAssembly.Instance(mod, imports).exports.read(), evaluate(x))
    }
  }
  checkImportedGlobal(readGlobal(0, [0]), 'm', 'g', x => x)
  checkImportedGlobal(readGlobal(2, [2, ...ref(0), ...ref(1)]), 'm', 'g', x => x)
  const owner = 'host"🙂', field = 'seed\\雪'
  const labeled = section(2, [2, ...name(owner), ...name(field), 3, 127, 0, ...name('m'), ...name('f'), 0, 1])
  checkImportedGlobal(readGlobal(2, [2, ...ref(0), 127, 0, 35, 1, 35, 1, 106, 11], labeled),
    owner, field, x => (x + x) | 0)
  checkImportedGlobal(readGlobal(1, [1, ...ref(0, 1)]), 'm', 'g', x => x)
  for (const index of [1, 2, 0xffffffff])
    assert.equal(recover(readGlobal(1, [1, ...ref(index)]), 'read'), 'unknown global')
  assert.equal(recover(readGlobal(2, [2, 127, 1, 65, 0, 11, ...ref(1)]), 'read'), 'mutable global')
  assert.equal(recover(readGlobal(2, [2, 126, 0, 66, 0, 11, ...ref(1)]), 'read'), 'unsupported global type')
  const pairImports = section(2, [4, ...name('m'), ...name('unused'), 3, 127, 0,
    ...name('a'), ...name('seed'), 3, 127, 0, ...name('b'), ...name('seed'), 3, 127, 0,
    ...name('m'), ...name('f'), 0, 1])
  const difference = readGlobal(3, [1, 127, 0, 35, 1, 35, 2, 107, 11], pairImports)
  const differenceModule = new WebAssembly.Module(compile(recover(difference, 'read')))
  assert.deepEqual(WebAssembly.Module.imports(differenceModule), [
    {module: 'a', name: 'seed', kind: 'global'}, {module: 'b', name: 'seed', kind: 'global'},
  ])
  assert.equal(new WebAssembly.Instance(differenceModule, {a: {seed: 3}, b: {seed: 5}}).exports.read(), -2)
  const mutableImport = section(2, [2, ...name('m'), ...name('g'), 3, 127, 1, ...name('m'), ...name('f'), 0, 1])
  // Global 1 starts at the supplied immutable seed plus 1.
  // Return its old value and advance it by 2.
  // Interleave two instances to check ownership.
  const counter = readGlobal(1, [1, 127, 1, 35, 0, 65, 1, 106, 11], mixedImports,
    [0, 35, 1, 35, 1, 65, 2, 106, 36, 1, 11])
  for (const binary of [counter, compile(recover(counter, 'read'))]) {
    const mod = new WebAssembly.Module(binary)
    const instance = g => new WebAssembly.Instance(mod, {m: {g, f: () => 5}}).exports.read
    const a = instance(7), b = instance(-3)
    assert.deepEqual([a(), a(), b(), a(), b()], [8, 10, -2, 12, 0])
  }
  const literal = readGlobal(1, globals)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(recover(literal, 'read')))).exports.read(), 11)
  // Keep the old cell value on the stack while a store replaces it.
  const updateBody = [0, 35, 0, 65, 7, 36, 0, 11]
  for (const [code, shouldTrap, finalValue] of [
    [updateBody, false, 7],
    [[0, 65, 7, 36, 0, 0, 11], true, 7],
    [[0, 65, 1, 65, 0, 109, 36, 0, 65, 7, 11], true, 31],
  ]) {
    const raw = readGlobal(0, [0], mutableImport, code)
    const rebuilt = compile(recover(raw, 'read'))
    for (const binary of [raw, rebuilt]) {
      const g = new WebAssembly.Global({value: 'i32', mutable: true}, 31)
      const {read} = new WebAssembly.Instance(new WebAssembly.Module(binary), {m: {g, f: () => 5}}).exports
      if (shouldTrap) assert.throws(() => read(), WebAssembly.RuntimeError)
      else assert.equal(read(), 31)
      assert.equal(g.value, finalValue)
    }
  }
  assert.equal(recover(readGlobal(0, [0], mixedImports, updateBody), 'read'), 'immutable global')
  assert.equal(recover(readGlobal(0, [0], mutableImport, [0, 36, 0, 11]), 'read'), 'missing operand')
  const callbacks = section(2, [3, ...name('env'), ...name('seed'), 0, 1,
    ...name('env'), ...name('unused'), 3, 127, 0, ...name('env'), ...name('combine'), 0, 0])
  function callModule(ops, types = localTypes) {
    const code = [0, ...ops, 11]
    return Uint8Array.from([...header, ...types, ...callbacks, ...section(3, [1, 1]),
      ...exports([['run', 0, 2]]), ...section(10, [1, ...unsignedLeb(code.length), ...code])])
  }
  // Type 1 is both the procedure export and the seed import.
  // Type 0 returns i32.
  const procTypes = section(1, [2, 96, 0, 1, 127, 96, 1, 127, 0])
  for (const [ops, expected, traps] of [
    [[], [], false],
    [[32, 0, 16, 0], [42], false],
    [[32, 0, 16, 0, 32, 0, 18, 0, 0], [42, 42], false],
    [[32, 0, 16, 0, 65, 7, 15, 32, 0, 16, 0], [42], false],
    [[32, 0, 16, 0, 65, 1, 65, 0, 109, 15], [42], true],
    [[65, 1, 65, 0, 109, 15], [], true],
  ]) {
    const raw = callModule(ops, procTypes)
    for (const binary of [raw, compile(recover(raw, 'run'))]) {
      const seen = []
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
        unused: 0, combine: () => 0, seed: n => seen.push(n),
      }}).exports
      if (traps) assert.throws(() => run(42), WebAssembly.RuntimeError)
      else assert.equal(run(42), undefined)
      assert.deepEqual(seen, expected)
    }
  }
  // This Wasm trampoline lets two already-instantiated modules call one another.
  const trampoline = new WebAssembly.Instance(new WebAssembly.Module(execFileSync(
    'wasm-tools', ['parse'], {input: `(module
      (type $step (func (param i32)))
      (table (export "table") 1 funcref)
      (func (export "step") (param i32)
        (if (local.get 0) (then
          (return_call_indirect (type $step) (i32.sub (local.get 0) (i32.const 1)) (i32.const 0))))))`},
  ))).exports
  const forwarding = callModule([32, 0, 18, 0], procTypes)
  const recovered = compile(recover(forwarding, 'run'))
  assert.match(execFileSync('wasm-tools', ['print'], {input: recovered, encoding: 'utf8'}), /\breturn_call 0\b/)
  const throughHelper = compile(`
    (import/fn next "env" "seed" [i32/T] unit/T)
    (fn/private helper [(n i32/T)] unit/T (return (next n)))
    (fn/private entry [(n i32/T)] unit/T (helper n))
    (export/values "run" entry)`)
  for (const binary of [forwarding, recovered, throughHelper]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
      unused: 0, combine: () => 0, seed: trampoline.step,
    }}).exports
    trampoline.table.set(0, run)
    assert.equal(run(100_000), undefined)
  }
  assert.equal(recover(callModule([18, 1], procTypes), 'run'), 'signature')
  for (const imported of [false, true]) {
    const initial = -(1n << 63n) + 123n
    const decl = imported ? '(import "host" "slot" (global $g (mut i64)))'
      : `(global $g (mut i64) (i64.const ${initial}))`
    const raw = assemble(`(module ${decl}
      (func (export "swap") (param i64 i32) (result i64)
        global.get $g local.get 0 global.set $g local.get 1 if unreachable end))`)
    for (const binary of [raw, compile(recover(raw, 'swap'))]) {
      const slot = new WebAssembly.Global({value: 'i64', mutable: true}, initial)
      const {swap} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slot}}).exports
      assert.equal(swap(1n << 60n, 0), initial)
      assert.throws(() => swap(-7n, 1), WebAssembly.RuntimeError)
      assert.equal(swap(17n, 0), -7n)
      if (imported) assert.equal(slot.value, 17n)
    }
  }
  for (const decl of ['(global $g i64 (i64.const 9007199254740993))',
    '(import "host" "seed" (global $g i64))']) {
    const raw = assemble(`(module ${decl} (func (export "read") (result i64) global.get $g))`)
    for (const binary of [raw, compile(recover(raw, 'read'))]) {
      const {read} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {seed: 9007199254740993n}}).exports
      assert.equal(read(), 9007199254740993n)
    }
    const bad = assemble(`(module ${decl} (func (export "set") i64.const 0 global.set $g))`)
    assert.equal(recover(bad, 'set'), 'immutable global')
  }
  for (const imported of [false, true]) {
    const literal = -9007199254740993n
    const seed = imported ? '(import "host" "seed" (global $seed i64))'
      : `(global $seed i64 (i64.const ${literal}))`
    const raw = assemble(`(module ${seed} (global $first i64 (global.get $seed))
      (global $last i64 (global.get $first)) (global $cell (mut i64) (global.get $last))
      (func (export "read") (result i64) global.get $last)
      (func (export "swap") (param i64) (result i64) global.get $cell local.get 0 global.set $cell))`)
    for (const name of ['read', 'swap']) {
      const rebuilt = compile(recover(raw, name))
      for (const binary of [raw, rebuilt]) {
        const module = new WebAssembly.Module(binary)
        for (const value of [1n << 60n, -(1n << 63n)]) {
          const fn = new WebAssembly.Instance(module, {host: {seed: value}}).exports[name]
          assert.equal(fn(17n), imported ? value : literal)
          if (name === 'swap') assert.equal(fn(42n), 17n)
        }
      }
    }
  }
  for (const [seed, index, error] of [
    ['(global (mut i64) (i64.const 0))', 0, 'mutable global'],
    ['(import "h" "v" (global (mut i64)))', 0, 'mutable global'],
    ['(global i32 (i32.const 0))', 0, 'unsupported global type'],
    ['(import "h" "v" (global i32))', 0, 'unsupported global type'],
    ['', 0, 'unknown global'], ['', 1, 'unknown global'],
  ]) {
    const bad = assemble(`(module ${seed} (global $g i64 (global.get ${index}))
      (global i64 (i64.const 1)) (func (export "read") (result i64) global.get $g))`)
    assert.equal(recover(bad, 'read'), error)
  }
  for (const [op, calc] of [
    ['add', (a, b) => a + b], ['sub', (a, b) => a - b], ['mul', (a, b) => a * b],
  ]) {
    const a = (1n << 63n) - 1n, b = -13n
    for (const imported of [false, true]) {
      const inputs = imported
        ? '(import "h" "a" (global $a i64)) (import "h" "b" (global $b i64))'
        : `(global $a i64 (i64.const ${a})) (global $b i64 (i64.const ${b}))`
      const raw = assemble(`(module ${inputs}
        (global $middle i64 (i64.${op} (global.get $a) (global.get $b)))
        (global $result (mut i64) (i64.sub (i64.const 9) (i64.mul (global.get $middle) (i64.const -3))))
        (func (export "read") (result i64) global.get $result))`)
      const rebuilt = compile(recover(raw, 'read'))
      for (const [left, right] of [[a, b], [-1n << 63n, 1n], [a, 1n], [0n, -1n]]) {
        const inner = calc(imported ? left : a, imported ? right : b)
        const expected = BigInt.asIntN(64, 9n - inner * -3n)
        for (const binary of [raw, rebuilt]) {
          const {read} = new WebAssembly.Instance(new WebAssembly.Module(binary), {h: {a: left, b: right}}).exports
          assert.equal(read(), expected)
        }
      }
    }
  }
  for (const [ops, message] of [
    ['i64.const 1 i64.add', 'invalid global'], ['i64.const 1 i64.const 2', 'invalid global'],
    ['i64.const 1 i64.const 2 i32.mul', 'unsupported initializer'],
    ['i64.const 1 i64.const 2 i64.div_s', 'unsupported initializer'],
  ]) {
    const bad = assemble(`(module (global $g i64 ${ops}) (func (export "read") (result i64) global.get $g))`)
    assert.equal(recover(bad, 'read'), message)
  }
  const wrongWidth = assemble(`(module (global (mut i64) (i64.const 0))
    (func (export "set") i32.const 0 global.set 0))`)
  assert.equal(recover(wrongWidth, 'set'), 'invalid')
  for (const n of [-9223372036854775808n, -4294967295n, 9007199254740993n, 9223372036854775807n]) {
    const original = assemble(`(module (func (export "wrap") (result i32) i64.const ${n} i32.wrap_i64))`)
    const source = recover(original, 'wrap')
    assert.ok(source.includes(`(i64/literal "${n}")`), source)
    for (const binary of [original, compile(source)]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.wrap(), Number(BigInt.asIntN(32, n)))
    }
  }
  // Hint offsets count the locals vector.
  // Only function imports occupy a function index.
  const conditionalBody = [0, 32, 0, 4, 127, 65, 0, 5, 65, 1, 11,
    4, 127, 65, 22, 5, 65, 33, 11, 11]
  const hintModule = (metadata = []) => Uint8Array.from([...header,
    ...section(1, [1, 96, 1, 127, 1, 127]),
    ...section(2, [2, ...name('m'), ...name('g'), 3, 127, 0, ...name('m'), ...name('f'), 0, 0]),
    ...section(3, [2, 0, 0]), ...exports([['plain', 0, 1], ['run', 0, 2]]), ...metadata,
    ...section(10, [2, conditionalBody.length, ...conditionalBody, conditionalBody.length, ...conditionalBody])])
  const withHints = payload => hintModule(section(0, [...name('metadata.code.branch_hint'), ...payload]))
  const hints = [1, 2, 2, 3, 1, 0, 11, 1, 1]
  const combinedHints = (branch, frequency) => recover(hintModule([
    ...section(0, [...name('metadata.code.branch_hint'), ...branch]),
    ...section(0, [...name('metadata.code.instr_freq'), ...frequency]),
  ]), 'run')
  const oneFrequency = [1, 2, 1, 3, 1, 255]
  assert.match(combinedHints(hints, oneFrequency), /if\/unlikely :frequency 255 /)
  assert.match(combinedHints(hints, [1, 2, 1, 3, 2, 255, 0]), /if\/unlikely \(!=/)
  for (const invalid of [[1, 2, 1, 3, 1, 2], hints.slice(0, -1)]) {
    assert.match(combinedHints(invalid, oneFrequency), /\(if :frequency 255 /)
  }
  const hinted = recover(withHints(hints), 'run')
  assert.deepEqual(hinted.match(/if\/(?:likely|unlikely)/g), ['if/unlikely', 'if/likely'])
  assert.doesNotMatch(recover(withHints(hints), 'plain'), /if\//)
  assert.doesNotMatch(recover(hintModule(), 'run'), /if\//)
  assert.doesNotMatch(recover(withHints(hints.slice(0, -1)), 'run'), /if\//)
  const reassembled = compile(hinted)
  const hintBytes = WebAssembly.Module.customSections(new WebAssembly.Module(reassembled), 'metadata.code.branch_hint')
  assert.equal(hintBytes.length, 1)
  const printed = execFileSync('wasm-tools', ['print'], {input: reassembled, encoding: 'utf8'})
  assert.deepEqual([...printed.matchAll(/@metadata\.code\.branch_hint "(.*?)"\)\s+if\b/g)].map(m => m[1]), ['\\00', '\\01'])
  const {run: hintedRun} = new WebAssembly.Instance(new WebAssembly.Module(reassembled)).exports
  assert.deepEqual([hintedRun(0), hintedRun(1)], [22, 33])

  {
    const label = 'metadata.code.compilation_priority'
    const priority = payload => section(0, [...name(label), ...payload])
    const decode = bytes => WebAssembly.Module.customSections(new WebAssembly.Module(bytes), label)
      .map(buffer => [...new Uint8Array(buffer)])
    const records = [2, 1, 1, 0, 1, 0, 2, 1, 0, 4, 130, 1, 127, 99]
    const both = hintModule([...priority(records), ...section(0, [...name('metadata.code.branch_hint'), ...hints])])
    const chosen = recover(both, 'run')
    assert.match(chosen, /:priority \[130 127\]/)
    assert.doesNotMatch(chosen, /:priority \[0\]/)
    assert.match(chosen, /if\/likely/)
    const rebuilt = compile(chosen)
    assert.deepEqual(decode(rebuilt), [[1, 0, 1, 0, 3, 130, 1, 127]])
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(rebuilt)).exports
    assert.deepEqual([run(0), run(1)], [22, 33])
    assert.match(recover(both, 'plain'), /:priority \[0\]/)
    for (const payload of [
      records.slice(0, -1), [...records, 0], [1, 0, 1, 0, 1, 1], [1, 3, 1, 0, 1, 1],
      [1, 2, 1, 0, 0], [1, 2, 1, 0, 1, 128], [1, 2, 1, 0, 2, 1, 128],
      [1, 2, 1, 1, 1, 7], [1, 2, 2, 0, 1, 1, 0, 1, 2],
    ]) {
      assert.equal(recover(hintModule(priority(payload)), 'run'), recover(hintModule(), 'run'))
    }
    const plain = '(fn f [] i32/T 42)'
    assert.deepEqual(compile('(fn/private unused [] i32/T :priority [1] 0) ' + plain), compile(plain))
    assert.deepEqual(decode(compile(plain)), [])
    const imported = compile(`
      (import/fn step "m" "step" [i32/T] i32/T)
      (fn/private inc [(n i32/T)] i32/T :priority [130 127] (step n))
      (fn run [] i32/T :priority [4294967295] (inc 41))`)
    const expected = [[2, 1, 1, 0, 5, 255, 255, 255, 255, 15, 2, 1, 0, 3, 130, 1, 127]]
    for (const bytes of [imported, compile(fixture.recoverAll(imported))]) {
      assert.deepEqual(decode(bytes), expected)
      const env = {m: {step: n => n + 1}}
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(bytes), env).exports.run(), 42)
    }
  }

  {
    checkCallTargets(compile, fixture)
    checkConditionalFrequencies(compile, fixture)
    checkStartFunctions(compile, fixture)
    checkLoopFrequencies(compile, fixture)
    checkIndirectFrequencies(compile, fixture)
    const label = 'metadata.code.instr_freq'
    const imports = Array.from({length: 130}, (_, i) =>
      `(import/fn ext${i} "m" "fun" [i32/T] i32/T)`).join('\n')
    const raw = compile(`${imports}
      (fn/private add [(n i32/T)] i32/T (+ n 1))
      (fn run [(x i32/T)] i32/T :priority [42]
        (if/likely (= x 0)
          (call/frequency 127 (add (call/frequency 32 (add 40))))
          (call/frequency 255 (ext129 x))))`)
    const source = recover(raw, 'run')
    assert.match(source, /:priority \[42\]/)
    assert.match(source, /if\/likely/)
    assert.deepEqual(source.match(/call\/frequency \d+/g), ['call/frequency 32', 'call/frequency 127', 'call/frequency 255'])
    // The first body has a single-byte size and follows a single-byte function count.
    for (const [binary, base] of [[raw, 130], [compile(source), 1]]) {
      const module = new WebAssembly.Module(binary)
      const [data] = WebAssembly.Module.customSections(module, label)
      const payload = [...new Uint8Array(data)]
      const prefix = [1, ...unsignedLeb(base), 3]
      assert.deepEqual(payload.splice(0, prefix.length), prefix)
      const [, , start] = knownSections(binary).find(([id]) => id === 10)
      assert.equal(binary[start], 2)
      assert.ok(binary[start + 1] < 128)
      for (const [opcode, target, frequency] of [[16, base + 1, 32], [18, base + 1, 127], [18, base - 1, 255]]) {
        const [offset, length, value] = payload.splice(0, 3)
        assert.deepEqual([length, value], [1, frequency])
        const instruction = [opcode, ...unsignedLeb(target)]
        const at = start + 2 + offset
        assert.deepEqual([...binary.slice(at, at + instruction.length)], instruction)
      }
      assert.deepEqual(payload, [])
      const {run} = new WebAssembly.Instance(module, {m: {fun: n => n + 1}}).exports
      assert.deepEqual([run(0), run(1)], [42, 2])
    }
    const direct = payload => Uint8Array.from([...header,
      ...section(1, [1, 96, 0, 1, 127]), ...section(3, [2, 0, 0]), ...exports([['run', 0, 1]]),
      ...section(0, [...name(label), ...payload]),
      ...section(10, [2, 4, 0, 65, 42, 11, 4, 0, 16, 0, 11])])
    assert.match(recover(direct([1, 1, 1, 1, 1, 0]), 'run'), /call\/frequency 0/)
    for (const payload of [[1, 1, 1, 2, 1, 16], [1, 1, 1, 1, 1], [1, 1, 2, 1, 1, 32, 1, 1, 64]]) {
      const ordinary = recover(direct(payload), 'run')
      assert.doesNotMatch(ordinary, /call\/frequency/)
      const module = new WebAssembly.Module(compile(ordinary))
      assert.equal(WebAssembly.Module.customSections(module, label).length, 0)
      assert.equal(new WebAssembly.Instance(module).exports.run(), 42)
    }
  }

  const branchModule = assemble(String.raw`(module
    (func (export "count") (param $n i32) (result i32)
      (local $remaining i32) (local $visits i32)
      local.get $n local.set $remaining
      block $exit
        local.get $n i32.eqz
        (@metadata.code.branch_hint "\00") br_if $exit
        loop $again
          local.get $visits i32.const 1 i32.add local.set $visits
          local.get $remaining i32.const 1 i32.sub local.tee $remaining
          (@metadata.code.branch_hint "\01") br_if $again
        end
        local.get $visits return
      end
      i32.const 7))`)
  const branchSource = recover(branchModule, 'count')
  assert.deepEqual(branchSource.match(/if\/(?:likely|unlikely)/g), ['if/unlikely', 'if/likely'])
  const branchBinary = compile(branchSource)
  const branchText = execFileSync('wasm-tools', ['print'], {input: branchBinary, encoding: 'utf8'})
  assert.deepEqual([...branchText.matchAll(/@metadata\.code\.branch_hint "(.*?)"\)\s+if\b/g)].map(m => m[1]), ['\\00', '\\01'])
  for (const binary of [branchModule, branchBinary]) {
    const {count} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.deepEqual([count(0), count(1), count(4096)], [7, 1, 4096])
  }

  for (const [operand, expected] of [['ref.null $f', 41], ['ref.func $inc', 42]]) {
    const original = assemble(`(module
      (type $f (func (param i32) (result i32)))
      (import "host" "tick" (func $tick (param i32) (result i32)))
      (func $inc (type $f) local.get 0 i32.const 1 i32.add)
      (elem declare func $inc)
      (func (export "run") (param i32) (result i32)
        block (result i32)
          i32.const 41 call $tick local.get 0 i32.div_s
          ${operand} br_on_null 0
          call_ref $f call $tick
        end))`)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const seen = []
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary),
        {host: {tick(x) { seen.push(x); return x }}}).exports
      assert.equal(run(1), expected)
      assert.deepEqual(seen.splice(0), expected === 41 ? [41] : [41, 42])
      assert.throws(() => run(0), WebAssembly.RuntimeError)
      assert.deepEqual(seen, [41])
    }
  }

  const nullProbe = assemble(`(module
    (import "env" "observe" (func $observe (param i32)))
    (func (export "probe") (param i32) (result i32)
      ref.null extern
      local.get 0 call $observe
      i32.const 42 local.get 0 i32.div_s drop
      ref.is_null))`)
  const nullEquality = assemble(`(module
    (type $record (struct (field i32)))
    (type $items (array i32))
    (import "env" "observe" (func $observe (param i32)))
    (func (export "probe") (param i32) (result i32)
      ref.null $record local.get 0 call $observe
      i32.const 42 local.get 0 i32.div_s drop
      ref.null $items ref.eq))`)
  const nullTest = assemble(`(module
    (type $record (struct (field i32)))
    (type $items (array i32))
    (import "env" "observe" (func $observe (param i32)))
    (func (export "probe") (param i32) (result i32)
      ref.null $record local.get 0 call $observe
      i32.const 42 local.get 0 i32.div_s drop
      ref.cast (ref null $items) ref.test (ref null $items)))`)
  for (const original of [nullProbe, nullEquality, nullTest]) {
    for (const binary of [original, compile(recover(original, 'probe'))]) {
      const seen = []
      const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary),
        {env: {observe: value => seen.push(value)}}).exports
      assert.equal(probe(7), 1)
      assert.throws(() => probe(0), WebAssembly.RuntimeError)
      assert.deepEqual(seen, [7, 0])
    }
  }

  const functionRefProbe = assemble(`(module
    (import "env" "observe" (func $observe (param i32)))
    (elem declare func $observe)
    (func (export "probe") (param i32) (result i32)
      ref.func $observe local.get 0 call $observe
      i32.const 42 local.get 0 i32.div_s drop ref.is_null))`)
  for (const binary of [functionRefProbe, compile(recover(functionRefProbe, 'probe'))]) {
    const seen = []
    const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary),
      {env: {observe: n => seen.push(n)}}).exports
    assert.equal(probe(7), 0)
    assert.throws(() => probe(0), WebAssembly.RuntimeError)
    assert.deepEqual(seen, [7, 0])
  }

  const refBeforeCounter = assemble(`(module
    (func $target)
    (global (ref func) (ref.func $target))
    (global $count (mut i32) (i32.const 6))
    (func (export "probe") (result i32)
      ref.func $target ref.is_null global.get $count i32.add
      global.get $count i32.const 1 i32.add global.set $count))`)
  for (const binary of [refBeforeCounter, compile(recover(refBeforeCounter, 'probe'))]) {
    const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.deepEqual([probe(), probe()], [6, 7])
  }

  for (const opcode of ['call_ref', 'return_call_ref']) {
    const makeCall = (ref, after) => assemble(`(module
      (type $base (sub (func (param i32 i32) (result i32))))
      (type $derived (sub final $base (func (param i32 i32) (result i32))))
      (import "env" "observe" (func $observe (param i32) (result i32)))
      (func $sub (type $derived) local.get 0 local.get 1 i32.sub)
      (elem declare func $sub)
      (func (export "probe") (param i32) (result i32)
        i32.const 40 call $observe
        i32.const 8 local.get 0 i32.div_s call $observe
        ${ref} ${opcode} $base ${after}))`)
    const after = opcode === 'call_ref' ? 'i32.const 1 i32.add' : 'unreachable'
    for (const ref of ['ref.func $sub', 'ref.null $derived', 'ref.null nofunc']) {
      const original = makeCall(ref, after)
      const result = binary => {
        const seen = []
        const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
          observe(n) { seen.push(n); return n },
        }}).exports
        const outcome = n => {
          try { return probe(n) } catch (e) {
            assert.ok(e instanceof WebAssembly.RuntimeError)
            return e.message
          }
        }
        return [outcome(2), outcome(0), seen]
      }
      const expected = result(original)
      assert.deepEqual(expected[2], [40, 4, 40])
      if (ref.startsWith('ref.func')) assert.equal(expected[0], opcode === 'call_ref' ? 37 : 36)
      else assert.notEqual(expected[0], expected[1])
      assert.deepEqual(result(compile(recover(original, 'probe'))), expected)
    }
  }
  const duplicateType = assemble(`(module
    (type $a (func (param i32) (result i32 i32))) (type $b (func (param i32) (result i32 i32)))
    (import "env" "split" (func $split (type $a)))
    (elem declare func $split)
    (func (export "run") (type $b) local.get 0 ref.func $split return_call_ref $b))`)
  for (const binary of [duplicateType, compile(recover(duplicateType, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary),
      {env: {split: x => [x, x + 1]}}).exports
    assert.deepEqual(run(41), [41, 42])
  }
  // A structurally different recursion group gives the same-looking function signature a distinct identity.
  const distinctGroup = assemble(`(module
    (rec (type $a (func (result i32))) (type (struct)))
    (type $b (func (result i32)))
    (func $one (type $a) i32.const 1) (elem declare func $one)
    (func (export "run") (type $b) ref.func $one call_ref $b))`)
  assert.equal(WebAssembly.validate(distinctGroup), false)
  assert.equal(recover(distinctGroup, 'run'), 'invalid')
  // Equal arity does not imply equal widths.
  // Use independent imports so that a mistaken signature in recovered source cannot agree with its provider.
  {
    const types = `
      (type $wide (func (param i64 i32) (result i64)))
      (type $same (func (param i64 i32) (result i64)))
      (type $narrow (func (param i64) (result i32)))
      (type $float (func (param f32 f64) (result f64)))
      (type $single (func (param f32) (result f32)))
      (type $constant (func (result i64)))
      (type $factory (func (result (ref null $wide))))`
    const original = assemble(`(module ${types}
      (import "p" "wide" (func $wide (type $wide)))
      (import "p" "slots" (table 1 funcref))
      (global $cell (mut (ref null $wide)) (ref.null $wide))
      (elem declare func $wide)
      (func (export "tail") (param (ref null $wide) i64) (result i64)
        local.get 1 i32.const 2 local.get 0 return_call_ref $same)
      (func (export "direct") (param i64) (result i64)
        local.get 0 i32.const 2 ref.func $wide call_ref $same)
      (func (export "low") (param (ref $narrow) i64) (result i32)
        local.get 1 local.get 0 call_ref $narrow)
      (func (export "fromTable") (param i64) (result i64)
        local.get 0 i32.const 2 i32.const 0 call_indirect (type $factory) call_ref $wide)
      (func (export "store") (param (ref null $wide) i64) (result i64)
        local.get 0 global.set $cell
        local.get 1 i32.const 2 global.get $cell call_ref $wide)
      (func (export "choose") (param i32 (ref $wide)) (result (ref null $wide))
        local.get 1 ref.null $wide local.get 0 select (result (ref null $wide)))
      (func (export "constant") (param (ref $constant)) (result i64)
        local.get 0 return_call_ref $constant)
      (func (export "saved") (param (ref $wide) (ref $wide)) (result (ref $wide)) (local (ref $wide))
        local.get 0 local.tee 2 local.get 1 local.set 2)
      (func (export "overwrite") (param i32 (ref $wide) (ref $wide)) (result (ref $wide)) (local (ref $wide))
        local.get 1 local.set 3 local.get 0 if local.get 2 local.set 3 end local.get 3)
      (func (export "object") (param (ref eq)) (result (ref eq)) (local (ref eq))
        local.get 0 local.set 1 local.get 1)
      (func (export "initial") (result (ref null $wide)) (local $saved (ref null $wide))
        local.get $saved)
      (func (export "snapshot") (param (ref $wide) i64) (result i64) (local $saved (ref null $wide))
        local.get 1 i32.const 2 local.get 0 local.tee $saved
        ref.null $wide local.set $saved call_ref $wide)
      (func (export "branch") (param i32 (ref $wide)) (result (ref null $wide)) (local $saved (ref null $wide))
        local.get 0 if local.get 1 local.set $saved end local.get $saved)
      (func (export "float") (param (ref $float) f32 f64) (result f64)
        local.get 1 local.get 2 local.get 0 return_call_ref $float)
      (func (export "single") (param (ref $single) f32) (result f32)
        local.get 1 local.get 0 call_ref $single)
      (func (export "pair") (result i32 (ref null $wide)) i32.const 3 ref.null $wide))`)
    const provider = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${types}
      (func (export "other") (type $wide) local.get 0)
      (func (export "constant") (type $constant) i64.const 9007199254740993)
      (func $wide (export "wide") (type $wide) local.get 0 local.get 1 i64.extend_i32_s i64.add)
      (func (export "low") (type $narrow) local.get 0 i32.wrap_i64)
      (func (export "float") (type $float) local.get 1 local.get 0 f64.promote_f32 f64.sub)
      (func (export "single") (type $single) local.get 0)
      (func (export "factory") (type $factory) ref.func $wide))`))).exports
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1})
    slots.set(0, provider.factory)
    const item = makeStruct()
    const n = 9007199254740993n
    for (const [name, args, expected] of [
      ['saved', [provider.wide, provider.other], provider.wide],
      ['overwrite', [0, provider.wide, provider.other], provider.wide],
      ['overwrite', [1, provider.wide, provider.other], provider.other],
      ['object', [item], item],
      ['tail', [provider.wide, n], n + 2n],
      ['direct', [n], n + 2n],
      ['low', [provider.low, n], 1],
      ['fromTable', [n], n + 2n],
      ['store', [provider.wide, n], n + 2n],
      ['initial', [], null],
      ['constant', [provider.constant], n],
      ['choose', [1, provider.wide], provider.wide],
      ['snapshot', [provider.wide, n], n + 2n],
      ['branch', [1, provider.wide], provider.wide],
      ['float', [provider.float, 0.5, 1.5000000001], 1.0000000001],
      ['single', [provider.single, -0], -0],
      ['pair', [], [3, null]],
    ]) {
      const dx = recover(original, name)
      const rebuilt = compile(dx)
      if (name === 'tail' || name === 'float') {
        assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /return_call_ref/)
      }
      for (const binary of [original, rebuilt]) {
        const run = new WebAssembly.Instance(new WebAssembly.Module(binary), {p: {slots, wide: provider.wide}}).exports[name]
        assert.deepEqual(run(...args), expected, name)
        if (name === 'branch' || name === 'choose') assert.equal(run(0, provider.wide), null)
        if (name === 'store' || name === 'tail') assert.throws(() => run(null, n), WebAssembly.RuntimeError)
      }
    }
    for (const body of [
      'local.get 1',
      'i32.const 1 if local.get 0 local.set 1 end local.get 1',
      'i32.const 1 if (result (ref $wide)) local.get 0 local.tee 1 else local.get 1 end',
      'block local.get 0 local.set 1 end local.get 1',
      'ref.null $wide local.set 1 local.get 1',
    ]) {
      const raw = assemble(`(module ${types}
        (func (export "run") (param (ref $wide)) (result (ref $wide)) (local (ref $wide)) ${body}))`)
      assert.equal(WebAssembly.validate(raw), false, body)
      assert.equal(recover(raw, 'run'), body.startsWith('ref.null') ? 'invalid' : 'uninitialized 1', body)
    }
    const wrongLocal = assemble(`(module ${types}
      (func (export "run") (param (ref $float)) (local (ref null $wide))
        local.get 0 local.set 1))`)
    assert.equal(WebAssembly.validate(wrongLocal), false)
    assert.equal(recover(wrongLocal, 'run'), 'invalid')
    const invalidSubtype = assemble(`(module
      (type $base (sub (func (param i64) (result i32))))
      (type $child (sub final $base (func (param i32) (result i32))))
      (func (export "run") (result i32) i64.const 1 ref.null $child call_ref $base))`)
    assert.equal(WebAssembly.validate(invalidSubtype), false)
    assert.equal(recover(invalidSubtype, 'run'), 'invalid')
    for (const [bad, op] of [
      ['(param i32 i64) (result i64)', 'i64.const 1 i32.const 2 local.get 0 call_ref $wide'],
      ['(param i64 i32) (result i32)', 'i64.const 1 i32.const 2 local.get 0 return_call_ref $wide'],
      ['(param i64 i32) (result i64)', 'i32.const 1 i64.const 2 local.get 0 call_ref $wide'],
      ['(param i64 i32) (result i64)', 'i32.const 1 i32.const 2 ref.null $wide call_ref $wide'],
    ]) {
      const raw = assemble(`(module ${types} (type $bad (func ${bad}))
        (func (export "run") (param (ref $bad)) (result i64) ${op}))`)
      assert.equal(WebAssembly.validate(raw), false)
      assert.equal(recover(raw, 'run'), 'invalid')
    }
  }

  {
    const makeArray = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
      (type $a (array i32))
      (func (export "make") (result arrayref) i32.const 2 array.new_default $a))`))).exports.make
    // Separate producers force structural matching of the callback ABI.
    for (const [heap, item] of [['eq', makeStruct()], ['struct', makeStruct()], ['array', makeArray()], ['i31', -42]]) {
      for (const nullable of [false, true]) {
        const ref = nullable ? `${heap}ref` : `(ref ${heap})`
        const type = `(type $echo (func (param i64 ${ref}) (result ${ref})))`
        const {echo} = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${type}
          (func (export "echo") (type $echo) local.get 1))`))).exports
        const raw = assemble(`(module ${type}
          (func (export "run") (param (ref null $echo) ${ref}) (result ${ref})
            i64.const 9 local.get 1 local.get 0 call_ref $echo)
          (func (export "tail") (param (ref $echo) ${ref}) (result ${ref}) (local (ref $echo))
            local.get 0 local.set 2 i64.const 9 local.get 1 local.get 2 return_call_ref $echo))`)
        for (const name of ['run', 'tail']) {
          const rebuilt = compile(recover(raw, name))
          for (const binary of [raw, rebuilt]) {
            const call = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports[name]
            assert.equal(call(echo, item), item)
            if (nullable) assert.equal(call(echo, null), null)
            if (name === 'run') assert.throws(() => call(null, item), WebAssembly.RuntimeError)
          }
        }
      }
    }
    const widen = assemble(`(module
      (type $echo (func (param eqref) (result eqref)))
      (func (export "run") (param (ref $echo) (ref struct)) (result eqref)
        local.get 1 local.get 0 call_ref $echo))`)
    const {echo} = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
      (func (export "echo") (param eqref) (result eqref) local.get 0))`))).exports
    const item = makeStruct()
    for (const binary of [widen, compile(recover(widen, 'run'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(echo, item), item)
    }
    for (const [input, output] of [['arrayref', 'eqref'], ['(ref struct)', 'eqref'], ['structref', 'i31ref']]) {
      const raw = assemble(`(module
        (type $expected (func (param structref) (result eqref)))
        (type $other (func (param ${input}) (result ${output})))
        (func (export "run") (param (ref $other) structref) (result eqref)
          local.get 1 local.get 0 call_ref $expected))`)
      assert.equal(WebAssembly.validate(raw), false)
      assert.equal(recover(raw, 'run'), 'invalid')
    }
    const exn = assemble(`(module
      (type $echo (func (param exnref) (result exnref)))
      (func (export "run") (param (ref $echo) exnref) (result exnref)
        local.get 1 local.get 0 return_call_ref $echo))`)
    const dx = recover(exn, 'run')
    assert.match(dx, /FnRef \(Nullable exception\) \(Nullable exception\)/)
    // Keep exnref on the Wasm side.
    // Rethrowing must preserve both tag and payload.
    const probe = new WebAssembly.Module(assemble(`(module
        (type $echo (func (param exnref) (result exnref)))
        (import "m" "run" (func $run (param (ref $echo) exnref) (result exnref)))
        (tag $marker (param i32))
        (func $echo (type $echo) local.get 0)
        (elem declare func $echo)
        (func (export "probe") (result i32)
          block (result i32)
            try_table (catch $marker 0)
              ref.func $echo
              block (result exnref)
                try_table (catch_all_ref 0)
                  i32.const 42 throw $marker
                end unreachable
              end
              call $run throw_ref
            end unreachable
          end))`))
    for (const input of [exn, compile(dx)]) {
      execFileSync('wasm-tools', ['validate'], {input})
      const m = new WebAssembly.Instance(new WebAssembly.Module(input)).exports
      assert.equal(new WebAssembly.Instance(probe, {m}).exports.probe(), 42)
    }
    // A separate type declaration keeps the assembler from reusing the recursive signature.
    const recursive = assemble(`(module
      (type $f (func (param (ref null $f)) (result i32)))
      (type $plain (func (param (ref null $f)) (result i32)))
      (func (export "step") (type $f) local.get 0 ref.is_null)
      (func (export "outside") (type $plain) i32.const 42)
      (func (export "run") (param (ref $f)) (result i32) ref.null $f local.get 0 call_ref $f))`)
    const provider = new WebAssembly.Instance(new WebAssembly.Module(recursive)).exports
    for (const bytes of [recursive, compile(recover(recursive, 'run'))]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
      assert.equal(run(provider.step), 1)
      assert.throws(() => run(provider.outside), TypeError)
    }
    for (const operand of ['ref.null struct', 'i32.const 1 ref.i31']) {
      const bad = assemble(`(module
        (type $f (func (param (ref struct)) (result i32)))
        (func (export "run") (param (ref $f)) (result i32)
          ${operand} local.get 0 call_ref $f))`)
      assert.equal(WebAssembly.validate(bad), false)
      assert.equal(recover(bad, 'run'), 'invalid')
    }
  }

  {
    const provider = assemble(`(module
      (func (export "step") (param i32) (result i32) local.get 0)
      (func (export "other") (result i64) i64.const 7))`)
    const {step, other} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    const raw = assemble(`(module
      (type $step (func (param i32) (result i32)))
      (type $other (func (result i64)))
      (import "p" "slots" (table 1 funcref))
      (func (export "nullable") (param (ref func)) (result funcref) local.get 0)
      (func (export "restore") (param funcref (ref func)) (result funcref) (local funcref)
        local.get 0 local.set 2 local.get 2 local.get 1 local.set 2)
      (func (export "nullBranch") (param (ref func)) (result (ref func))
        block (result (ref func)) ref.null func br_on_non_null 0 local.get 0 end)
      (func (export "empty") (result funcref) (local funcref) local.get 0)
      (func (export "present") (param funcref) (result (ref func)) local.get 0 ref.as_non_null)
      (func (export "test") (param funcref) (result i32) local.get 0 ref.is_null)
      (func (export "erase") (param (ref null $step)) (result funcref) local.get 0)
      (func (export "pick") (param i32 (ref $step) (ref $other)) (result (ref func))
        local.get 1 local.get 2 local.get 0 select (result (ref func)))
      (func (export "pair") (param (ref func) funcref) (result funcref (ref func)) local.get 1 local.get 0)
      (func (export "swap") (param funcref) (result funcref)
        i32.const 0 table.get 0 i32.const 0 local.get 0 table.set 0)
      (func (export "copy") (param (ref func) (ref func)) (result (ref func)) (local (ref func))
        local.get 0 local.tee 2 local.get 1 local.set 2)
      (func (export "branch") (param i32 (ref func) (ref func)) (result (ref func)) (local (ref func))
        local.get 1 local.set 3 local.get 0 if local.get 2 local.set 3 end local.get 3)
      (func (export "fallback") (param funcref (ref func)) (result (ref func))
        block (result (ref func)) local.get 0 br_on_non_null 0 local.get 1 end)
      (func (export "named") (result funcref) ref.func $one)
      (func $one (result i32) i32.const 1)
      (elem declare func $one))`)
    for (const [name, args, expected] of [
      ['nullable', [other], other], ['restore', [step, other], step], ['nullBranch', [step], step],
      ['empty', [], null], ['present', [step], step], ['test', [null], 1],
      ['erase', [step], step], ['pick', [0, step, other], other],
      ['pair', [step, null], [null, step]], ['swap', [other], step],
      ['copy', [step, other], step], ['branch', [1, step, other], other],
      ['fallback', [null, other], other], ['named', [], 1],
    ]) {
      const source = recover(raw, name)
      assert.match(source, /funcref/, name)
      for (const binary of [raw, compile(source)]) {
        const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1})
        slots.set(0, step)
        const run = new WebAssembly.Instance(new WebAssembly.Module(binary), {p: {slots}}).exports[name]
        const value = run(...args)
        if (name === 'pair') assert.deepEqual(value, expected)
        else assert.equal(name === 'named' ? value() : value, expected, name)
        if (name === 'present') assert.throws(() => run(null), WebAssembly.RuntimeError)
        if (name === 'test') assert.equal(run(other), 0)
        if (name === 'erase') assert.equal(run(null), null)
        if (name === 'pick') assert.equal(run(1, step, other), step)
        if (name === 'branch') assert.equal(run(0, step, other), step)
        if (name === 'fallback') assert.equal(run(step, other), step)
        if (name === 'swap') {
          assert.equal(slots.get(0), other)
          assert.equal(run(null), other)
          assert.equal(slots.get(0), null)
        }
      }
    }
    for (const body of [
      '(param funcref) (result (ref func)) (local (ref func)) local.get 0 local.set 1 local.get 1',
      '(param funcref) (result (ref $f)) local.get 0 ref.as_non_null',
      '(param funcref) (result (ref func)) local.get 0',
      '(param eqref) (result funcref) local.get 0',
      '(param funcref) (result i32) local.get 0 call_ref $f',
      '(param (ref $f)) (result i32) (local funcref) local.get 0 local.set 1 local.get 1 call_ref $f',
      '(result funcref) ref.null eq',
    ]) {
      const bad = assemble(`(module (type $f (func (result i32))) (func (export "run") ${body}))`)
      assert.equal(WebAssembly.validate(bad), false, body)
      assert.equal(recover(bad, 'run'), 'invalid', body)
    }
  }

  {
    // Use an independent module so a mistaken cast target cannot be accidentally shared by both the recovered provider and consumer.
    const types = `
      (type $step (func (param i64) (result i64)))
      (type $relay (func (param (ref $step)) (result (ref $step))))
      (type $echo (func (param eqref) (result eqref)))`
    const provider = assemble(`(module ${types}
      (func (export "step") (type $step) local.get 0 i64.const 1 i64.add)
      (func (export "narrow") (param i32) (result i64) local.get 0 i64.extend_i32_s)
      (func (export "relay") (type $relay) local.get 0)
      (func (export "echo") (type $echo) local.get 0)
      (func (export "required") (param (ref eq)) (result eqref) local.get 0))`)
    const {step, narrow, relay, echo, required} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    const raw = assemble(`(module ${types}
      (import "p" "slots" (table 1 funcref))
      (import "p" "observe" (func $observe (result i64)))
      (func (export "test") (param funcref) (result i32)
        local.get 0 ref.test (ref $step))
      (func (export "optional") (param funcref) (result i32)
        local.get 0 ref.test (ref null $step))
      (func (export "recover") (param funcref) (result (ref null $step))
        local.get 0 ref.cast (ref null $step))
      (func (export "invoke") (param funcref i64) (result i64)
        local.get 1 local.get 0 ref.cast (ref $step) call_ref $step)
      (func (export "table") (param i64) (result i64)
        local.get 0 i32.const 0 table.get 0 ref.cast (ref $step) return_call_ref $step)
      (func (export "relay") (param funcref (ref $step)) (result (ref $step))
        local.get 1 local.get 0 ref.cast (ref $relay) return_call_ref $relay)
      (func (export "echo") (param funcref eqref) (result eqref)
        local.get 1 local.get 0 ref.cast (ref $echo) call_ref $echo)
      (func (export "before") (param funcref) (result i64)
        local.get 0 ref.cast (ref $step) drop call $observe)
      (func (export "after") (param funcref) (result i64)
        call $observe local.get 0 ref.cast (ref $step) call_ref $step)
      (func $add (type $step) local.get 0)
      (elem declare func $add)
      (func (export "named") (result i32) ref.func $add ref.test (ref $step)))`)
    const n = 9007199254740993n
    const obj = makeStruct()
    for (const [name, args, expected, wrong] of [
      ['test', [step], 1], ['optional', [step], 1],
      ['recover', [step], step, narrow], ['invoke', [step, n], n + 1n, narrow],
      ['table', [n], n + 1n], ['relay', [relay, step], step, step],
      ['echo', [echo, obj], obj, required], ['named', [], 1],
      ['before', [step], n, narrow], ['after', [step], n + 1n, narrow],
    ]) {
      const source = recover(raw, name)
      assert.match(source, /ref\/(cast|test)/, name)
      const rebuilt = compile(source)
      for (const binary of [raw, rebuilt]) {
        let calls = 0
        const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1})
        slots.set(0, step)
        const p = {slots, observe() { calls++; return n }}
        const run = new WebAssembly.Instance(new WebAssembly.Module(binary), {p}).exports[name]
        assert.equal(run(...args), expected, name)
        if (wrong) assert.throws(() => run(wrong, ...args.slice(1)), WebAssembly.RuntimeError, name)
        if (name === 'test' || name === 'optional') {
          assert.equal(run(narrow), 0)
          assert.equal(run(null), Number(name === 'optional'))
        }
        if (name === 'before' || name === 'after') assert.equal(calls, name === 'before' ? 1 : 2)
        if (name === 'recover') assert.equal(run(null), null)
        if (name === 'invoke') assert.throws(() => run(null, n), WebAssembly.RuntimeError)
        if (name === 'table') {
          slots.set(0, narrow)
          assert.throws(() => run(n), WebAssembly.RuntimeError)
        }
      }
    }
    for (const [op, success] of [['br_on_cast', true], ['br_on_cast_fail', false]]) {
      for (const nullable of [true, false]) {
        const hit = nullable ? '(ref null $step)' : '(ref $step)'
        const miss = nullable ? '(ref func)' : 'funcref'
        // The result label deliberately names a different, equivalent type.
        const branch = assemble(`(module ${types}
          (type $same (func (param i64) (result i64)))
          (import "m" "read" (func $read (param funcref) (result funcref)))
          (import "m" "hit" (func $hit (param ${hit}) (result i32)))
          (import "m" "miss" (func $miss (param ${miss}) (result i32)))
          (func (export "probe") (param funcref) (result i32)
            (block (result ${success ? hit.replace('$step', '$same') : miss})
              local.get 0 call $read
              ${op} 0 (ref null func) ${hit}
              call ${success ? '$miss' : '$hit'} return)
            call ${success ? '$hit' : '$miss'}))`)
        const rebuilt = compile(recover(branch, 'probe'))
        for (const binary of [branch, rebuilt]) {
          const events = []
          const m = {
            read(f) { events.push(['read', f]); return f },
            hit(f) { events.push(['hit', f]); return 1 },
            miss(f) { events.push(['miss', f]); return 0 },
          }
          const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary), {m}).exports
          for (const f of [step, narrow, null]) {
            const matches = f === step || (nullable && f === null)
            assert.equal(probe(f), Number(matches))
            assert.deepEqual(events.splice(0), [['read', f], [matches ? 'hit' : 'miss', f]])
          }
        }
      }
    }
    for (const [op, label] of [
      ['br_on_cast', '(ref $echo)'],
      ['br_on_cast', '(ref $step)'],
      ['br_on_cast_fail', '(ref $step)'],
    ]) {
      const bad = assemble(`(module ${types}
        (func (export "run") (param funcref)
          (block (result ${label})
            local.get 0 ${op} 0 (ref null func) (ref null $step) unreachable)
          drop))`)
      assert.equal(WebAssembly.validate(bad), false)
      assert.equal(recover(bad, 'run'), 'branch type mismatch')
    }
    for (const [source, target] of [['eqref', '$step'], ['funcref', 'eq']]) {
      for (const op of ['ref.cast', 'ref.test']) {
        const bad = assemble(`(module ${types}
          (func (export "run") (param ${source}) local.get 0 ${op} (ref ${target}) drop))`)
        assert.equal(WebAssembly.validate(bad), false)
        assert.equal(recover(bad, 'run'), 'invalid')
      }
    }
  }

  const viaGlobal = (global, body) => assemble(`(module
    (type $sig (func (param i32) (result i32)))
    (import "host" "step" (func $step (type $sig)))
    ${global}
    (func (export "run") (param i32) (result i32) ${body}))`)
  const throughGlobal = viaGlobal('(global $cb (ref $sig) (ref.func $step))',
    'local.get 0 global.get $cb call_ref $sig global.get $cb return_call_ref $sig')
  for (const binary of [throughGlobal, compile(recover(throughGlobal, 'run'))]) {
    const seen = []
    const module = new WebAssembly.Module(binary)
    assert.deepEqual(WebAssembly.Module.imports(module), [{module: 'host', name: 'step', kind: 'function'}])
    const {run} = new WebAssembly.Instance(module, {host: {step(x) { seen.push(x); return x + 1 }}}).exports
    assert.equal(run(40), 42)
    assert.deepEqual(seen, [40, 41])
  }
  for (const opcode of ['call_ref', 'return_call_ref']) {
    const original = viaGlobal('(global $cb (ref null $sig) (ref.null nofunc))',
      `i32.const 6 call $step local.get 0 i32.div_s global.get $cb ${opcode} $sig`)
    const outcomes = binary => {
      const seen = []
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {
        step(x) { seen.push(x); return x },
      }}).exports
      const errors = [0, 1].map(x => {
        let message
        assert.throws(() => run(x), e => {
          message = e.message
          return e instanceof WebAssembly.RuntimeError
        })
        return message
      })
      assert.notEqual(errors[0], errors[1])
      assert.deepEqual(seen, [6, 6])
      return errors
    }
    assert.deepEqual(outcomes(compile(recover(original, 'run'))), outcomes(original))
  }
  for (const init of ['(ref.null $sig)', '(ref.func $step)']) {
    const broad = viaGlobal(`(global $cb funcref ${init})`, 'local.get 0 global.get $cb call_ref $sig')
    assert.equal(WebAssembly.validate(broad), false)
    assert.equal(recover(broad, 'run'), 'invalid')
  }
  const localGlobal = assemble(`(module
    (type $base (sub (func (param i32) (result i32))))
    (type $derived (sub final $base (func (param i32) (result i32))))
    (func $local (type $derived) local.get 0 i32.const 2 i32.mul)
    (global $cb (ref $base) (ref.func $local))
    (func (export "run") (param i32) (result i32)
      local.get 0 global.get $cb return_call_ref $base))`)
  for (const binary of [localGlobal, compile(recover(localGlobal, 'run'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(21), 42)
  }
  // The initializer's narrower type cannot stand in for the global's declared type.
  const wrongStatic = assemble(`(module
    (type $base (sub (func (param i32) (result i32))))
    (type $derived (sub final $base (func (param i32) (result i32))))
    (func $local (type $derived) local.get 0)
    (global $cb (ref $base) (ref.func $local))
    (func (export "run") (param i32) (result i32)
      local.get 0 global.get $cb call_ref $derived))`)
  assert.equal(WebAssembly.validate(wrongStatic), false)
  assert.equal(recover(wrongStatic, 'run'), 'invalid')
  const mutableRef = viaGlobal('(global $cb (mut (ref $sig)) (ref.func $step))',
    'local.get 0 global.get $cb call_ref $sig')
  assert.ok(WebAssembly.validate(mutableRef))
  for (const binary of [mutableRef, compile(recover(mutableRef, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {step: n => n + 1}}).exports
    assert.equal(run(41), 42)
  }
  for (const initial of ['(ref.func $double)', '(ref.null nofunc)']) {
    const original = assemble(`(module (type $f (func (param i32) (result i32)))
      (func $double (type $f) local.get 0 i32.const 2 i32.mul)
      (func $inc (type $f) local.get 0 i32.const 1 i32.add)
      (elem declare func $inc)
      (global $cell (mut (ref null $f)) ${initial})
      (func (export "run") (param i32) (result i32)
        local.get 0 global.get $cell ref.func $inc global.set $cell call_ref $f))`)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const mod = new WebAssembly.Module(binary)
      const first = new WebAssembly.Instance(mod).exports, second = new WebAssembly.Instance(mod).exports
      for (const instance of [first, second]) {
        if (initial.includes('null')) assert.throws(() => instance.run(5), /null/i)
        else assert.equal(instance.run(5), 10)
        assert.equal(instance.run(5), 6)
      }
    }
  }
  for (const decl of ['(global $cb (mut (ref $sig)) (ref.null $sig))',
    '(global $cb (mut (ref null $sig)) (ref.null func))',
    '(type $other (func (result i32))) (global $cb (mut (ref null $other)) (ref.func $step))']) {
    const invalid = viaGlobal(decl, 'global.get $cb ref.is_null')
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), 'unsupported global type')
  }
  // The exact heap marker precedes the type index.
  // Module-defined functions have exact types, while an ordinary function import only promises a subtype.
  const exactCell = section(6, [1, 100, 98, 0, 0, 210, 0, 11])
  const signature = section(1, [1, 96, 1, 127, 1, 127])
  const invokeCell = [0, 32, 0, 35, 0, 20, 0, 11]
  const exactLocal = Uint8Array.from([...header, ...signature, ...section(3, [2, 0, 0]),
    ...exactCell, ...exports([['run', 0, 1]]),
    ...section(10, [2, 7, 0, 32, 0, 65, 1, 106, 11, invokeCell.length, ...invokeCell])])
  const exactRebuilt = compile(recover(exactLocal, 'run'))
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(exactRebuilt)).exports.run(41), 42)
  const inexactImport = Uint8Array.from([...header, ...signature,
    ...section(2, [1, ...name('host'), ...name('step'), 0, 0]), ...section(3, [1, 0]),
    ...exactCell, ...exports([['run', 0, 1]]), ...section(10, [1, invokeCell.length, ...invokeCell])])
  assert.equal(recover(inexactImport, 'run'), 'unsupported global type')
  const dropped = viaGlobal('(global $cb funcref (ref.func $step))',
    'global.get $cb i32.const 7 local.get 0 i32.div_s drop ref.is_null')
  for (const binary of [dropped, compile(recover(dropped, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {step() { assert.fail() }}}).exports
    assert.equal(run(1), 0)
    assert.throws(() => run(0), WebAssembly.RuntimeError)
  }
  const callbackGlobals = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
    (type $f (func (param i32) (result i32)))
    (func $inc (type $f) local.get 0 i32.const 1 i32.add)
    (func $double (type $f) local.get 0 i32.const 2 i32.mul)
    (global (export "inc") (ref $f) (ref.func $inc))
    (global (export "double") (ref null $f) (ref.func $double))
    (global (export "empty") (ref null $f) (ref.null $f)))`))).exports
  for (const nullable of [false, true]) {
    const ref = nullable ? '(ref null $f)' : '(ref $f)'
    const original = assemble(`(module (type $f (func (param i32) (result i32)))
      (import "host" "observe" (func $observe (param i32 ${ref}) (result i32)))
      (func $invoke (param $cb ${ref}) (param $x i32) (result i32)
        local.get $x local.get $cb call $observe
        block (result (ref $f))
          local.get $cb br_on_non_null 0 i32.const -1 return
        end call_ref $f)
      (func (export "run") (param i32 ${ref}) (result i32)
        local.get 1 local.get 0 return_call $invoke))`)
    const source = recover(original, 'run')
    assert.match(source, /\(FnRef i32\/T i32\/T\)/)
    for (const binary of [original, compile(source)]) {
      const seen = []
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        host: {observe(x, cb) { seen.push(cb); return x }},
      }).exports
      assert.equal(run(21, callbackGlobals.double.value), 42)
      if (nullable) assert.equal(run(21, null), -1)
      else assert.throws(() => run(21, null), TypeError)
      assert.deepEqual(seen, nullable ? [callbackGlobals.double.value, null] : [callbackGlobals.double.value])
    }
  }
  // An earlier local.get retains its callback across conditional reassignment.
  const reassigned = assemble(`(module (type $f (func (param i32) (result i32)))
    (func (export "run") (param $cb (ref null $f)) (param $other (ref $f)) (param $replace i32) (result i32)
      i32.const 21 local.get $cb
      local.get $replace if local.get $other local.tee $cb drop end
      call_ref $f local.get $cb call_ref $f))`)
  for (const binary of [reassigned, compile(recover(reassigned, 'run'))]) {
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    const inc = callbackGlobals.inc.value, twice = callbackGlobals.double.value
    assert.equal(run(inc, twice, 0), 23)
    assert.equal(run(inc, twice, 1), 44)
    assert.throws(() => run(null, twice, 1), WebAssembly.RuntimeError)
  }
  for (const body of ['i32.const 0 local.set 0', 'local.get 0 local.set 1',
    'ref.null $f local.set 0', 'i32.const 1 call $take']) {
    const invalid = assemble(`(module (type $f (func (param i32) (result i32)))
      (func $take (param (ref $f)))
      (func (export "run") (param (ref $f) i32) (result i32) ${body} i32.const 0))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), 'invalid')
  }
  const nullableTee = assemble(`(module (type $f (func (result i32)))
    (func $take (param (ref $f)))
    (func (export "run") (param (ref $f) (ref null $f))
      local.get 0 local.tee 1 call $take))`)
  assert.equal(WebAssembly.validate(nullableTee), false)
  assert.equal(recover(nullableTee, 'run'), 'invalid')
  const factory = assemble(`(module
    (type $f (func (param i32) (result i32)))
    (import "host" "choose" (func $choose (result (ref null $f))))
    (func $inc (type $f) local.get 0 i32.const 1 i32.add)
    (elem declare func $inc)
    (func $read (export "read") (result (ref null $f)) call $choose return)
    (func $default (export "default") (result (ref $f))
      call $read br_on_non_null 0 ref.func $inc)
    (func (export "forward") (result (ref null $f)) return_call $default)
    (func (export "run") (param i32) (result i32)
      local.get 0 call $read call_ref $f))`)
  for (const label of ['read', 'default', 'forward', 'run']) {
    const rebuilt = compile(recover(factory, label))
    if (label === 'forward') {
      assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /\breturn_call\b/)
    }
    for (const binary of [factory, rebuilt]) {
      let calls = 0, chosen = callbackGlobals.double.value
      const fn = new WebAssembly.Instance(new WebAssembly.Module(binary),
        {host: {choose() { calls++; return chosen }}}).exports[label]
      if (label === 'run') assert.equal(fn(21), 42)
      else assert.equal(fn(), chosen)
      chosen = null
      if (label === 'run') assert.throws(() => fn(21), WebAssembly.RuntimeError)
      else if (label === 'read') assert.equal(fn(), null)
      else assert.equal(fn()(21), 22)
      assert.equal(calls, 2)
    }
  }
  for (const [result, body, error] of [
    ['(ref $f)', 'ref.null $f return', 'invalid'],
    ['(ref null $f)', 'i32.const 1', 'invalid'],
    ['i32', 'return_call $read', 'signature'],
    ['(ref $f)', 'return_call $read', 'signature'],
  ]) {
    const invalid = assemble(`(module (type $f (func (param i32) (result i32)))
      (func $read (result (ref null $f)) ref.null $f)
      (func (export "run") (result ${result}) ${body}))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'run'), error)
  }
  // The recovered export must retain a global that is only used at instantiation.
  function seededCallback(seedType, globals, body) {
    return assemble(`(module (type $f (func (param i32) (result i32))) (type $other (func (result i32)))
      (import "host" "seed" (global $seed ${seedType}))
      (func $inc (type $f) local.get 0 i32.const 1 i32.add)
      (elem declare func $inc)
      ${globals}
      (func (export "run") (param i32) (result i32) ${body}))`)
  }
  for (const [type, seed, globals] of [
    ['(ref $f)', callbackGlobals.inc, '(global $cell (mut (ref null $f)) (global.get $seed))'],
    ['(ref null $f)', callbackGlobals.double, '(global $alias (ref null $f) (global.get $seed)) (global $cell (mut (ref null $f)) (global.get $alias))'],
    ['(ref null $f)', callbackGlobals.empty, '(global $cell (mut (ref null $f)) (global.get $seed))'],
  ]) {
    const original = seededCallback(type, globals,
      'local.get 0 global.get $cell ref.func $inc global.set $cell call_ref $f')
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const module = new WebAssembly.Module(binary)
      assert.deepEqual(WebAssembly.Module.imports(module), [{module: 'host', name: 'seed', kind: 'global'}])
      const initial = seed.value
      const instances = Array.from({length: 2}, () => new WebAssembly.Instance(module, {host: {seed}}).exports)
      for (const instance of instances) {
        if (initial === null) assert.throws(() => instance.run(5), /null/i)
        else assert.equal(instance.run(5), initial(5))
        assert.equal(instance.run(5), 6)
        assert.equal(seed.value, initial)
      }
    }
  }
  for (const [type, globals] of [
    ['(mut (ref $f))', '(global $cell (mut (ref $f)) (global.get $seed))'],
    ['(ref null $f)', '(global $cell (mut (ref $f)) (global.get $seed))'],
    ['(ref $other)', '(global $cell (mut (ref $f)) (global.get $seed))'],
    ['i32', '(global $cell (mut (ref $f)) (global.get $seed))'],
    ['(ref $f)', '(global $cell (mut (ref $f)) (global.get $cell))'],
  ]) {
    const original = seededCallback(type, globals, 'global.get $cell ref.is_null')
    assert.equal(WebAssembly.validate(original), false)
    assert.equal(recover(original, 'run'), 'unsupported global type')
  }
  function hostCallback(nullable, body) {
    return assemble(`(module
      (type $f (func (param i32) (result i32)))
      (import "host" "callback" (global $g (ref ${nullable ? 'null ' : ''}$f)))
      (import "host" "tick" (func $tick (param i32) (result i32)))
      (func (export "run") (param i32) (result i32) ${body}))`)
  }
  for (const nullable of [false, true]) {
    const original = hostCallback(nullable,
      'i32.const 12 call $tick local.get 0 i32.div_s global.get $g call_ref $f global.get $g return_call_ref $f')
    const rebuilt = compile(recover(original, 'run'))
    assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /\breturn_call_ref\b/)
    for (const binary of [original, rebuilt]) {
      const module = new WebAssembly.Module(binary)
      assert.deepEqual(WebAssembly.Module.imports(module).filter(i => i.kind === 'global'),
        [{module: 'host', name: 'callback', kind: 'global'}])
      const seen = []
      const instance = callback => new WebAssembly.Instance(module, {host: {
        callback, tick(x) { seen.push(x); return x },
      }}).exports
      const inc = instance(callbackGlobals.inc)
      assert.equal(inc.run(3), 6)
      if (nullable) {
        const twice = instance(callbackGlobals.double), empty = instance(callbackGlobals.empty)
        assert.equal(twice.run(3), 16)
        assert.equal(inc.run(3), 6)
        assert.throws(() => empty.run(0), /divide by zero/)
        assert.throws(() => empty.run(3), /null/i)
        assert.deepEqual(seen, [12, 12, 12, 12, 12])
      } else assert.throws(() => instance(callbackGlobals.empty), WebAssembly.LinkError)
    }
  }
  {
    const original = hostCallback(true, String.raw`block (result i32)
      local.get 0 call $tick global.get $g (@metadata.code.branch_hint "\00") br_on_null 0
      call_ref $f end`)
    const source = recover(original, 'run')
    assert.match(source, /if\/unlikely/)
    for (const binary of [original, compile(source)]) {
      const seen = []
      const run = callback => new WebAssembly.Instance(new WebAssembly.Module(binary),
        {host: {callback, tick(x) { seen.push(x); return x }}}).exports.run(7)
      assert.equal(run(callbackGlobals.empty), 7)
      assert.equal(run(callbackGlobals.double), 14)
      assert.deepEqual(seen, [7, 7])
    }
  }
  for (const resultType of ['(ref $f)', '(ref null $f)']) {
    const original = hostCallback(true, String.raw`local.get 0 call $tick
      block (result ${resultType})
        global.get $g (@metadata.code.branch_hint "\01") br_on_non_null 0
        i32.const -1 call $tick return
      end
      call_ref $f`)
    const source = recover(original, 'run')
    assert.match(source, /if\/likely/)
    for (const binary of [original, compile(source)]) {
      const seen = []
      const run = callback => new WebAssembly.Instance(new WebAssembly.Module(binary),
        {host: {callback, tick(x) { seen.push(x); return x }}}).exports.run(21)
      assert.equal(run(callbackGlobals.double), 42)
      assert.deepEqual(seen.splice(0), [21])
      assert.equal(run(callbackGlobals.empty), -1)
      assert.deepEqual(seen, [21, -1])
    }
  }
  for (const [initial, replacement, expected] of [
    ['(ref.func $double)', '(ref.null $f)', [42, 22]],
    ['(ref.null $f)', '(ref.func $double)', [22, 42]],
  ]) {
    const original = assemble(`(module
      (type $f (func (param i32) (result i32)))
      (type $join (func (result (ref $f))))
      (func $double (type $f) local.get 0 i32.const 2 i32.mul)
      (func $inc (type $f) local.get 0 i32.const 1 i32.add)
      (elem declare func $double $inc)
      (global $cell (mut (ref null $f)) ${initial})
      (func (export "run") (param i32) (result i32)
        local.get 0 block (type $join)
          global.get $cell ${replacement} global.set $cell br_on_non_null 0
          ref.func $inc
        end call_ref $f))`)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.deepEqual([run(21), run(21)], expected)
    }
  }
  for (const nullable of [false, true]) {
    const ty = nullable ? '(ref null $f)' : '(ref $f)'
    const original = assemble(`(module
      (type $f (func (param i32) (result i32)))
      (import "host" "tick" (func $tick (param i32) (result i32)))
      (func $inc (type $f) local.get 0 i32.const 1 i32.add)
      (func $double (type $f) local.get 0 i32.const 2 i32.mul)
      (elem declare func $inc $double)
      (global $cell (mut ${ty}) (ref.func $inc))
      (func (export "run") (param i32) (result i32)
        i32.const 21
        i32.const 1 call $tick drop global.get $cell
        i32.const 2 call $tick drop ${nullable ? 'ref.null $f' : 'ref.func $double'} global.set $cell global.get $cell
        local.get 0 call $tick select (result ${ty}) call_ref $f))`)
    const source = recover(original, 'run')
    assert.match(source, /\(select /)
    for (const binary of [original, compile(source)]) {
      for (const condition of [3, 0]) {
        const seen = []
        const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary),
          {host: {tick(x) { seen.push(x); return x }}}).exports
        if (nullable && !condition) assert.throws(() => run(condition), WebAssembly.RuntimeError)
        else assert.equal(run(condition), condition ? 22 : 42)
        assert.deepEqual(seen, [1, 2, condition])
      }
    }
  }
  for (const [operand, expected] of [['ref.func $twice', 42], ['ref.null $f', -1]]) {
    const original = assemble(`(module
      (type $f (func (param i32) (result i32)))
      (func $twice (type $f) local.get 0 i32.const 2 i32.mul)
      (elem declare func $twice)
      (func (export "run") (result i32)
        i32.const 21 block (result (ref $f))
          block ${operand} br_on_non_null 1 end
          i32.const -1 return
        end call_ref $f))`)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(), expected)
    }
  }
  const invalidTable = hostCallback(true, `block (result i32)
    block (result (ref null $f))
      global.get $g i32.const 1 br_table 0 1
    end ref.is_null end`)
  assert.equal(WebAssembly.validate(invalidTable), false)
  assert.equal(recover(invalidTable, 'run'), 'branch type mismatch')
  const invalidBranch = hostCallback(true, 'block (result i32) global.get $g br_on_non_null 0 i32.const 0 end')
  assert.equal(WebAssembly.validate(invalidBranch), false)
  assert.equal(recover(invalidBranch, 'run'), 'invalid')
  for (const [ops, nullResult] of [['global.get $g ref.is_null', 1],
    ['global.get $g ref.as_non_null local.get 0 call $tick drop ref.is_null', 'trap']]) {
    const original = hostCallback(true, ops)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const module = new WebAssembly.Module(binary)
      const seen = []
      const run = callback => new WebAssembly.Instance(module,
        {host: {callback, tick(x) { seen.push(x); return x }}}).exports.run(42)
      if (nullResult === 'trap') assert.throws(() => run(callbackGlobals.empty), /null/i)
      else assert.equal(run(callbackGlobals.empty), nullResult)
      assert.deepEqual(seen, [])
      assert.equal(run(callbackGlobals.inc), 0)
      assert.deepEqual(seen, nullResult === 'trap' ? [42] : [])
    }
  }
  // A zero-result callback is callable through an imported global.
  // Its result must leave the previous stack value available to the caller.
  {
    const provider = assemble(`(module (type $t (func))
      (global $count (export "count") (mut i32) (i32.const 0))
      (func $tick (type $t) global.get $count i32.const 1 i32.add global.set $count)
      (global (export "cb") (ref null $t) (ref.func $tick))
      (global (export "empty") (ref null $t) (ref.null $t)))`)
    const raw = assemble(`(module (type $t (func))
      (import "env" "cb" (global $g (ref null $t)))
      (func (export "run") (result i32)
        i32.const 42 global.get $g call_ref $t)
      (func (export "missing") (result i32) global.get $g ref.is_null))`)
    for (const binary of [raw, compile(recover(raw, 'run'))]) {
      const {cb, empty, count} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
      const module = new WebAssembly.Module(binary)
      const run = value => new WebAssembly.Instance(module, {env: {cb: value}}).exports.run()
      assert.equal(run(cb), 42)
      assert.throws(() => run(empty), /null/i)
      assert.equal(count.value, 1)
    }
    const missing = new WebAssembly.Module(compile(recover(raw, 'missing')))
    const {empty} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    assert.equal(new WebAssembly.Instance(missing, {env: {cb: empty}}).exports.missing(), 1)
  }
  {
    const provider = assemble(`(module (type $t (func (result i32 i64)))
      (global $count (export "count") (mut i32) (i32.const 0))
      (func $tick (type $t) global.get $count i32.const 1 i32.add global.set $count i32.const 44 i64.const 2)
      (global (export "cb") (ref null $t) (ref.func $tick))
      (global (export "empty") (ref null $t) (ref.null $t)))`)
    const raw = assemble(`(module (type $t (func (result i32 i64)))
      (import "env" "cb" (global $g (ref null $t)))
      (func (export "run") (result i32)
        global.get $g call_ref $t i32.wrap_i64 i32.sub))`)
    for (const binary of [raw, compile(recover(raw, 'run'))]) {
      const {cb, empty, count} = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
      const module = new WebAssembly.Module(binary)
      const run = value => new WebAssembly.Instance(module, {env: {cb: value}}).exports.run()
      assert.equal(run(cb), 42)
      assert.throws(() => run(empty), /null/i)
      assert.equal(count.value, 1)
    }
  }
  {
    const type = '(sub (func (result i32)))'
    const raw = assemble(`(module (type $t ${type})
      (import "env" "cb" (global $g (ref null $t)))
      (func (export "run") (result i32) global.get $g ref.is_null))`)
    const env = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module
      (type $t ${type})
      (func $f (type $t) i32.const 42)
      (global (export "full") (ref null $t) (ref.func $f))
      (global (export "empty") (ref null $t) (ref.null $t)))`))).exports
    for (const bytes of [raw, compile(recover(raw, 'run'))]) {
      const module = new WebAssembly.Module(bytes)
      const run = cb => new WebAssembly.Instance(module, {env: {cb}}).exports.run()
      assert.equal(run(env.full), 0)
      assert.equal(run(env.empty), 1)
    }
  }
  const switchingProvider = assemble(`(module
    (type $f (func (param i32) (result i32)))
    (func $inc (type $f) local.get 0 i32.const 1 i32.add)
    (func $double (type $f) local.get 0 i32.const 2 i32.mul)
    (elem declare func $double)
    (global $g (export "current") (mut (ref null $f)) (ref.func $inc))
    (func (export "change") (param i32)
      local.get 0 if ref.func $double global.set $g else ref.null $f global.set $g end))`)
  for (const all of [false, true]) {
    const source = all ? fixture.recoverAll(switchingProvider) : recover(switchingProvider, 'current')
    const {current, change} = new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports
    assert.equal(current.value(41), 42)
    assert.equal(typeof change, all ? 'function' : 'undefined')
    if (all) {
      change(1)
      assert.equal(current.value(21), 42)
    }
    current.value = null
    assert.equal(current.value, null)
  }
  {
    const alias = assemble(`(module (type $f (func (result i32)))
      (import "env" "initial" (global $initial (ref null $f)))
      (export "callback" (global $initial)))`)
    const provider = assemble(`(module (type $f (func (result i32)))
      (func $answer (type $f) i32.const 42)
      (global (export "initial") (ref null $f) (ref.func $answer)))`)
    const env = new WebAssembly.Instance(new WebAssembly.Module(provider)).exports
    const module = new WebAssembly.Module(compile(recover(alias, 'callback')))
    const {callback} = new WebAssembly.Instance(module, {env}).exports
    assert.equal(callback.value, env.initial.value)
    assert.equal(callback.value(), 42)
  }
  for (const init of ['ref.func $wrong', 'ref.null $f']) {
    const invalid = assemble(`(module (type $f (func (result i32)))
      (func $wrong (result i64) i64.const 42)
      (global (export "callback") (ref $f) (${init})))`)
    assert.equal(WebAssembly.validate(invalid), false)
    assert.equal(recover(invalid, 'callback'), 'unsupported global type')
  }
  const switchingConsumer = assemble(`(module
    (type $f (func (param i32) (result i32)))
    (import "env" "current" (global $g (mut (ref null $f))))
    (import "env" "change" (func $change (param i32)))
    (func (export "run") (param i32) (result i32)
      i32.const 10 global.get $g local.get 0 call $change call_ref $f
      global.get $g return_call_ref $f))`)
  for (const binary of [switchingConsumer, compile(recover(switchingConsumer, 'run'))]) {
    const module = new WebAssembly.Module(binary)
    const env = new WebAssembly.Instance(new WebAssembly.Module(switchingProvider)).exports
    const {run} = new WebAssembly.Instance(module, {env}).exports
    assert.equal(run(1), 22)
    assert.equal(run(1), 40)
    assert.throws(() => run(0), /null/i)
    assert.throws(() => run(1), /null/i)
    assert.equal(run(1), 40)
  }
  const writableProvider = new WebAssembly.Module(assemble(`(module
    (type $f (func (param i32) (result i32)))
    (func $step (export "step") (type $f) local.get 0 i32.const 1 i32.add)
    (global (export "optional") (mut (ref null $f)) (ref.null $f))
    (global (export "required") (mut (ref $f)) (ref.func $step)))`))
  function callbackWriter(body) {
    return assemble(`(module
      (type $f (func (param i32) (result i32)))
      (import "env" "optional" (global $optional (mut (ref null $f))))
      (import "env" "required" (global $required (mut (ref $f))))
      (import "env" "step" (func $step (type $f)))
      (func $double (type $f) local.get 0 i32.const 2 i32.mul)
      (global $known (ref null $f) (ref.func $double))
      (elem declare func $step)
      (func (export "run") ${body}))`)
  }
  for (const [body, check] of [
    ['ref.func $step global.set $optional', env => assert.equal(env.optional.value, env.step)],
    ['ref.func $double global.set $required', env => assert.equal(env.required.value(21), 42)],
    ['global.get $required global.set $optional', env => assert.equal(env.optional.value, env.required.value)],
    ['global.get $known global.set $optional', env => assert.equal(env.optional.value(3), 6)],
    ['global.get $optional global.set $optional', env => assert.equal(env.optional.value, env.step)],
    ['ref.null nofunc global.set $optional', env => assert.equal(env.optional.value, null)],
    ['global.get $known ref.as_non_null global.set $required', env => assert.equal(env.required.value(3), 6)],
  ]) {
    const original = callbackWriter(body)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const env = new WebAssembly.Instance(writableProvider).exports
      env.optional.value = body.startsWith('ref.null') || body.startsWith('global.get $optional') ? env.step : null
      new WebAssembly.Instance(new WebAssembly.Module(binary), {env}).exports.run()
      check(env)
    }
  }
  for (const [body, completed] of [
    ['global.get $optional ref.as_non_null global.set $required', false],
    ['ref.func $double global.set $required unreachable', true],
  ]) {
    const original = callbackWriter(body)
    for (const binary of [original, compile(recover(original, 'run'))]) {
      const env = new WebAssembly.Instance(writableProvider).exports
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env}).exports
      assert.throws(run, WebAssembly.RuntimeError)
      assert.equal(env.required.value(3), completed ? 6 : 4)
    }
  }
  for (const body of ['global.get $known global.set $required', 'global.get $optional global.set $required',
    'ref.null func global.set $optional', 'i32.const 1 global.set $optional',
    'ref.func $step global.set $known', 'ref.func 2 global.set $optional']) {
    const original = callbackWriter(body)
    assert.equal(WebAssembly.validate(original), false)
    assert.equal(recover(original, 'run'), body.includes('set $known') ? 'immutable global' : 'invalid')
  }
  const recursiveRef = assemble(`(module (type $step (func (param i32) (result i32)))
    (func $f (export "run") (type $step)
      local.get 0 i32.eqz if (result i32) i32.const 42 else
        local.get 0 i32.const 1 i32.sub ref.func $f return_call_ref $step end))`)
  for (const binary of [recursiveRef, compile(recover(recursiveRef, 'run'))]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.run(100_000), 42)
  }

  const nullCheck = instruction => assemble(`(module
    (import "env" "observe" (func $observe (param i32)))
    (import "env" "after" (func $after))
    (func (export "probe") (param i32) (result i32)
      local.get 0 i32.eqz
      if (result i32)
        i32.const 42
      else
        local.get 0 call $observe
        i32.const 1 local.get 0 i32.const 1 i32.sub i32.div_s
        ref.null extern ${instruction} drop
        call $after
      end))`)
  const runAssertion = binary => {
    const seen = []
    const {probe} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
      observe: x => seen.push(x), after: () => assert.fail('continued after a null assertion'),
    }}).exports
    assert.equal(probe(0), 42)
    const traps = [1, 2].map(x => {
      let message
      assert.throws(() => probe(x), e => {
        message = e.message
        return e instanceof WebAssembly.RuntimeError
      })
      return message
    })
    assert.notEqual(traps[0], traps[1])
    assert.deepEqual(seen, [1, 2])
    return traps
  }
  for (const instruction of ['ref.as_non_null', 'ref.cast (ref extern)']) {
    const original = nullCheck(instruction)
    const recovered = recover(original, 'probe')
    assert.ok(!recovered.includes('"after"'))
    assert.deepEqual(runAssertion(compile(recovered)), runAssertion(original))
  }

  const tableSizes = assemble(`(module
    (import "host" "slots" (table $import 1 8 funcref))
    (import "host" "grow" (func $grow))
    (table $a 2 funcref) (table $b 4 6 funcref)
    (func (export "sizes") (result i32)
      table.size $b table.size $a i32.sub table.size $b i32.mul)
    (func (export "changes") (result i32)
      table.size $import call $grow table.size $import i32.sub))`)
  const sizes = recover(tableSizes, 'sizes')
  assert.match(sizes, /\(table a funcref 2\)/)
  assert.equal(sizes.match(/\(table b funcref 4 6\)/g)?.length, 1)
  const changes = recover(tableSizes, 'changes')
  assert.match(changes, /\(import\/table t0 "host" "slots" funcref 1 8\)/)
  for (const [name, source, expected] of [['sizes', sizes, 8], ['changes', changes, -2]]) {
    for (const binary of [tableSizes, compile(source)]) {
      const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 8})
      const env = {host: {slots, grow: () => slots.grow(2)}}
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary), env).exports[name](), expected)
    }
  }
  const wideSizes = assemble(`(module
    (table i64 1 4 funcref)
    (func (export "size") (result i64) table.size 0))`)
  const wideSource = recover(wideSizes, 'size')
  assert.match(wideSource, /\(table t0 i64\/T funcref 1 4\)/)
  for (const input of [wideSizes, compile(wideSource)]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(input)).exports.size(), 1n)
  }
  const emptyRecord = assemble(`(module (type $s (struct)) (table 1 (ref null $s))
    (func (export "size") (result i32) table.size 0))`)
  const recoveredSize = recover(emptyRecord, 'size')
  assert.ok(recoveredSize.includes('(table t0 (Nullable s) 1)'), recoveredSize)
  {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(recoveredSize))).exports.size(), 1)
  }
  for (const [declaration, index] of [
    ['(table 1 funcref)', 1],
    ['(import "h" "g" (global (mut funcref))) (table 1 funcref (global.get 0))', 0],
    ['(table i64 2 1 funcref)', 0],
  ]) {
    assert.equal(recover(assemble(`(module ${declaration}
      (func (export "bad") (result i32) table.size ${index}))`), 'bad'), 'unsupported table ' + index)
  }
  const growing = assemble(`(module
    (type $cb (func (result i32)))
    (import "host" "slots" (table $slots 1 4 funcref))
    (table $local 1 4 funcref)
    (func $answer (export "answer") (type $cb) i32.const 42)
    (func (export "grow-local") (param i32) (result i32)
      ref.null func local.get 0 table.grow $local)
    (func (export "grow-null") (param i32) (result i32)
      ref.null $cb local.get 0 table.grow $slots)
    (func (export "grow-named") (result i32)
      ref.func $answer i32.const 1 table.grow $slots drop table.size $slots)
    (func (export "grow-param") (param (ref null $cb)) (result i32)
      local.get 0 i32.const 1 table.grow $slots))`)
  for (const name of ['grow-local', 'grow-null', 'grow-named', 'grow-param']) {
    for (const binary of [growing, compile(recover(growing, name))]) {
      const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1, maximum: 4})
      const imports = {host: {slots}}
      const fn = new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports[name]
      if (name === 'grow-named') {
        assert.equal(fn(), 2)
        assert.equal(slots.get(1)(), 42)
      } else if (name === 'grow-param') {
        const {answer} = new WebAssembly.Instance(new WebAssembly.Module(growing), imports).exports
        assert.equal(fn(answer), 1)
        assert.equal(slots.get(1), answer)
      } else {
        assert.deepEqual([0, 2, 2, -1, 1, 0].map(fnDelta => fn(fnDelta)), [1, 1, -1, -1, 3, 4])
        assert.equal(slots.length, name === 'grow-null' ? 4 : 1)
        if (name === 'grow-null') assert.equal(slots.get(3), null)
      }
    }
  }
  for (const [body, error] of [
    ['i32.const 1 table.grow 0', 'missing operand'],
    ['ref.null extern i32.const 1 table.grow 0', 'invalid'],
    ['ref.null func ref.null func table.grow 0', 'invalid'],
    ['ref.null func i32.const 0 table.grow 1', 'unsupported table 1'],
  ]) {
    assert.equal(recover(assemble(`(module (table 1 funcref)
      (func (export "bad") (result i32) ${body}))`), 'bad'), error)
  }
  const filling = assemble(`(module
    (type $cb (func (result i32)))
    (import "host" "slots" (table 4 funcref))
    (func (export "answer") (type $cb) i32.const 42)
    (func (export "fill") (param i32 (ref null $cb) i32) (result i32)
      i32.const 7 local.get 0 local.get 1 local.get 2 table.fill 0))`)
  for (const binary of [filling, compile(recover(filling, 'fill'))]) {
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 4})
    const imports = {host: {slots}}
    const {answer} = new WebAssembly.Instance(new WebAssembly.Module(filling), imports).exports
    const {fill} = new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports
    assert.equal(fill(1, answer, 3), 7)
    assert.equal(fill(4, null, 0), 7)
    assert.throws(() => fill(2, null, 3), WebAssembly.RuntimeError)
    assert.deepEqual([0, 1, 2, 3].map(i => slots.get(i)), [null, answer, answer, answer])
    assert.equal(fill(1, null, 2), 7)
    assert.equal(slots.get(2), null)
  }
  const copying = assemble(`(module
    (type $cb (func (result i32)))
    (import "host" "dst" (table $dst 5 funcref))
    (import "host" "src" (table $src 5 funcref))
    (import "host" "a" (func $a (type $cb)))
    (func $b (type $cb) i32.const 2)
    (elem (table $src) (i32.const 0) func $b $a $a $b)
    (elem (table $src) (i32.const 2) func $b)
    (func (export "copy") (param i32 i32 i32) (result i32)
      i32.const 42 local.get 0 local.get 1 local.get 2 table.copy $dst $src))`)
  const copySource = recover(copying, 'copy')
  const copied = compile(copySource)
  for (const binary of [copying, copied]) {
    for (const shared of [false, true]) {
      const table = () => new WebAssembly.Table({element: 'anyfunc', initial: 5})
      const dst = table()
      const src = shared ? dst : table()
      const {copy} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {dst, src, a: () => 1}}).exports
      const a = src.get(1), b = src.get(0)
      const slots = () => Array.from({length: 5}, (_, i) => dst.get(i))
      assert.equal(a(), 1)
      assert.equal(b(), 2)
      assert.equal(src.get(2), b)
      assert.equal(copy(1, 0, 4), 42)
      assert.deepEqual(slots(), [shared ? b : null, b, a, b, b])
      assert.equal(copy(0, 1, 4), 42)
      assert.deepEqual(slots(), shared ? [b, a, b, b, b] : [a, b, b, null, b])
      const before = slots()
      for (const offsets of [[4, 0, 2], [0, 4, 2], [-1, 0, 0]]) {
        assert.throws(() => copy(...offsets), WebAssembly.RuntimeError)
        assert.deepEqual(slots(), before)
      }
      assert.equal(copy(5, 5, 0), 42)
    }
  }
  for (const [op, error] of [['table.copy 0 1', 'unsupported table 1'], ['table.copy 2 0', 'unsupported table 2'],
    ['table.copy 0 0', 'missing operand']]) {
    assert.equal(recover(assemble(`(module (table 1 funcref)
      (func (export "bad") (result i32) i32.const 0 i32.const 0 ${op} i32.const 1))`), 'bad'), error)
  }
  const pastEnd = assemble(`(module
    (table 1 funcref)
    (elem (i32.const 2) func)
    (func (export "size") (result i32) table.size 0))`)
  for (const binary of [pastEnd, compile(recover(pastEnd, 'size'))]) {
    assert.throws(() => new WebAssembly.Instance(new WebAssembly.Module(binary)), WebAssembly.RuntimeError)
  }
  const expressionItems = assemble(`(module
    (import "host" "slots" (table $slots 4 funcref))
    (func $answer (result i32) i32.const 42)
    (elem (table $slots) (i32.const 0) func $answer $answer)
    (elem (table $slots) (i32.const 1) funcref (ref.null func) (ref.func $answer))
    (func (export "copy") (result i32)
      i32.const 3 i32.const 2 i32.const 1 table.copy $slots $slots
      table.size $slots))`)
  for (const binary of [expressionItems, compile(recover(expressionItems, 'copy'))]) {
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 4})
    const {copy} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports
    const answer = slots.get(0)
    assert.equal(answer(), 42)
    assert.equal(slots.get(1), null)
    assert.equal(slots.get(2), answer)
    assert.equal(slots.get(3), null)
    assert.equal(copy(), 4)
    assert.equal(slots.get(3), answer)
  }
  for (const initializer of ['funcref (ref.null extern)', 'externref (ref.null extern)',
    '(ref func) (ref.null func)', 'funcref (i32.const 0)']) {
    const invalid = assemble(`(module (table 1 funcref)
      (elem (i32.const 0) ${initializer})
      (func (export "size") (result i32) table.size 0))`)
    assert.equal(recover(invalid, 'size'), 'unsupported table 0')
  }

  const segmentOps = assemble(`(module
    (import "host" "slots" (table $slots 4 funcref))
    (func $answer (result i32) i32.const 42)
    (elem $active (i32.const 0) func $answer)
    (elem $passive funcref (ref.null func) (ref.func $answer))
    (elem $declared declare func $answer)
    (func (export "run") (param $drop i32) (param $dst i32) (param $src i32) (param $n i32) (result i32)
      local.get $drop if elem.drop $passive elem.drop $passive end
      local.get $dst local.get $src local.get $n table.init $slots $passive
      table.size $slots)
    (func (export "spent") (param $n i32) (result i32)
      i32.const 0 i32.const 0 local.get $n table.init $slots $active
      elem.drop $declared i32.const 0 i32.const 0 local.get $n table.init $slots $declared
      table.size $slots))`)
  for (const binary of [segmentOps, compile(recover(segmentOps, 'run'))]) {
    const module = new WebAssembly.Module(binary)
    const make = () => {
      const slots = new WebAssembly.Table({element: 'anyfunc', initial: 4})
      return [new WebAssembly.Instance(module, {host: {slots}}).exports.run, slots]
    }
    const [run, slots] = make()
    const answer = slots.get(0)
    assert.equal(answer(), 42)
    assert.equal(run(0, 0, 0, 2), 4)
    assert.equal(slots.get(0), null)
    assert.equal(slots.get(1), answer)
    assert.equal(run(0, 2, 1, 1), 4)
    assert.throws(() => run(0, 1, 0, 3), WebAssembly.RuntimeError)
    assert.equal(slots.get(1), answer)
    assert.equal(run(1, 4, 0, 0), 4)
    assert.equal(run(1, 0, 0, 0), 4)
    for (const offsets of [[0, 0, 1], [0, 1, 0], [5, 0, 0]]) {
      assert.throws(() => run(0, ...offsets), WebAssembly.RuntimeError)
    }
    assert.equal(slots.get(2), answer)
    assert.equal(make()[0](0, 1, 0, 2), 4)
  }
  for (const binary of [segmentOps, compile(recover(segmentOps, 'spent'))]) {
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 4})
    const {spent} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports
    assert.equal(spent(0), 4)
    assert.throws(() => spent(1), WebAssembly.RuntimeError)
  }
  for (const op of ['elem.drop 2', 'i32.const 0 i32.const 0 i32.const 0 table.init 0 2']) {
    const missing = assemble(`(module (table 1 funcref)
      (func (export "bad") (result i32) ${op} i32.const 0))`)
    assert.equal(recover(missing, 'bad'), '2')
  }

  const tableReads = assemble(`(module
    (import "host" "slots" (table $slots 3 funcref))
    (func $answer (result i32) i32.const 42)
    (elem (i32.const 0) func $answer)
    (func (export "move") (param $from i32) (param $to i32) (result i32)
      local.get $to local.get $from table.get $slots
      local.get $from ref.null func table.set $slots
      table.set $slots
      local.get $to table.get $slots ref.is_null))`)
  for (const binary of [tableReads, compile(recover(tableReads, 'move'))]) {
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 3})
    const {move} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports
    const answer = slots.get(0)
    assert.equal(move(0, 1), 0)
    assert.equal(slots.get(0), null)
    assert.equal(slots.get(1), answer)
    assert.equal(move(1, 1), 0)
    assert.equal(slots.get(1)(), 42)
    assert.equal(move(2, 0), 1)
    assert.throws(() => move(3, 1), WebAssembly.RuntimeError)
    assert.equal(slots.get(1), answer)
    assert.throws(() => move(1, 3), WebAssembly.RuntimeError)
    assert.equal(slots.get(1), null)
  }

  for (const instruction of ['call_indirect', 'return_call_indirect']) {
    for (const imported of [true, false]) {
      const raw = assemble(`(module
        (type $combine (func (param i32 i32) (result i32)))
        (import "host" "mark" (func $mark (param i32) (result i32)))
        ${imported ? '(import "host" "slots" (table $slots 3 funcref))' : '(table $slots 3 funcref)'}
        (func $combine (export "combine") (type $combine) local.get 0 local.get 1 i32.sub)
        (func $wrong (export "wrong") (result i32) i32.const 11)
        ${imported ? '' : '(elem (i32.const 0) func $combine $wrong)'}
        (func (export "run") (param i32) (result i32)
          i32.const 8 call $mark i32.const 5 call $mark local.get 0 call $mark
          ${instruction} $slots (type $combine)))`)
      const rebuilt = compile(recover(raw, 'run'))
      if (instruction === 'return_call_indirect') {
        assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /return_call_indirect/)
      }
      for (const binary of [raw, rebuilt]) {
        const events = []
        const slots = new WebAssembly.Table({element: 'anyfunc', initial: 3})
        const imports = {host: {slots, mark: n => { events.push(n); return n }}}
        if (imported) {
          const provider = new WebAssembly.Instance(new WebAssembly.Module(raw), imports).exports
          slots.set(0, provider.combine)
          slots.set(1, provider.wrong)
        }
        const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), imports).exports
        for (const slot of [0, 1, 2, 3]) {
          if (slot === 0) assert.equal(run(slot), 3)
          else assert.throws(() => run(slot), WebAssembly.RuntimeError)
          assert.deepEqual(events.splice(0), [8, 5, slot])
        }
      }
    }
  }

  // The table type alone carries no information about the slot signature.
  // Rebuild each consumer against the same independently assembled provider.
  {
    const types = `
      (type $step (func (param i32) (result i32)))
      (type $choose (func (param i64 (ref null $step)) (result (ref null $step))))
      (type $pair (func (param f64 i64) (result i64 f64)))`
    const source = assemble(`(module ${types}
      (import "host" "slots" (table 2 funcref))
      (func (export "choose") (param i64 (ref null $step)) (result (ref null $step))
        local.get 0 local.get 1 i32.const 0 return_call_indirect (type $choose))
      (func (export "invoke") (param (ref $step)) (result i32)
        i32.const 21 i64.const 1 local.get 0 i32.const 0 call_indirect (type $choose) call_ref $step)
      (func (export "pair") (param f64 i64) (result i64 f64)
        local.get 0 local.get 1 i32.const 1 return_call_indirect (type $pair)))`)
    const provider = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${types}
      (func (export "double") (type $step) local.get 0 i32.const 2 i32.mul)
      (func (export "choose") (type $choose) local.get 1)
      (func (export "pair") (type $pair) local.get 1 local.get 0))`))).exports
    for (const name of ['choose', 'invoke', 'pair']) {
      const dx = recover(source, name)
      const rebuilt = compile(dx)
      if (name !== 'invoke') {
        assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /return_call_indirect/)
      }
      for (const binary of [source, rebuilt]) {
        const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
        slots.set(0, provider.choose)
        slots.set(1, provider.pair)
        const fn = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports[name]
        if (name === 'choose') {
          assert.equal(fn(1n, provider.double), provider.double)
          assert.equal(fn(0n, null), null)
        } else if (name === 'invoke') {
          assert.equal(fn(provider.double), 42)
          slots.set(0, provider.double)
          assert.throws(() => fn(provider.double), WebAssembly.RuntimeError)
        } else {
          assert.deepEqual(fn(-0, 9007199254740993n), [9007199254740993n, -0])
        }
      }
    }
  }

  {
    const exn = assemble(`(module
      (type $echo (func (param exnref) (result exnref)))
      (import "host" "slots" (table 1 funcref))
      (func (export "run") (param exnref) (result exnref)
        local.get 0 i32.const 0 return_call_indirect (type $echo)))`)
    const dx = recover(exn, 'run')
    assert.match(dx, /\[\(Nullable exception\)\] \(Nullable exception\)/)
    execFileSync('wasm-tools', ['validate'], {input: compile(dx)})
    const wrongOperand = assemble(`(module
      (type $wide (func (param i64) (result i32)))
      (table 1 funcref)
      (func (export "run") (result i32)
        i32.const 0 i32.const 0 call_indirect (type $wide)))`)
    assert.equal(WebAssembly.validate(wrongOperand), false)
    assert.equal(recover(wrongOperand, 'run'), 'invalid')
    const grouped = assemble(`(module
      (rec (type $first (func (result i64))) (type (func)))
      (table 1 funcref)
      (func (export "run") (result i64) i32.const 0 call_indirect (type $first)))`)
    const source = recover(grouped, 'run')
    assert.match(source, /:wasm\/type /)
    for (const bytes of [grouped, compile(source)]) {
      assert.throws(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run, WebAssembly.RuntimeError)
    }
  }

  {
    const types = `
      (type $step (func (param i32) (result i32)))
      (type $maybe (func (param (ref null $step)) (result (ref null $step) i64)))
      (type $ready (func (param (ref $step)) (result i32 (ref $step))))`
    const source = assemble(`(module ${types}
      (import "p" "maybe" (func $maybe (type $maybe)))
      (import "p" "ready" (func $ready (type $ready)))
      (import "p" "slots" (table 2 funcref))
      (func (export "direct") (type $maybe) local.get 0 return_call $maybe)
      (func (export "indirect") (type $ready)
        local.get 0 i32.const 1 return_call_indirect (type $ready))
      (func (export "invoke") (param (ref $step)) (result i32)
        local.get 0 call $ready call_ref $step)
      (func (export "lookup") (param (ref null $step)) (result i32)
        i32.const 21 local.get 0 i32.const 0 call_indirect (type $maybe) drop call_ref $step)
      (func (export "both") (param (ref $step)) (result (ref $step) (ref null $step))
        local.get 0 ref.null $step)
      (func (export "gc") (param eqref) (result eqref (ref null $step))
        local.get 0 ref.null $step))`)
    let calls = 0
    const provider = new WebAssembly.Instance(new WebAssembly.Module(assemble(`(module ${types}
      (import "h" "mark" (func $mark))
      (func (export "double") (type $step) local.get 0 i32.const 2 i32.mul)
      (func (export "maybe") (type $maybe) call $mark local.get 0 i64.const 9007199254740993)
      (func (export "ready") (type $ready) call $mark i32.const 21 local.get 0))`)),
      {h: {mark() { calls++ }}}).exports
    const {double, maybe, ready} = provider
    for (const name of ['direct', 'indirect', 'invoke', 'lookup', 'both', 'gc']) {
      const dx = recover(source, name)
      const rebuilt = compile(dx)
      if (name === 'direct' || name === 'indirect') {
        const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
        assert.match(wat, name === 'direct' ? /\breturn_call\b/ : /\breturn_call_indirect\b/)
      }
      for (const binary of [source, rebuilt]) {
        const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
        slots.set(0, maybe)
        slots.set(1, ready)
        const fn = new WebAssembly.Instance(new WebAssembly.Module(binary), {p: {slots, maybe, ready}}).exports[name]
        calls = 0
        if (name === 'direct') {
          assert.deepEqual(fn(null), [null, 9007199254740993n])
          assert.equal(calls, 1)
          calls = 0
          assert.deepEqual(fn(double), [double, 9007199254740993n])
        } else if (name === 'indirect') {
          assert.deepEqual(fn(double), [21, double])
          slots.set(1, maybe)
          assert.throws(() => fn(double), WebAssembly.RuntimeError)
        } else if (name === 'lookup' || name === 'invoke') {
          assert.equal(fn(double), 42)
        } else if (name === 'both') {
          assert.deepEqual(fn(double), [double, null])
        } else {
          const item = makeStruct()
          assert.deepEqual(fn(item), [item, null])
        }
        assert.equal(calls, name === 'both' || name === 'gc' ? 0 : 1)
      }
    }
  }

  {
    const local = assemble(`(module
      (type $step (func (param i32) (result i32)))
      (func $inc (type $step) local.get 0 i32.const 1 i32.add)
      (elem declare func $inc)
      (func $factory (result (ref $step) (ref null $step)) ref.func $inc ref.func $inc)
      (func (export "run") (result (ref $step) (ref null $step)) call $factory))`)
    for (const binary of [local, compile(recover(local, 'run'))]) {
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      const [a, b] = run()
      assert.equal(a, b)
      assert.equal(a(41), 42)
    }
    for (const [result, body, error] of [
      ['(ref $f) i32', 'ref.null $f i32.const 0', 'invalid'],
      ['(ref null $g) i32', 'ref.null $f i32.const 0', 'invalid'],
      ['(ref $f) i32', 'return_call $read', 'signature'],
      ['i32 (ref null $f)', 'return_call $read', 'signature'],
      ['(ref null $g) i32', 'return_call $read', 'signature'],
    ]) {
      const invalid = assemble(`(module
        (type $f (func (param i32) (result i32)))
        (type $g (func (result i32)))
        (func $read (result (ref null $f) i32) ref.null $f i32.const 0)
        (func (export "run") (result ${result}) ${body}))`)
      assert.equal(WebAssembly.validate(invalid), false)
      assert.equal(recover(invalid, 'run'), error)
    }
    for (const [type, name] of [['$base', '$callback'], ['$external', '$factory']]) {
      const open = assemble(`(module
        (type $base (sub (func)))
        (type $external (func (result (ref null $base))))
        (func $callback (type $base))
        (func $factory (type $external) ref.func $callback)
        (elem declare func $callback $factory)
        (func (export "run") (result i32 (ref null ${type})) i32.const 42 ref.func ${name}))`)
      for (const bytes of [open, compile(recover(open, 'run'))]) {
        const [answer, callback] = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run()
        assert.equal(answer, 42)
        const invoke = type === '$base' ? callback : callback()
        assert.equal(invoke(), undefined)
      }
    }
    for (const field of ['', '(field anyref)']) {
      const nullable = assemble(`(module
        (type $struct (struct ${field}))
        (func (export "run") (result i32 (ref null $struct)) i32.const 42 ref.null $struct))`)
      for (const bytes of [nullable, compile(recover(nullable, 'run'))]) {
        assert.deepEqual(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.run(), [42, null])
      }
    }
    const unsupported = assemble(`(module
      (type $struct (struct (field externref)))
      (func (export "run") (result i32 (ref null $struct)) unreachable))`)
    execFileSync('wasm-tools', ['validate'], {input: unsupported})
    assert.equal(recover(unsupported, 'run'), 'signature')
  }

  {
    // Keep exnref on the Wasm side.
    // The final rethrow must reach JS unchanged.
    const provider = new WebAssembly.Instance(new WebAssembly.Module(compile(`
      (import std/pair)
      (global (mut saved) (Nullable exception) (ref/null exception))
      (export "saved" (global saved))
      (tag wrapped [exception])
      (fn echo [(e exception)] exception
        (try (throw wrapped e) (catch wrapped [x] x)))
      (fn/private split [(e exception)] (pair/T exception (Nullable exception))
        (do (global/set saved (ref/nullable e)) (pair/make e (ref/null exception))))
      (export/values "split" split)`))).exports
    const raw = assemble(`(module
      (type $pair (func (param (ref exn)) (result (ref exn) exnref)))
      (import "p" "echo" (func $echo (param (ref exn)) (result (ref exn))))
      (import "p" "split" (func $split (type $pair)))
      (import "p" "slots" (table 1 funcref))
      (func (export "direct") (type $pair) local.get 0 call $echo return_call $split)
      (func (export "indirect") (type $pair) local.get 0 i32.const 0 return_call_indirect (type $pair)))`)
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 1})
    slots.set(0, provider.split)
    const tag = new WebAssembly.Tag({parameters: ['i32']})
    const original = new WebAssembly.Exception(tag, [42])
    const host = {fail() { throw original }}
    for (const name of ['direct', 'indirect']) {
      const probe = new WebAssembly.Module(compile(`
        (import std/pair)
        (import/fn fail "host" "fail" [] i32/T)
        (import/global (mut saved) "p" "saved" (Nullable exception))
        (import/values run "m" "${name}" [exception] (pair/T exception (Nullable exception)))
        (fn probe [(from-global bool/T)] i32/T
          (do
            (global/set saved (ref/null exception))
            (try (fail)
              (catch/all [e]
                (let [first last] (run e)
                  (if (ref/is-null last)
                    (rethrow (if from-global (ref/require-non-null (global/get saved)) first))
                    (trap)))))))`))
      for (const binary of [raw, compile(recover(raw, name))]) {
        const p = {...provider, slots}
        const m = new WebAssembly.Instance(new WebAssembly.Module(binary), {p}).exports
        const api = new WebAssembly.Instance(probe, {m, p, host}).exports
        for (const fromGlobal of [0, 1]) {
          assert.throws(() => api.probe(fromGlobal), e => e === original)
        }
      }
    }
  }

  const pairTable = assemble(`(module
    (type $pair (func (param i32) (result i32 i32)))
    (import "host" "slots" (table 2 funcref))
    (func (export "forward") (param i32 i32) (result i32 i32)
      local.get 0 local.get 1 return_call_indirect (type $pair))
    (func (export "difference") (param i32 i32) (result i32)
      local.get 0 local.get 1 call_indirect (type $pair) i32.sub))`)
  const pairProvider = assemble(`(module
    (import "host" "seen" (func $seen))
    (func (export "pair") (param i32) (result i32 i32)
      call $seen local.get 0 i32.const 7)
    (func (export "single") (param i32) (result i32) local.get 0))`)
  for (const name of ['forward', 'difference']) {
    const rebuilt = compile(recover(pairTable, name))
    if (name === 'forward') {
      assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /return_call_indirect/)
    }
    for (const binary of [pairTable, rebuilt]) {
      const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
      let count = 0
      const provider = new WebAssembly.Instance(new WebAssembly.Module(pairProvider), {host: {seen: () => count++}})
      slots.set(0, provider.exports.pair)
      slots.set(1, provider.exports.single)
      const fn = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports[name]
      assert.deepEqual(fn(42, 0), name === 'forward' ? [42, 7] : 35)
      assert.throws(() => fn(42, 1), WebAssembly.RuntimeError)
      assert.equal(count, 1)
    }
  }

  const localPair = assemble(`(module
    (import "host" "slots" (table 2 funcref))
    (func $pair (export "pair") (param i32) (result i32 i32)
      i32.const 1 ref.func $pair table.set
      local.get 0 i32.const 7)
    (elem (i32.const 0) func $pair)
    (func (export "install") (param i32) (result i32)
      local.get 0 call $pair i32.sub))`)
  for (const name of ['pair', 'install']) {
    for (const binary of [localPair, compile(recover(localPair, name))]) {
      const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {slots}}).exports
      const initial = slots.get(0)
      assert.equal(slots.get(1), null)
      if (name === 'pair') {
        assert.equal(initial, api.pair)
        assert.deepEqual(api.pair(42), [42, 7])
      } else {
        assert.equal(api.install(42), 35)
      }
      assert.equal(slots.get(1), initial)
      assert.deepEqual(initial(-3), [-3, 7])
    }
  }

  const localProcedure = assemble(`(module (type $wanted (func (result i32)))
    (table 1 funcref) (func $proc) (elem (i32.const 0) func $proc)
    (func (export "run") (result i32) i32.const 0 call_indirect (type $wanted)))`)
  assert.throws(() => new WebAssembly.Instance(new WebAssembly.Module(localProcedure)).exports.run(),
    WebAssembly.RuntimeError)
  const recoveredProcedure = compile(recover(localProcedure, 'run'))
  assert.throws(() => new WebAssembly.Instance(new WebAssembly.Module(recoveredProcedure)).exports.run(),
    WebAssembly.RuntimeError)
  const procedures = assemble(`(module (type $proc (func (param i32)))
    (import "host" "record" (func $record (type $proc)))
    (import "host" "slots" (table $slots 2 funcref))
    (func $save (type $proc) local.get 0 call $record)
    (elem (i32.const 0) func $save)
    (func (export "run") (param i32)
      i32.const 1 ref.func $save table.set $slots
      local.get 0 i32.const 0 call_indirect (type $proc)
      i32.const 9 i32.const 1 return_call_indirect (type $proc)))`)
  const rebuiltProcedures = compile(recover(procedures, 'run'))
  assert.match(execFileSync('wasm-tools', ['print'], {input: rebuiltProcedures, encoding: 'utf8'}), /return_call_indirect/)
  for (const binary of [procedures, rebuiltProcedures]) {
    const seen = []
    const slots = new WebAssembly.Table({element: 'anyfunc', initial: 2})
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      host: {slots, record: n => seen.push(n)},
    }).exports
    assert.equal(run(42), undefined)
    assert.equal(slots.get(0), slots.get(1))
    assert.equal(slots.get(0)(7), undefined)
    assert.deepEqual(seen, [42, 9, 7])
  }

  for (const initializer of ['ref.null func', 'ref.func $fallback', 'ref.func $imported']) {
    const original = assemble(`(module
      (import "host" "identity" (func $imported (param i32) (result i32)))
      (import "host" "view" (table $view 3 funcref))
      (table $local 3 5 funcref (${initializer}))
      (func $fallback (param i32) (result i32 i32) local.get 0 i32.const 7)
      (func $patch (result i32) i32.const 99)
      (elem (table $local) (i32.const 1) func $patch)
      (func (export "copy") (result i32)
        i32.const 0 i32.const 0 i32.const 3 table.copy $view $local
        table.size $local))`)
    const source = recover(original, 'copy')
    assert.match(source, /\(table local funcref 3 5 :init /)
    for (const binary of [original, compile(source)]) {
      const view = new WebAssembly.Table({element: 'anyfunc', initial: 3})
      const {copy} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {view, identity: x => x}}).exports
      assert.equal(copy(), 3)
      assert.equal(view.get(0), view.get(2))
      assert.equal(view.get(1)(), 99)
      if (initializer === 'ref.null func') assert.equal(view.get(0), null)
      else assert.deepEqual(view.get(0)(42), initializer === 'ref.func $fallback' ? [42, 7] : 42)
    }
  }

  const afterExplicit = assemble(`(module (import "host" "seed" (global funcref))
    (table 1 funcref (global.get 0)) (table 3 funcref)
    (func (export "size") (result i32) table.size 1))`)
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(recover(afterExplicit, 'size')))).exports.size(), 3)

  const memoryAccess = assemble(`(module
    (import "heap" "first" (memory $a 1))
    (import "heap" "second" (memory $b 1 2 shared))
    (func (export "move") (param i32 i32) (result i32)
      i32.const 1 i32.load $b offset=8 align=1
      i32.const 1 local.get 1 i32.store $b offset=8 align=2
      local.get 0 i32.load $a offset=4 i32.sub))`)
  const recoveredMemory = recover(memoryAccess, 'move')
  const rebuiltMemory = compile(recoveredMemory)
  assert.match(recoveredMemory, /"heap" "first" 1\)/)
  assert.match(recoveredMemory, /"heap" "second" 1 2 :shared\)/)
  const printedMemory = execFileSync('wasm-tools', ['print'], {input: rebuiltMemory, encoding: 'utf8'})
  assert.match(printedMemory, /i32\.load(?: \d+)? offset=8 align=1/)
  assert.match(printedMemory, /i32\.store(?: \d+)? offset=8 align=2/)
  const heap = {first: new WebAssembly.Memory({initial: 1}),
    second: new WebAssembly.Memory({initial: 1, maximum: 2, shared: true})}
  for (const binary of [memoryAccess, rebuiltMemory]) {
    const {move} = new WebAssembly.Instance(new WebAssembly.Module(binary), {heap}).exports
    const dest = new DataView(heap.second.buffer)
    dest.setInt32(9, 70, true)
    new DataView(heap.first.buffer).setInt32(5, 3, true)
    assert.equal(move(1, 27), 67)
    assert.equal(dest.getInt32(9, true), 27)
    assert.throws(() => move(-1, 12), WebAssembly.RuntimeError)
    assert.equal(dest.getInt32(9, true), 12)
  }
  for (const [memory, access] of [
    ['(memory 1)', 'i32.const 0 i32.load 1'],
    ['(import "m" "heap" (memory 1))', 'i32.const 0 i32.load align=8'],
    ['(import "m" "heap" (memory 1))', 'i32.const 0 i32.load offset=4294967296'],
  ]) {
    const raw = assemble(`(module ${memory} (func (export "bad") (result i32)
      ${access}))`)
    assert.equal(recover(raw, 'bad'), 'unsupported memory')
  }
  for (const [width, store, signed, unsigned, input, negative, positive] of [
    [1, 'store8', 'load8_s', 'load8_u', 0x1234fe, -2, 254],
    [2, 'store16', 'load16_s', 'load16_u', 0x12348001, -32767, 32769],
  ]) {
    const raw = assemble(`(module (import "env" "unused" (memory 1)) (import "env" "heap" (memory $heap 1))
      (func (export "access") (param i32 i32) (result i32 i32)
        local.get 0 local.get 1 i32.${store} $heap offset=3 align=1
        local.get 0 i32.${signed} $heap offset=3 align=1
        local.get 0 i32.${unsigned} $heap offset=3 align=${width}))`)
    const rebuilt = compile(recover(raw, 'access'))
    const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
    if (width === 2) {
      assert.ok(wat.includes('i32.load16_s offset=3 align=1'))
      assert.ok(wat.includes('i32.store16 offset=3 align=1'))
    }
    for (const binary of [raw, rebuilt]) {
      const heap = new WebAssembly.Memory({initial: 1})
      const {access} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {heap, unused: new WebAssembly.Memory({initial: 1})},
      }).exports
      const bytes = new Uint8Array(heap.buffer)
      const end = bytes.length - width
      bytes.fill(0x5a)
      assert.deepEqual(access(0, input), [negative, positive])
      assert.deepEqual(access(end - 3, input), [negative, positive])
      assert.equal(bytes[end - 1], 0x5a)
      assert.equal(bytes[end], input & 255)
      if (width === 2) assert.equal(bytes[end + 1], (input >>> 8) & 255)
      const before = bytes.slice()
      assert.throws(() => access(end - 2, 0), WebAssembly.RuntimeError)
      assert.throws(() => access(-3, 0), WebAssembly.RuntimeError)
      assert.deepEqual(bytes, before)
    }
    for (const name of [store, signed, unsigned]) {
      const body = name === store ? 'i32.const 0 i32.const 1' : 'i32.const 0'
      const invalid = assemble(`(module (memory 1) (func (export "bad")
        ${body} i32.${name} align=${width * 2} ${name === store ? '' : 'drop'}))`)
      assert.equal(recover(invalid, 'bad'), 'unsupported memory')
    }
  }
  for (const [store, load, expected] of [
    ['store', 'load', -128], ['store8', 'load8_s', -128], ['store8', 'load8_u', 128],
    ['store16', 'load16_s', -128], ['store16', 'load16_u', 65408],
  ]) {
    const raw = assemble(`(module (memory 0) (memory $wide i64 1)
      (func (export "edit") (result i32)
        i64.const 2 i32.const -128 i32.${store} $wide offset=1 align=1
        i64.const 1 i32.${load} $wide offset=2 align=1))`)
    for (const binary of [raw, compile(recover(raw, 'edit'))]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.edit(), expected)
    }
  }
  for (const address of ['i32', 'i64']) {
    const limits = address === 'i32' ? '1' : 'i64 1'
    const raw = assemble(`(module (import "env" "heap" (memory ${limits}))
      (func (export "copy") (result i32)
        ${address}.const 0 i64.const 0x123456789abcff80 i64.store offset=3 align=1
        ${address}.const 16 ${address}.const 1 i64.load offset=2 align=2
        ${address}.const 3 i64.const 0 i64.store
        i64.store
        ${address}.const 16 i64.load i32.wrap_i64))`)
    const rebuilt = compile(recover(raw, 'copy'))
    const wat = execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'})
    assert.match(wat, /i64\.store offset=3 align=1/)
    assert.match(wat, /i64\.load offset=2 align=2/)
    for (const binary of [raw, rebuilt]) {
      const heap = new WebAssembly.Memory(address === 'i32' ? {initial: 1} : {address, initial: 1n})
      const {copy} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {heap}}).exports
      assert.equal(copy(), 0x9abcff80 | 0)
      const data = new DataView(heap.buffer)
      assert.equal(data.getBigUint64(3, true), 0n)
      assert.equal(data.getBigUint64(16, true), 0x123456789abcff80n)
    }
    for (const bits of [8, 16, 32]) {
      const bytes = bits / 8
      const input = 0x12345678fedcba98n
      const body = `(module (import "env" "heap" (memory ${limits}))
        (func (export "packed") (result i32)
          ${address}.const 0 i64.const ${input} i64.store${bits} offset=3 align=1
          ${address}.const 16 ${address}.const 1 i64.load${bits}_s offset=2 align=1 i64.store
          ${address}.const 24 ${address}.const 2 i64.load${bits}_u offset=1 align=${bytes} i64.store
          i32.const 0))`
      const original = assemble(body)
      for (const binary of [original, compile(recover(original, 'packed'))]) {
        const heap = new WebAssembly.Memory(address === 'i32' ? {initial: 1} : {address, initial: 1n})
        const {packed} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {heap}}).exports
        new Uint8Array(heap.buffer).fill(0x77)
        packed()
        const data = new DataView(heap.buffer)
        assert.equal(data.getUint8(2), 0x77)
        assert.equal(data.getUint8(3 + bytes), 0x77)
        assert.equal(data.getBigInt64(16, true), BigInt.asIntN(bits, input))
        assert.equal(data.getBigUint64(24, true), BigInt.asUintN(bits, input))
      }
      for (const op of [`load${bits}_s`, `load${bits}_u`, `store${bits}`]) {
        const store = op.startsWith('store')
        const invalid = assemble(`(module (memory ${limits}) (func (export "bad") (result i32)
          ${address}.const 0 ${store ? 'i64.const 1' : ''} i64.${op} align=${bytes * 2}
          ${store ? 'i32.const 0' : 'i32.wrap_i64'}))`)
        assert.equal(recover(invalid, 'bad'), 'unsupported memory')
      }
    }
    const wrongAddress = address === 'i32' ? 'i64' : 'i32'
    for (const [body, error] of [
      [`${address}.const 0 i32.const 0 i64.store i32.const 0`, 'invalid'],
      [`${wrongAddress}.const 0 i64.load i32.wrap_i64`, 'invalid'],
      [`${address}.const 0 i64.load`, 'invalid'],
      [`${address}.const 0 i64.load align=16 i32.wrap_i64`, 'unsupported memory'],
    ]) {
      assert.equal(recover(assemble(`(module (memory ${limits})
        (func (export "bad") (result i32) ${body}))`), 'bad'), error)
    }
  }
  for (const [base, offset] of [['65533', '0'], ['0', '4294967296'], ['1', '9007199254740993'],
    ['1', '18446744073709551615'], ['-1', '1']]) {
    const raw = assemble(`(module (import "env" "heap" (memory i64 1))
      (func (export "edit") (result i32)
        i64.const ${base} i32.const -1 i32.store offset=${offset}
        i64.const 0 i32.load))`)
    const source = recover(raw, 'edit')
    if (BigInt(offset) > 0xffffffffn) {
      assert.ok(source.includes(`:offset (i64/literal "${BigInt.asIntN(64, BigInt(offset))}")`), source)
    }
    for (const binary of [raw, compile(source)]) {
      const heap = new WebAssembly.Memory({address: 'i64', initial: 1n})
      const {edit} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {heap}}).exports
      assert.throws(edit, WebAssembly.RuntimeError)
      assert.ok(new Uint8Array(heap.buffer).every(byte => byte === 0))
    }
  }
  for (const body of ['i32.const 0 i32.load', 'i64.const 0 i64.const 1 i32.store i32.const 0']) {
    const raw = assemble(`(module (memory i64 1) (func (export "bad") (result i32) ${body}))`)
    assert.equal(recover(raw, 'bad'), 'invalid')
  }
  const namedMemory = assemble(`(module (memory $input 1)
    (func $read (export "read") (param $input i32) (result i32) (i32.load (local.get $input))))`)
  const replaceMemoryNames = payload => [
    ...namedMemory, ...section(0, [...name('name'), 6, ...unsignedLeb(payload.length), ...payload]),
  ]
  // A later valid map replaces the original and releases its name for the parameter.
  const renamedMemory = recover(replaceMemoryNames([1, 0, ...name('fresh')]), 'read')
  assert.ok(renamedMemory.includes('(memory fresh 1)') && renamedMemory.includes('[(input i32/T)]'), renamedMemory)
  // A malformed entry invalidates the entire memory name map.
  // Function and local names survive.
  const malformedMemory = recover(replaceMemoryNames([2, 0, ...name('partial'), 1, 1, 255]), 'read')
  assert.ok(malformedMemory.includes('(memory m0 1)') && malformedMemory.includes('(fn/private read [(input i32/T)]'), malformedMemory)
  for (const source of [renamedMemory, malformedMemory]) {
    assert.equal(new WebAssembly.Instance(new WebAssembly.Module(compile(source))).exports.read(0), 0)
  }
  for (const [limits, count] of [['0', 0], ['3 7', 3], ['1 2 shared', 1]]) {
    const original = assemble(`(module (memory i64 ${limits})
      (func (export "pages") (result i32) memory.size i32.wrap_i64))`)
    const source = recover(original, 'pages')
    assert.ok(source.includes(`(memory m0 i64/T ${limits.replace(' shared', ' :shared')})`), source)
    for (const binary of [original, compile(source)]) {
      assert.equal(new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.pages(), count)
    }
  }
  for (const address of ['i32', 'i64']) {
    const width = address === 'i64' ? 'i64/T ' : ''
    const original = compile(`(memory heap ${width}1 2 :page-size 1)
      (fn probe [(grow bool/T)] i32/T
        (do (if grow (do (memory/grow heap ${width ? '(i64/literal "1")' : '1'}) ()) ())
          (memory/load-byte heap ${width ? '(i64/literal "1")' : '1'})))`)
    const source = recover(original, 'probe')
    assert.ok(source.includes(`(memory m0 ${width}1 2 :page-size 1)`), source)
    for (const bytes of [original, compile(source)]) {
      const file = join(work, 'byte-pages.wasm')
      writeFileSync(file, bytes)
      const args = ['run', '-W', 'custom-page-sizes=y', '--invoke', 'probe', file]
      const before = spawnSync('wasmtime', [...args, '0'], {encoding: 'utf8'})
      assert.notEqual(before.status, 0)
      assert.match(before.stderr, /out of bounds memory access/)
      assert.equal(execFileSync('wasmtime', [...args, '1'], {encoding: 'utf8'}).trim(), '0')
    }
  }
  for (const [max, size, expected] of [
    ['18446744073709551615', 1, '(i64/literal "-1")'],
    ['9007199254740993', 1, '(i64/literal "9007199254740993")'],
    ['281474976710656', 65536, '281474976710656'],
  ]) {
    const bytes = assemble(`(module (import "env" "bytes" (memory i64 0 ${max} (pagesize ${size})))
      (func (export "pages") (result i64) memory.size))`)
    const source = recover(bytes, 'pages')
    assert.ok(source.includes(`(import/memory m0 "env" "bytes" i64/T 0 ${expected} :page-size ${size})`), source)
    execFileSync('wasm-tools', ['validate', '--features', 'custom-page-sizes'], {input: compile(source)})
  }
  const imported64 = assemble(`(module
    (import "env" "heap" (memory $wide i64 1 2))
    (memory $small 3)
    (func (export "grow") (result i32 i32)
      memory.size $wide i32.wrap_i64 memory.size $small i32.add
      i64.const 1 memory.grow $wide i32.wrap_i64))`)
  for (const binary of [imported64, compile(recover(imported64, 'grow'))]) {
    const heap = new WebAssembly.Memory({address: 'i64', initial: 1n, maximum: 2n})
    const {grow} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {heap}}).exports
    assert.deepEqual(grow(), [4, 1])
    assert.deepEqual(grow(), [5, -1])
    assert.equal(heap.buffer.byteLength, 2 * 65536)
  }
  for (const [limits, valid] of [['0 281474976710656', true], ['0 281474976710657', false], ['2 1', false]]) {
    const raw = assemble(`(module (memory i64 ${limits})
      (func (export "pages") (result i32) memory.size i32.wrap_i64))`)
    const source = recover(raw, 'pages')
    if (valid) {
      assert.ok(source.includes(`(memory m0 i64/T ${limits})`), source)
      execFileSync('wasm-tools', ['validate'], {input: compile(source)})
    } else assert.equal(source, 'unsupported memory')
  }
  for (const [body, error] of [['memory.size', 'invalid'], ['i32.const 1 memory.grow i32.wrap_i64', 'invalid'],
    ['memory.grow i32.wrap_i64', 'missing operand']]) {
    assert.equal(recover(assemble(`(module (memory i64 1) (func (export "bad") (result i32) ${body}))`), 'bad'), error)
  }
  const growMemory = assemble(`(module
    (import "env" "fixed" (memory $fixed 1 2))
    (memory $heap 0 2)
    (func (export "grow") (param i32) (result i32 i32) (local i32)
      memory.size $heap
      local.get 0 memory.grow $heap local.set 1
      i32.const 100 i32.mul memory.size $heap i32.add
      memory.size $fixed i32.add local.get 1)
    (func (export "host") (param i32) (result i32) local.get 0 memory.grow $fixed)
    (func (export "access") (param i32) (result i32)
      local.get 0 memory.grow $heap drop
      i32.const 65536 i32.load $heap
      i32.const 65536 i32.const -17 i32.store $heap))`)
  for (const label of ['grow', 'access', 'host']) {
    for (const binary of [growMemory, compile(recover(growMemory, label))]) {
      const fixed = new WebAssembly.Memory({initial: 1, maximum: 2})
      const run = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {fixed}}).exports[label]
      if (label === 'grow') {
        assert.deepEqual(run(1), [2, 0])
        assert.deepEqual(run(1), [103, 1])
        assert.deepEqual(run(1), [203, -1])
        assert.deepEqual(run(-1), [203, -1])
        assert.deepEqual(run(0), [203, 2])
        assert.equal(fixed.buffer.byteLength, 65536)
      } else if (label === 'host') {
        assert.equal(run(1), 1)
        assert.equal(fixed.buffer.byteLength, 2 * 65536)
        assert.equal(run(1), -1)
      } else {
        assert.throws(() => run(0), WebAssembly.RuntimeError)
        assert.equal(run(2), 0)
        assert.equal(run(0), -17)
      }
    }
  }
  for (const [body, error] of [
    ['memory.grow', 'missing operand'], ['memory.size 1', 'unsupported memory'],
    ['i32.const 0 memory.grow 1', 'unsupported memory'],
  ]) {
    assert.equal(recover(assemble(`(module (memory 1) (func (export "bad") (result i32) ${body}))`), 'bad'), error)
  }
  const bulkMemory = assemble(`(module
    (import "env" "a" (memory $a 1)) (import "env" "b" (memory $b 1))
    (func (export "edit") (param i32 i32 i32 i32)
      local.get 0 i32.const 1 i32.eq if
        local.get 1 local.get 2 local.get 3 memory.copy $b $a return
      end
      local.get 0 i32.const 2 i32.eq if
        local.get 1 local.get 2 local.get 3 memory.fill $b return
      end
      local.get 1 local.get 2 local.get 3 memory.copy $a $a))`)
  for (const binary of [bulkMemory, compile(recover(bulkMemory, 'edit'))]) {
    const env = {a: new WebAssembly.Memory({initial: 1}), b: new WebAssembly.Memory({initial: 1})}
    const {edit} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env}).exports
    const a = new Uint8Array(env.a.buffer)
    const b = new Uint8Array(env.b.buffer)
    a.set([1, 2, 3, 4, 5, 6])
    edit(0, 1, 0, 5)
    assert.deepEqual([...a.slice(0, 6)], [1, 1, 2, 3, 4, 5])
    edit(0, 0, 1, 5)
    assert.deepEqual([...a.slice(0, 6)], [1, 2, 3, 4, 5, 5])
    edit(1, 4, 1, 3)
    edit(2, 5, 511, 2)
    assert.deepEqual([...b.slice(4, 7)], [2, 255, 255])
    for (const [mode, dst, src, count] of [
      [1, 4, 65535, 2], [1, 65535, 0, 2], [2, 65535, 17, 2],
      [1, 65537, 0, 0], [1, 0, 65537, 0], [2, 65537, 1, 0],
    ]) {
      const before = b.slice()
      assert.throws(() => edit(mode, dst, src, count), WebAssembly.RuntimeError)
      assert.deepEqual(b, before)
    }
    edit(1, 65536, 65536, 0)
    edit(2, 65536, -1, 0)
  }
  for (const [operation, error] of [
    ['i32.const 0 i32.const 0 memory.copy', 'missing operand'],
    ['i32.const 0 i32.const 0 memory.fill', 'missing operand'],
    ['i32.const 0 i32.const 0 i32.const 0 memory.copy 0 1', 'unsupported memory'],
    ['i32.const 0 i32.const 0 i32.const 0 memory.fill 1', 'unsupported memory'],
  ]) {
    const invalid = assemble(`(module (memory 1) (func (export "edit") ${operation}))`)
    assert.equal(recover(invalid, 'edit'), error)
  }
  const bulk64 = assemble(`(module
    (import "env" "wide" (memory $wide i64 1)) (import "env" "small" (memory $small 1))
    (data $seed "abcd")
    (func (export "edit") (param i32)
      local.get 0 i32.eqz if
        i64.const 0 i32.const 0 i32.const 4 memory.init $wide $seed
        i64.const 1 i64.const 0 i64.const 3 memory.copy $wide $wide
        i32.const 3 i64.const 0 i32.const 4 memory.copy $small $wide
        i64.const 5 i32.const 3 i32.const 4 memory.copy $wide $small
        i64.const 7 i32.const 511 i64.const 2 memory.fill $wide
        data.drop $seed return
      end
      local.get 0 i32.const 1 i32.eq if
        i64.const 65535 i32.const 42 i64.const 2 memory.fill $wide return
      end
      local.get 0 i32.const 2 i32.eq if
        i32.const 0 i64.const 4294967296 i32.const 1 memory.copy $small $wide return
      end
      local.get 0 i32.const 3 i32.eq if
        i64.const 65536 i32.const 0 i32.const 0 memory.init $wide $seed return
      end
      i64.const 0 i32.const 0 i32.const 1 memory.init $wide $seed))`)
  for (const binary of [bulk64, compile(recover(bulk64, 'edit'))]) {
    const env = {wide: new WebAssembly.Memory({address: 'i64', initial: 1n}),
      small: new WebAssembly.Memory({initial: 1})}
    const {edit} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env}).exports
    const wide = new Uint8Array(env.wide.buffer)
    const small = new Uint8Array(env.small.buffer)
    edit(0)
    assert.deepEqual([...wide.slice(0, 9)], [97, 97, 98, 99, 0, 97, 97, 255, 255])
    assert.deepEqual([...small.slice(3, 7)], [97, 97, 98, 99])
    edit(3)
    const wideBefore = wide.slice()
    const smallBefore = small.slice()
    for (const mode of [1, 2, 4]) {
      assert.throws(() => edit(mode), WebAssembly.RuntimeError)
      assert.deepEqual(wide, wideBefore)
      assert.deepEqual(small, smallBefore)
    }
  }
  for (const [op, widths] of [
    ['memory.copy $wide $small', [64, 32, 32]], ['memory.copy $small $wide', [32, 64, 32]],
    ['memory.copy $wide $wide', [64, 64, 64]], ['memory.init $wide $seed', [64, 32, 32]],
    ['memory.fill $wide', [64, 32, 64]],
  ]) {
    for (const bad of [0, 1, 2]) {
      const wrongWidths = widths.slice()
      wrongWidths[bad] = widths[bad] === 32 ? 64 : 32
      const args = wrongWidths.map(width => `i${width}.const 0`).join(' ')
      const raw = assemble(`(module (memory $small 1) (memory $wide i64 1) (data $seed "x")
        (func (export "bad") ${args} ${op}))`)
      assert.equal(WebAssembly.validate(raw), false)
      assert.equal(recover(raw, 'bad'), 'invalid')
    }
  }
  const bulkData = assemble(`(module
    (import "env" "heap" (memory 1))
    (data $active (i32.const 0) "A") (data "unused") (data $source "wxyz")
    (func (export "run") (param i32 i32 i32 i32)
      local.get 0 i32.const 1 i32.eq if data.drop $source return end
      local.get 0 i32.const 2 i32.eq if
        local.get 1 local.get 2 local.get 3 memory.init $active return
      end
      local.get 1 local.get 2 local.get 3 memory.init $source))`)
  const recoveredData = recover(bulkData, 'run')
  assert.equal(recoveredData.match(/\(passive-data /g)?.length, 2, recoveredData)
  const restoredData = compile(recoveredData)
  const dataPayload = binary => {
    const [, , start, size] = knownSections(binary).find(([id]) => id === 11)
    return [...binary.subarray(start, start + size)]
  }
  // Recovery keeps every declaration while standalone emission drops the unreachable one.
  const retained = assemble('(module (memory 1) (data (i32.const 0) "A") (data "wxyz"))')
  assert.deepEqual(dataPayload(restoredData), dataPayload(retained))
  for (const binary of [bulkData, restoredData]) {
    const mod = new WebAssembly.Module(binary)
    const heap = new WebAssembly.Memory({initial: 1})
    const instantiate = () => new WebAssembly.Instance(mod, {env: {heap}}).exports.run
    const run = instantiate()
    const bytes = new Uint8Array(heap.buffer)
    assert.equal(bytes[0], 65)
    run(0, 7, 1, 2)
    assert.deepEqual([...bytes.slice(7, 9)], [120, 121])
    for (const args of [[0, 7, 3, 2], [0, 65535, 0, 2], [2, 7, 0, 1]]) {
      assert.throws(() => run(...args), WebAssembly.RuntimeError)
    }
    assert.deepEqual([...bytes.slice(7, 9)], [120, 121])
    assert.equal(bytes[65535], 0)
    run(2, 65536, 0, 0)
    run(1, 0, 0, 0)
    run(1, 0, 0, 0)
    run(0, 65536, 0, 0)
    assert.throws(() => run(0, 7, 1, 0), WebAssembly.RuntimeError)
    assert.throws(() => run(0, 7, 0, 1), WebAssembly.RuntimeError)
    instantiate()(0, 12, 0, 4)
    assert.deepEqual([...bytes.slice(12, 16)], [119, 120, 121, 122])
  }
  const withCount = (count, index) => [...header, ...section(1, [1, 96, 0, 0]),
    ...section(3, [1, 0]), ...exports([['run', 0, 0]]), ...(count ? section(12, count) : []),
    ...section(10, [1, 6, 0, 15, 252, 9, index, 11]), ...section(11, [1, 1, 0])]
  assert.equal(recover(withCount(null, 0), 'run'), 'data index')
  assert.equal(recover(withCount([1], 1), 'run'), 'data index')
  assert.equal(recover(withCount([0], 0), 'run'), 'data error')
  assert.equal(recover(withCount([1, 0], 0), 'run'), 'data error')
  const initialized = assemble(`(module
    (import "env" "heap" (memory 1))
    (memory $local 1 2)
    (data (i32.const 0) "host")
    (data (memory $local) (i32.const 4) "abcd")
    (data "passive")
    (data (memory $local) (i32.const 5) "XY")
    (func (export "swap") (param i32) (result i32)
      i32.const 4 i32.load $local i32.const 4 local.get 0 i32.store $local))`)
  for (const bytes of [initialized, compile(recover(initialized, 'swap'))]) {
    const mod = new WebAssembly.Module(bytes)
    const heap = new WebAssembly.Memory({initial: 1})
    const instantiate = () => new WebAssembly.Instance(mod, {env: {heap}}).exports
    const a = instantiate()
    assert.equal(new TextDecoder().decode(new Uint8Array(heap.buffer, 0, 4)), 'host')
    assert.equal(a.swap(-7), 0x64595861)
    const b = instantiate()
    assert.equal(b.swap(11), 0x64595861)
    assert.equal(a.swap(0), -7)
  }
  for (const width of ['i32', 'i64']) {
    const memory = width === 'i64' ? 'i64 1' : '1'
    const raw = assemble(`(module
      (import "env" "base" (global $base ${width}))
      (memory (export "heap") ${memory})
      (global $next ${width} (${width}.add (global.get $base) (${width}.const 1)))
      (data (global.get $base) "ab")
      (data (offset (${width}.sub (${width}.mul (global.get $next) (${width}.const 2)) (${width}.const 1))) "X"))`)
    assert.ok(WebAssembly.validate(raw))
    for (const bytes of [raw, compile(recover(raw, 'heap')), compile(fixture.recoverAll(raw))]) {
      const module = new WebAssembly.Module(bytes)
      const place = n => {
        const base = width === 'i64' ? BigInt(n) : n
        const {heap} = new WebAssembly.Instance(module, {env: {base}}).exports
        return [...new Uint8Array(heap.buffer, 0, 6)]
      }
      assert.deepEqual(place(0), [97, 88, 0, 0, 0, 0])
      assert.deepEqual(place(2), [0, 0, 97, 98, 0, 88])
      assert.throws(() => place(32768), WebAssembly.RuntimeError)
    }
    const other = width === 'i64' ? 'i32' : 'i64'
    const mixed = assemble(`(module (memory (export "heap") ${memory})
      (data (offset ${width}.const 0 ${width}.const 1 ${other}.add) "bad"))`)
    assert.equal(WebAssembly.validate(mixed), false)
    assert.equal(recover(mixed, 'heap'), 'data error')
    for (const type of [`(mut ${width})`, other]) {
      const bad = assemble(`(module (import "env" "base" (global $base ${type}))
        (memory (export "heap") ${memory}) (data (global.get $base) "bad"))`)
      assert.equal(WebAssembly.validate(bad), false)
      assert.equal(recover(bad, 'heap'), 'data error')
    }
  }
  const wideData = assemble(`(module (import "env" "wide" (memory $wide i64 1))
    (memory $small 1)
    (data (i64.const 4) "abcd")
    (data (memory $small) (i32.const 0) "small")
    (data (memory $wide) (i64.const 5) "XY")
    (func (export "value") (result i32) i32.const 0 i32.load8_u $small))`)
  for (const binary of [wideData, compile(recover(wideData, 'value'))]) {
    const wide = new WebAssembly.Memory({address: 'i64', initial: 1n})
    const {value} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {wide}}).exports
    assert.equal(value(), 's'.charCodeAt(0))
    assert.equal(new TextDecoder().decode(new Uint8Array(wide.buffer, 4, 4)), 'aXYd')
  }
  for (const offset of ['65536', '65537', '4294967296', '-9223372036854775808', '-1']) {
    const raw = assemble(`(module (memory 0) (memory $wide i64 1) (data (memory $wide) (i64.const ${offset}) "")
      (func (export "value") (result i32) i32.const 42))`)
    const source = recover(raw, 'value')
    assert.ok(source.includes(`(data d0 wide (i64/literal "${offset}") [])`), source)
    for (const binary of [raw, compile(source)]) {
      const run = () => new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.value()
      if (offset === '65536') assert.equal(run(), 42)
      else assert.throws(run, WebAssembly.RuntimeError)
    }
  }
  for (const [memory, width] of [['i64 1', 'i32'], ['1', 'i64']]) {
    const raw = assemble(`(module (memory ${memory}) (data (${width}.const 0) "bad")
      (func (export "value") (result i32) i32.const 0))`)
    assert.equal(recover(raw, 'value'), 'data error')
  }
  const atBoundary = offset => assemble(`(module (memory 1) (data (i32.const ${offset}) "")
    (func (export "value") (result i32) i32.const 42))`)
  for (const offset of [65536, 65537, -1]) {
    const bytes = atBoundary(offset)
    for (const binary of [bytes, compile(recover(bytes, 'value'))]) {
      const run = () => new WebAssembly.Instance(new WebAssembly.Module(binary)).exports.value()
      if (offset === 65536) assert.equal(run(), 42)
      else assert.throws(run, WebAssembly.RuntimeError)
    }
  }
  const shell = assemble('(module (memory 1) (func (export "value") (result i32) i32.const 0))')
  for (const payload of [
    [1, 0, 65, 0, 11, 2, 255], [1, 0, 65, 0, 1, 0], [1, 3, 0],
    [1, 1, 2, 255], [1, 2, 128], [1, 1, 0, 42],
  ]) assert.equal(recover([...shell, ...section(11, payload)], 'value'), 'data error')
  const indexed = Uint8Array.from([...header,
    ...section(1, [2, 96, 0, 1, 127, 96, 1, 127, 1, 127]), ...section(3, [1, 1]),
    ...exports([['pick', 0, 0]]), ...section(10, [1, 12, 0, 32, 0, 4, 0, 65, 9, 5, 65, 7, 11, 11])])
  for (const binary of [indexed, compile(recover(indexed, 'pick'))]) {
    const {pick} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
    assert.equal(pick(-2), 9)
    assert.equal(pick(0), 7)
  }
  const paired = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "two") (param i32) (result i32 i32)
      local.get 0 call $visit i32.const -17 call $visit)
    (func (export "early") (param i32) (result i32 i32)
      i32.const 10 local.get 0 i32.div_s
      i32.const 7 call $visit i32.const -3 call $visit return unreachable)
    (func (export "branch") (param i32) (result i32 i32)
      i32.const 11 i32.const 22 local.get 0 br_if 0 i32.add i32.const 33)
    (func (export "nested") (param i32) (result i32 i32)
      local.get 0 if i32.const 2 i32.const 3 return end i32.const 5 i32.const 7))`)
  for (const [label, cases] of [
    ['two', [[4, [4, -17], [4, -17]]]],
    ['early', [[2, [7, -3], [7, -3]], [0, null, []]]],
    ['branch', [[0, [33, 33], []], [-1, [11, 22], []]]],
    ['nested', [[0, [5, 7], []], [1, [2, 3], []]]],
  ]) {
    const source = recover(paired, label)
    assert.match(source, /\(import std\/pair\)/)
    for (const binary of [paired, compile(source)]) {
      const calls = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {visit(n) { calls.push(n); return n }},
      }).exports
      for (const [arg, expected, trace] of cases) {
        calls.length = 0
        if (expected === null) assert.throws(() => api[label](arg), WebAssembly.RuntimeError)
        else assert.deepEqual(api[label](arg), expected)
        assert.deepEqual(calls, trace)
      }
    }
  }
  for (const [body, error] of [
    ['f64.const 0 i32.const 1 loop (param f64 i32) drop drop f32.const 1 i32.const 0 br 0 end', 'invalid'],
    ['f64.const 0 i32.const 1 loop (param f64 i32) drop i64.const 1 i32.const 0 br_if 0 drop drop end', 'invalid'],
    ['f64.const 0 i32.const 1 loop (param f64 i32) drop br 0 end', 'invalid'],
    ['f64.const 0 i32.const 1 loop (param f64 i32) drop drop br 0 end', 'missing operand'],
    [`i32.const 0 f64.const 1 i32.const 2 loop (param i32 f64 i32)
       drop drop drop
       i32.const 0 f32.const 1 i32.const 2 loop (param i32 f32 i32)
         i32.const 0 br_table 1 0
       end
     end`, 'branch type mismatch'],
  ]) {
    const bad = assemble(`(module (func (export "bad") ${body}))`)
    assert.equal(recover(bad, 'bad'), error, body)
  }
  const choices = assemble(`(module
    (func (export "pick") (param i32) (result i32)
      i32.const 42 i32.const 7 local.get 0 i32.const 0 i32.ne select)
    (func (export "other") (param i32) (result i32)
      i32.const 42 i32.const 7 local.get 0 i32.const 1 i32.ne select (result i32))
    (func (export "save") (param i32) (result i32) (local i32)
      i32.const 35 local.tee 1
      local.get 0 if i32.const 7 local.set 1 end
      local.get 1 i32.add)
    (func (export "prior") (param i32) (result i32) (local i32)
      local.get 1 i32.const 35 local.set 1
      block local.get 0 br_if 0 i32.const 7 local.set 1 end
      local.get 1 i32.add))`)
  for (const [label, expected] of [
    ['pick', [7, 42, 42]],
    ['other', [42, 7, 42]],
    ['save', [70, 42, 42]],
    ['prior', [7, 35, 35]],
  ]) {
    const first = compile(recover(choices, label))
    const second = compile(recover(first, label))
    const third = compile(recover(second, label))
    if (label === 'pick' || label === 'save') assert.deepEqual(third, second, label)
    for (const binary of [choices, first, second, third]) {
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      assert.deepEqual([0, 1, -1].map(n => api[label](n)), expected, label)
    }
  }
  const localScopes = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "lexical") (param $n i32) (result i32) (local $scratch i32)
      block (result i32)
        local.get $n local.tee $scratch call $visit
        block (result i32) local.get $scratch end i32.add
      end)
    (func (export "sibling") (param $n i32) (result i32) (local $scratch i32)
      local.get $n if (result i32)
        i32.const 42 local.tee $scratch
      else local.get $scratch end)
    (func (export "escape") (param $n i32) (result i32) (local $scratch i32)
      block i32.const 7 local.set $scratch local.get $n br_if 0 i32.const 8 call $visit drop end
      local.get $scratch)
    (func (export "carry") (param $n i32) (result i32) (local $scratch i32)
      i32.const 3 loop $again (param i32) (result i32)
        local.get $n call $visit i32.const 1 i32.add local.set $n
        i32.const 1 i32.sub local.tee $scratch local.get $scratch br_if $again
        drop local.get $n
      end)
    (func (export "reentry") (param $n i32) (result i32) (local $scratch i32)
      local.get $n loop $again (param i32) (result i32)
        local.set $scratch local.get $scratch call $visit
        local.get $scratch i32.const 1 i32.sub
        local.get $scratch i32.const 0 i32.gt_s br_if $again drop
      end))`)
  for (const [label, mutable, cases] of [
    ['lexical', false, [[3, 6, [3]], [-2, -4, [-2]]]],
    ['sibling', true, [[1, 42, []], [0, 0, []]]],
    ['escape', true, [[1, 7, []], [0, 7, [8]]]],
    ['carry', false, [[4, 7, [4, 5, 6]], [0, 3, [0, 1, 2]]]],
    ['reentry', false, [[3, 0, [3, 2, 1, 0]], [0, 0, [0]]]],
  ]) {
    const source = recover(localScopes, label)
    assert.match(source, /\(scratch /)
    assert.equal(source.includes('(scratch (array/literal i32/T 0))'), mutable, source)
    const rebuilt = compile(source)
    for (const binary of [localScopes, rebuilt, compile(fixture.recoverAll(rebuilt))]) {
      const calls = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {visit(n) { calls.push(n); return n }},
      }).exports
      for (const [arg, expected, trace] of cases) {
        calls.length = 0
        assert.equal(api[label](arg), expected, label)
        assert.deepEqual(calls, trace, label)
      }
    }
  }
  const loopInputs = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "accumulate") (param i32) (result f64) (local $n i32)
      f64.const 0.5 local.get 0
      loop $again (param f64 i32) (result f64)
        call $visit local.set $n
        local.get $n f64.convert_i32_s f64.add
        local.get $n i32.const 1 i32.sub local.tee $n
        local.get $n br_if $again drop
      end)
    (func (export "swapWide") (param i32) (result i64)
      (local $a i64) (local $b i64) (local $n i32)
      i64.const 9007199254740993 local.get 0 i64.const 2
      loop $again (param i64 i32 i64) (result i64)
        local.set $b local.set $n local.set $a
        local.get $b local.get $n i32.const 1 i32.sub local.get $a
        local.get $n br_if $again
        drop drop
      end)
    (func (export "floatDispatch") (param i32) (result f32) (local $n i32)
      block $done (result f32 i32)
        f32.const 0 local.get 0
        loop $again (param f32 i32) (result f32 i32)
          local.set $n f32.const 0.25 f32.add
          local.get $n i32.const 1 i32.sub local.tee $n
          local.get $n i32.eqz br_table $again $done
        end
      end drop)
    (func (export "swap") (param $steps i32) (result i32) (local $a i32) (local $b i32)
      i32.const 100 i32.const 2 call $visit i32.const 9 call $visit
      loop $again (param i32 i32) (result i32)
        local.set $b local.tee $a call $visit drop
        local.get $b local.get $a
        local.get $steps local.get $steps i32.const 1 i32.sub local.set $steps
        br_if $again
        i32.sub
      end
      i32.add)
    (func (export "repeat") (param i32) (result i32)
      local.get 0 loop $again (param i32) (result i32)
        call $visit i32.const 1 i32.sub local.tee 0
        if
          local.get 0 br $again
        end
        i32.const 37
      end)
    (func (export "dispatch") (param i32) (result i32)
      block $done (result i32)
        local.get 0 loop $again (param i32) (result i32)
          call $visit i32.const 1 i32.sub local.tee 0
          local.get 0 i32.eqz br_table $again $done
        end
      end)
    (func (export "discard") (param i32) (result i32)
      i32.const 42 local.get 0 loop $again (param i32)
        call $visit i32.const 1 i32.sub local.tee 0
        local.get 0 br_if $again drop
      end)
    (func (export "sum") (result i32)
      i32.const 10 i32.const 20 i32.const 30 loop (param i32 i32 i32) (result i32)
        i32.add i32.add
      end))`)
  for (const [label, cases] of [
    ['accumulate', [[[1], 1.5, [1]], [[3], 6.5, [3, 2, 1]]]],
    ['swapWide', [[[0], 2n, []], [[1], 9007199254740993n, []], [[2], 2n, []]]],
    ['floatDispatch', [[[1], 0.25, []], [[5], 1.25, []]]],
    ['swap', [[[0], 107, [2, 9, 2]], [[1], 93, [2, 9, 2, 9]], [[2], 107, [2, 9, 2, 9, 2]]]],
    ['repeat', [[[3], 37, [3, 2, 1]]]],
    ['dispatch', [[[4], 0, [4, 3, 2, 1]]]],
    ['discard', [[[3], 42, [3, 2, 1]]]],
    ['sum', [[[], 60, []]]],
  ]) {
    for (const binary of [loopInputs, compile(recover(loopInputs, label))]) {
      const trace = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {visit(n) { assert.ok(trace.length < 10); trace.push(n); return n }},
      }).exports
      for (const [args, expected, calls] of cases) {
        trace.length = 0
        assert.equal(api[label](...args), expected)
        assert.deepEqual(trace, calls)
      }
    }
  }
  for (const [args, error] of [
    ['f32.const 1 i32.const 2', 'invalid'],
    ['f64.const 1 i64.const 2', 'invalid'],
    ['i32.const 2', 'missing operand'],
  ]) {
    const bad = assemble(`(module (func (export "bad")
      ${args} block (param f64 i32) drop drop end))`)
    assert.equal(recover(bad, 'bad'), error)
  }
  const blockInputs = assemble(`(module
    (import "env" "observe" (func $observe (param i32) (result i32)))
    (func (export "mixedInputs") (param i32) (result f64)
      f64.const 100
      i32.const 13 call $observe f64.convert_i32_s
      i32.const 5 call $observe local.get 0 call $observe
      if (param f64 i32) (result f64)
        block (param f64 i32) (result f64) f64.convert_i32_s f64.sub end
      else
        f64.convert_i32_s f64.mul
      end
      f64.add)
    (func (export "blockInputs") (param i32 i32) (result i32)
      i32.const 100
      local.get 0 call $observe local.get 1 call $observe
      block (param i32 i32) (result i32) i32.sub end
      i32.add)
    (func (export "choose") (param i32 i32 i32) (result i32)
      local.get 0 call $observe local.get 1 call $observe local.get 2 call $observe
      if (param i32 i32) (result i32)
        block (param i32 i32) (result i32) i32.sub br 1 end
      else
        i32.mul
      end)
    (func (export "implicit") (param i32 i32) (result i32)
      local.get 0 call $observe local.get 1 call $observe
      if (param i32) (result i32) i32.const 7 i32.add end)
    (func (export "consume") (param i32 i32) (result i32)
      i32.const 42 local.get 0 local.get 1
      if (param i32) call $observe drop else drop end))`)
  for (const [label, cases] of [
    ['mixedInputs', [[[1], 108, [13, 5, 1]], [[0], 165, [13, 5, 0]]]],
    ['blockInputs', [[[13, 5], 108, [13, 5]]]],
    ['choose', [[[13, 5, -1], 8, [13, 5, -1]], [[13, 5, 0], 65, [13, 5, 0]]]],
    ['implicit', [[[13, 0], 13, [13, 0]], [[13, 1], 20, [13, 1]]]],
    ['consume', [[[13, 0], 42, []], [[13, 1], 42, [13]]]],
  ]) {
    for (const binary of [blockInputs, compile(recover(blockInputs, label))]) {
      const trace = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {observe(n) { trace.push(n); return n }},
      }).exports
      for (const [args, expected, calls] of cases) {
        trace.length = 0
        assert.equal(api[label](...args), expected)
        assert.deepEqual(trace, calls)
      }
    }
  }
  const pairBlocks = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "blockPair") (param i32) (result i32)
      i32.const 100
      block $out (result i32 i32)
        i32.const 11 call $visit i32.const 4 call $visit
        local.get 0 br_if $out
        i32.const 2 call $visit i32.mul
      end
      i32.sub i32.add)
    (func (export "choosePair") (param i32) (result i32 i32)
      i32.const 3 i32.const 5 local.get 0
      if (param i32 i32) (result i32 i32) i32.add i32.const 9 end)
    (func (export "loopPair") (param i32) (result i32 i32)
      local.get 0 loop (param i32) (result i32 i32)
        call $visit i32.const 1 i32.sub local.tee 0 local.get 0 br_if 0
        i32.const 42
      end)
    (func (export "tablePair") (param i32) (result i32 i32)
      block $outer (result i32 i32)
        block $inner (result i32 i32)
          i32.const 11 i32.const 4 local.get 0 br_table $inner $outer
        end
        i32.const 2 i32.mul
      end))`)
  for (const [label, cases] of [
    ['blockPair', [[0, 103, [11, 4, 2]], [1, 107, [11, 4]]]],
    ['choosePair', [[0, [3, 5], []], [1, [8, 9], []]]],
    ['loopPair', [[4, [0, 42], [4, 3, 2, 1]]]],
    ['tablePair', [[0, [11, 8], []], [-1, [11, 4], []]]],
  ]) {
    for (const binary of [pairBlocks, compile(recover(pairBlocks, label))]) {
      const trace = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {visit(n) { trace.push(n); return n }},
      }).exports
      for (const [arg, expected, calls] of cases) {
        trace.length = 0
        assert.deepEqual(api[label](arg), expected)
        assert.deepEqual(trace, calls)
      }
    }
  }
  // Inline type index 0 names the exported function's signature.
  const indexedBody = (params, ops, results = [127]) => {
    const sig = section(1, [1, 96, params.length, ...params, results.length, ...results])
    return [...header, ...sig, ...section(3, [1, 0]), ...exports([['f', 0, 0]]),
      ...section(10, [1, ops.length + 2, 0, ...ops, 11])]
  }
  assert.equal(recover(indexedBody([127, 127], [65, 3, 2, 0, 107, 11]), 'f'), 'missing operand')
  assert.equal(recover(indexedBody([127, 127], [65, 3, 65, 2, 65, 1, 4, 0, 107, 11]), 'f'), 'wrong result count')
  assert.equal(recover(indexedBody([], [65, 7, 2, 0, 65, 3, 11], [127, 127]), 'f'), 'wrong result count')
  assert.equal(recover(indexedBody([], [2, 0, 65, 3, 12, 0, 11], [127, 127]), 'f'), 'missing operand')
  // The loop takes two values on a backedge and returns one on fallthrough.
  assert.equal(recover(indexedBody([127, 127], [65, 1, 65, 2, 3, 0, 26, 12, 0, 11]), 'f'), 'missing operand')
  assert.equal(recover(indexedBody([127, 127], [65, 1, 65, 2, 3, 0, 65, 0, 14, 1, 0, 1, 11]), 'f'), 'branch type mismatch')
  const tables = assemble(`(module
    (import "env" "observe" (func $observe (param i32) (result i32)))
    (func (export "dispatch") (param i32) (result i32)
      block $outer (result i32)
        block $inner (result i32)
          i32.const 7 call $observe
          local.get 0 call $observe
          br_table $inner $outer $inner 2
        end
        i32.const 10 i32.add
      end
      i32.const 20 i32.add)
    (func (export "emptyTable") (param i32) (result i32)
      i32.const 7 local.get 0 call $observe br_table 0)
    (func (export "cycle") (param i32)
      block $done
        loop $again
          local.get 0 call $observe drop
          local.get 0 i32.const 1 i32.sub local.tee 0 i32.eqz
          br_table $again $done
        end
      end))`)
  for (const label of ['dispatch', 'emptyTable', 'cycle']) {
    const rebuilt = compile(recover(tables, label))
    if (label === 'dispatch') assert.match(execFileSync('wasm-tools', ['print'], {input: rebuilt, encoding: 'utf8'}), /\bbr_table\b/)
    for (const binary of [tables, rebuilt]) {
      const trace = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {observe(n) { assert.ok(trace.length < 8); trace.push(n); return n }},
      }).exports
      if (label === 'cycle') {
        assert.equal(api.cycle(3), undefined)
        assert.deepEqual(trace, [3, 2, 1])
      } else {
        for (const [selector, expected] of [[0, 37], [1, 27], [2, 37], [3, 7], [-1, 7], [-2147483648, 7]]) {
          trace.length = 0
          assert.equal(api[label](selector), label === 'dispatch' ? expected : 7)
          assert.deepEqual(trace, label === 'dispatch' ? [7, selector] : [selector])
        }
      }
    }
  }
  const branching = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "repeat") (param i32) (result i32)
      block $done (result i32)
        loop $again
          local.get 0 call $visit local.get 0 i32.eqz br_if $done
          drop
          local.get 0 i32.const 1 i32.sub local.set 0
          br $again
        end unreachable
      end)
    (func (export "branchValue") (param i32) (result i32)
      block $out (result i32)
        i32.const 5 call $visit
        local.get 0 br_if $out
        i32.const 2 i32.mul
      end)
    (func (export "fromIf") (param i32) (result i32)
      local.get 0 if $arm (result i32)
        i32.const 9 br $arm
      else
        i32.const 13 br 1
      end
      i32.const 1 i32.add)
    (func (export "root") (param i32) (result i32)
      i32.const 11 local.get 0 br_if 0 i32.const 2 i32.mul)
    (func (export "countdown") (param i32) (result i32)
      loop $again (result i32)
        block
          local.get 0 call $visit drop
          local.get 0 i32.const 1 i32.sub local.tee 0 br_if $again
          br 0 unreachable
        end
        i32.const 9
      end)
    (func (export "countLoop") (param i32) (result i32)
      loop $again (result i32) local.get 0 br_if $again i32.const 9 end))`)
  for (const [label, cases] of [
    ['repeat', [[4, 0, [4, 3, 2, 1, 0]]]],
    ['branchValue', [[1, 5, [5]], [0, 10, [5]]]],
    ['fromIf', [[1, 10, []], [0, 13, []]]],
    ['root', [[0, 22, []], [1, 11, []]]],
    ['countLoop', [[0, 9, []]]],
    ['countdown', [[3, 9, [3, 2, 1]]]],
  ]) {
    for (const binary of [branching, compile(recover(branching, label))]) {
      const trace = []
      const api = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {visit(n) { assert.ok(trace.length < 10); trace.push(n); return n }},
      }).exports
      for (const [arg, expected, calls] of cases) {
        trace.length = 0
        assert.equal(api[label](arg), expected)
        assert.deepEqual(trace, calls)
      }
    }
  }
  const scopes = assemble(`(module
    (import "env" "visit" (func $visit (param i32) (result i32)))
    (func (export "run") (param i32) (result i32)
      local.get 0
      block (result i32)
        loop (result i32)
          local.get 0 call $visit
          if (result i32)
            i32.const 8 local.tee 0
          else
            i32.const 17 return
          end
        end
      end
      i32.add local.get 0 i32.add))`)
  for (const binary of [scopes, compile(recover(scopes, 'run'))]) {
    const calls = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      env: {visit(n) { calls.push(n); return n }},
    }).exports
    assert.equal(run(2), 18)
    assert.equal(run(0), 17)
    assert.deepEqual(calls, [2, 0])
  }
  const voidBranches = assemble(`(module
    (type $void (func))
    (import "env" "effect" (func $effect (param i32)))
    (import "env" "cell" (global $cell (mut i32)))
    (func (export "run") (param i32) (result i32)
      global.get $cell
      local.get 0
      if (type $void)
        i32.const 7 global.set $cell
        i32.const 1 call $effect
      end
      local.get 0
      if
        i32.const 2 call $effect
      else
        i32.const 3 call $effect
      end
      global.get $cell i32.sub)
    (func (export "early") (param i32)
      local.get 0 if return end
      i32.const 9 call $effect)
    (func (export "trapIf") (param i32)
      local.get 0 if unreachable end))`)
  for (const label of ['run', 'early', 'trapIf']) {
    for (const binary of [voidBranches, compile(recover(voidBranches, label))]) {
      const cell = new WebAssembly.Global({value: 'i32', mutable: true}, 23)
      const trace = []
      const exports = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {cell, effect: n => trace.push(n)},
      }).exports
      if (label === 'run') {
        assert.equal(exports.run(0), 0)
        assert.equal(exports.run(-1), 16)
        assert.deepEqual(trace, [3, 1, 2])
        assert.equal(cell.value, 7)
      } else if (label === 'early') {
        assert.equal(exports.early(1), undefined)
        assert.deepEqual(trace, [])
        assert.equal(exports.early(0), undefined)
        assert.deepEqual(trace, [9])
      } else {
        assert.equal(exports.trapIf(0), undefined)
        assert.throws(() => exports.trapIf(1), WebAssembly.RuntimeError)
      }
    }
  }
  const conditional = assemble(`(module
    (import "env" "observe" (func $observe (param i32) (result i32)))
    (func (export "choose") (param i32 i32) (result i32)
      local.get 1
      local.get 0 call $observe
      if (result i32)
        i32.const 3 local.set 1
        local.get 1 call $observe
      else
        local.get 1
        if (result i32)
          i32.const 10 local.get 1 i32.div_s call $observe
        else
          unreachable
        end
      end
      i32.add local.get 1 i32.sub)
    (func (export "early") (param i32) (result i32)
      local.get 0
      if (result i32)
        i32.const 9 return_call $observe
      else
        i32.const 7
      end
      i32.const 1 i32.add))`)
  for (const [label, cases] of [
    ['choose', [[[0, 2], 5, [0, 5]], [[-1, 9], 9, [-1, 3]], [[0, 0], null, [0]]]],
    ['early', [[[1], 9, [9]], [[0], 8, []]]],
  ]) {
    for (const binary of [conditional, compile(recover(conditional, label))]) {
      const trace = []
      const instance = new WebAssembly.Instance(new WebAssembly.Module(binary), {
        env: {observe(n) { trace.push(n); return n }},
      })
      for (const [args, result, calls] of cases) {
        trace.length = 0
        const run = () => instance.exports[label](...args)
        if (result === null) assert.throws(run, WebAssembly.RuntimeError)
        else assert.equal(run(), result)
        assert.deepEqual(trace, calls)
      }
    }
  }
  for (const [instructions, result, diagnostic] of [
    ['f32.const 0 i64.reinterpret_f64', 'i64', 'invalid'],
    ['f64.const 0 i32.reinterpret_f32', 'i32', 'invalid'],
    ['i32.const 0 i32.reinterpret_f32', 'i32', 'invalid'],
    ['f32.const 0 i32.const 1 i32.add', 'i32', 'invalid'],
    ['i64.reinterpret_f64', 'i64', 'missing operand'],
  ]) {
    const bytes = assemble(`(module (func (export "bad") (result ${result}) ${instructions}))`)
    assert.equal(recover(bytes, 'bad'), diagnostic, instructions)
  }
  for (const [body, diagnostic] of [
    ['f64.const 1 call $id', 'invalid'],
    ['f32.const 1 return_call $id', 'signature'],
  ]) {
    const bytes = assemble(`(module (func $id (param f32) (result f32) local.get 0)
      (func (export "bad") (result f64) ${body}))`)
    assert.equal(recover(bytes, 'bad'), diagnostic, body)
  }
  for (const [target, other] of [['f32', 'f64'], ['f64', 'f32']]) {
    for (const imported of [false, true]) {
      for (const [mutable, operand, expected] of [
        [true, other, 'invalid'], [true, 'i32', 'invalid'], [false, target, 'immutable global'],
      ]) {
        const type = mutable ? `(mut ${target})` : target
        const global = imported ? `(import "host" "cell" (global ${type}))`
          : `(global ${type} (${target}.const 0))`
        const invalid = assemble(`(module ${global} (func (export "bad") ${operand}.const 0 global.set 0))`)
        assert.equal(recover(invalid, 'bad'), expected)
      }
    }
  }
  for (const [target, other] of [['f32', 'f64'], ['f64', 'f32']]) {
    for (const [seed, index, expected] of [
      [`(global (mut ${target}) (${target}.const 0))`, 0, 'mutable global'],
      [`(import "h" "v" (global (mut ${target})))`, 0, 'mutable global'],
      [`(global ${other} (${other}.const 0))`, 0, 'unsupported global type'],
      [`(import "h" "v" (global ${other}))`, 0, 'unsupported global type'],
      ['', 0, 'unknown global'], ['', 1, 'unknown global'],
    ]) {
      const bytes = assemble(`(module ${seed} (global $copy ${target} (global.get ${index}))
        (func (export "bad") (result ${target}) global.get $copy))`)
      assert.equal(recover(bytes, 'bad'), expected)
    }
  }
  const helpers = assemble(`(module
    (import "env" "low" (global i32))
    (import "env" "tick" (func $tick (param i32) (result i32)))
    (import "env" "high" (global i32))
    (func $shared (param i32) (result i32) local.get 0 call $tick global.get 0 i32.add)
    (func (export "main") (param i32) (result i32)
      local.get 0 call $shared local.get 0 call $later i32.sub)
    (func $later (param i32) (result i32) local.get 0 global.get 1 i32.add return_call $shared)
    (func (result f64) f64.const 0))`)
  const helperSource = recover(helpers, 'main')
  assert.equal((helperSource.match(/\(fn\/private /g) ?? []).length, 3)
  for (const binary of [helpers, compile(helperSource)]) {
    const trace = []
    const {main} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
      low: 7, high: 9, tick(n) { trace.push(n); return Math.imul(n, 3) },
    }}).exports
    assert.equal(main(5), -27)
    assert.deepEqual(trace, [5, 14])
  }
  const pairCalls = assemble(`(module
    (import "host" "split" (func $split (param i32) (result i32 i32)))
    (func $local (param i32) (result i32 i32) local.get 0 call $split)
    (func (export "consume") (param i32) (result i32)
      (local i32) i32.const 100 local.get 0 call $local
      local.set 1 i32.sub local.get 1 i32.add
      i32.const 5 call $split drop drop))`)
  const pairSource = recover(pairCalls, 'consume')
  assert.equal((pairSource.match(/\(import std\/pair\)/g) ?? []).length, 1)
  for (const binary of [pairCalls, compile(pairSource)]) {
    const trace = []
    const {consume} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {
      split(n) { trace.push(n); return [n + 7, n * 2] },
    }}).exports
    assert.equal(consume(3), 96)
    assert.deepEqual(trace, [3, 5])
  }
  // A branch-free control expression can exit before producing the pair its caller destructures.
  const early = assemble(`(module
    (func $answer (result i32) i32.const 40)
    (func (export "exit") (result i32)
      block (result i32 i64) call $answer i32.const 2 i32.add return end drop)
    (func (export "failed") (result i32)
      loop (result i32 i64) unreachable end drop)
    (func (export "null") (result i32)
      block (result i32 i64) ref.null func ref.as_non_null drop i32.const 7 i64.const 0 end drop)
    (func (export "both") (param i32) (result i32)
      local.get 0 if (result i32 i64 f32) i32.const 41 return else return_call $answer end drop drop)
    (func (export "mixed") (param i32) (result i32)
      local.get 0 if (result i32 i64) i32.const 42 i64.const 0 else i32.const 40 return end drop))`)
  for (const bytes of [early, compile(fixture.recoverAll(early))]) {
    const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
    assert.equal(api.exit(), 42)
    assert.throws(api.failed, WebAssembly.RuntimeError)
    assert.throws(api.null, WebAssembly.RuntimeError)
    assert.equal(api.both(1), 41)
    assert.equal(api.both(0), 40)
    assert.equal(api.mixed(1), 42)
    assert.equal(api.mixed(0), 40)
  }
  const pairTail = assemble(`(module
    (import "host" "bounce" (func $bounce (param i32) (result i32 i32)))
    (func $local (param i32) (result i32 i32) local.get 0 return_call $bounce)
    (func (export "run") (param i32) (result i32 i32)
      local.get 0 if
        local.get 0 i32.const 1 i32.sub return_call $local
      end
      i32.const -7 i32.const 19))`)
  const bounce = new WebAssembly.Module(assemble(`(module
    (type $step (func (param i32) (result i32 i32)))
    (table (export "targets") 1 funcref)
    (func (export "bounce") (type $step)
      local.get 0 i32.const 0 return_call_indirect (type $step)))`))
  for (const binary of [pairTail, compile(recover(pairTail, 'run'))]) {
    const host = new WebAssembly.Instance(bounce).exports
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host}).exports
    host.targets.set(0, run)
    assert.deepEqual(run(60_000), [-7, 19])
  }
  const identity = compile(`(import std/pair)
    (fn keep [(p (pair/T i32/T i32/T))] (pair/T i32/T i32/T) (return p))
    (export/values "fields" keep)
    (fn make [] (pair/T i32/T i32/T) (pair/make 17 23))`)
  const {keep, fields, make} = new WebAssembly.Instance(new WebAssembly.Module(identity)).exports
  const originalPair = make()
  assert.equal(keep(originalPair), originalPair)
  assert.deepEqual(fields(originalPair), [17, 23])
  // A host returning a single pair needs conversion even in native tail position.
  const boxed = compile(`(import std/pair)
    (type/alias Parts (pair/T i32/T i32/T))
    (import/fn echo "host" "echo" [Parts] Parts)
    (fn make [] Parts (pair/make 40 2))
    (fn forward [(p Parts)] Parts (echo p))
    (export/values "unpack" forward)`)
  const hostPair = new WebAssembly.Instance(new WebAssembly.Module(boxed), {host: {echo: p => p}}).exports
  const shared = hostPair.make()
  assert.equal(hostPair.forward(shared), shared)
  assert.deepEqual(hostPair.unpack(shared), [40, 2])
  const mixedLocals = assemble(`(module
    (import "test" "see" (func $see (param i32 i64) (result i32)))
    (func (export "run") (param i32) (result i32)
      (local i32 i64 i64 i32)
      i32.const 9 local.set 4
      local.get 4 local.get 2 call $see drop
      i64.const 0x123456789abcdef0 local.tee 3 local.set 2
      local.get 0 if
        i64.const -17 local.set 2
        i32.const 5 local.set 1
      end
      local.get 1 local.get 2 call $see drop
      local.get 4 local.get 3 call $see))`)
  for (const binary of [mixedLocals, compile(recover(mixedLocals, 'run'))]) {
    const trace = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      test: {see(i, n) { trace.push([i, n]); return i }},
    }).exports
    for (const branch of [1, 0]) {
      assert.equal(run(branch), 9)
      assert.deepEqual(trace.splice(0), [[9, 0n], branch ? [5, -17n] : [0, 0x123456789abcdef0n],
        [9, 0x123456789abcdef0n]])
    }
  }
  const mixedCall = assemble(`(module
    (import "env" "heap" (memory 1))
    (import "env" "observe" (func $observe (param i32 i64) (result i32)))
    (func $store (param i32 i64) (result i32)
      local.get 0 local.get 1 i64.store
      local.get 1 i32.wrap_i64)
    (func (export "run") (param i64 i32) (result i32)
      local.get 1 local.get 0 call $store
      local.get 1 if i64.const -1 local.set 0 end
      local.get 0 local.tee 0 return_call $observe))`)
  for (const binary of [mixedCall, compile(recover(mixedCall, 'run'))]) {
    const heap = new WebAssembly.Memory({initial: 1})
    const calls = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      env: {heap, observe(low, wide) { calls.push([low, wide]); return low }},
    }).exports
    for (const offset of [0, 8]) {
      const value = 0x123456789abcdeffn
      assert.equal(run(value, offset), Number(BigInt.asIntN(32, value)))
      assert.equal(new DataView(heap.buffer).getBigInt64(offset, true), value)
      assert.deepEqual(calls.pop(), [Number(BigInt.asIntN(32, value)), offset ? -1n : value])
    }
  }
  for (const body of ['local.get 0 local.get 1 call $f',
    'local.get 1 local.set 0 i32.const 0', 'local.get 0 local.tee 1 drop i32.const 0']) {
    const bad = assemble(`(module (func $f (param i32 i64) (result i32) i32.const 0)
      (func (export "run") (param i64 i32) (result i32) ${body}))`)
    assert.equal(recover(bad, 'run'), 'invalid')
  }
  for (const [op, spelling, widen] of [
    ['extend_i32_s', 'from-i32', x => BigInt(x)],
    ['extend_i32_u', 'from-i32-unsigned', x => BigInt(x >>> 0)],
  ]) {
    const raw = assemble(`(module (func (export "twice") (param i32) (result i64)
      local.get 0 i64.${op} i64.const 2 i64.mul))`)
    const source = recover(raw, 'twice')
    assert.ok(source.includes(`(i64/${spelling} p0)`), source)
    for (const binary of [raw, compile(source)]) {
      const {twice} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      for (const x of [0, -1, -10000, 10000, -2147483648, 2147483647]) {
        assert.equal(twice(x), 2n * widen(x))
      }
    }
    for (const [operand, error] of [['i64.const 1', 'invalid'], ['', 'missing operand']]) {
      const bad = assemble(`(module (func (export "bad") (result i64) ${operand} i64.${op}))`)
      assert.equal(recover(bad, 'bad'), error)
    }
  }
  for (const op of ['select', 'select (result i64)']) {
    const raw = assemble(`(module
      (import "host" "value" (func $value (param i32) (result i64)))
      (import "host" "condition" (func $condition (param i32) (result i32)))
      (func (export "choose") (param i32 i64) (result i64)
        i32.const 1 call $value i32.const 2 call $value local.get 1 i64.div_s
        local.get 0 call $condition ${op}))`)
    for (const binary of [raw, compile(recover(raw, 'choose'))]) {
      const trace = []
      const wide = n => BigInt(n) << 40n
      const {choose} = new WebAssembly.Instance(new WebAssembly.Module(binary), {host: {
        value(n) { trace.push(n); return wide(n) },
        condition(n) { trace.push('condition'); return n },
      }}).exports
      for (const flag of [0, -1]) {
        assert.equal(choose(flag, 1n), wide(flag ? 1 : 2))
        assert.deepEqual(trace.splice(0), [1, 2, 'condition'])
      }
      assert.throws(() => choose(1, 0n), WebAssembly.RuntimeError)
      assert.deepEqual(trace, [1, 2])
    }
    for (const operands of ['i32.const 0 i64.const 1 i32.const 0',
      'i64.const 0 i32.const 1 i32.const 0', 'i64.const 0 i64.const 1 i64.const 0']) {
      const bad = assemble(`(module (func (export "bad") (result i64) ${operands} ${op}))`)
      assert.equal(recover(bad, 'bad'), 'invalid')
    }
  }
  for (const [candidate, annotation] of [['i32', 'i64'], ['i64', 'i32']]) {
    const bad = assemble(`(module (func (export "bad") (result ${annotation})
      ${candidate}.const 1 ${candidate}.const 2 i32.const 0 select (result ${annotation})))`)
    assert.equal(recover(bad, 'bad'), 'invalid')
  }
  const comparisonInputs = [0n, 1n, -1n, 1n << 32n, -(1n << 63n), (1n << 63n) - 1n]
  for (const [name, spelling, predicate] of [
    ['eqz', 'is-zero', a => a === 0n],
    ['eq', '=', (a, b) => a === b], ['ne', '!=', (a, b) => a !== b],
    ['lt_s', '<', (a, b) => a < b], ['lt_u', 'less-unsigned', (a, b) => a < b],
    ['gt_s', '>', (a, b) => a > b], ['gt_u', 'greater-unsigned', (a, b) => a > b],
    ['le_s', '<=', (a, b) => a <= b], ['le_u', 'less-equal-unsigned', (a, b) => a <= b],
    ['ge_s', '>=', (a, b) => a >= b], ['ge_u', 'greater-equal-unsigned', (a, b) => a >= b],
  ]) {
    const unary = name === 'eqz'
    const operands = unary ? 'local.get 0' : 'local.get 0 local.get 1'
    const original = assemble(`(module (func (export "compare") (param i64 i64) (result i32)
      ${operands} i64.${name} i32.const 7 i32.add))`)
    const source = recover(original, 'compare')
    assert.ok(source.includes(`(if (i64/${spelling} ${unary ? 'p0' : 'p0 p1'}) 1 0)`), source)
    for (const binary of [original, compile(source)]) {
      const {compare} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      for (const a of comparisonInputs) for (const b of comparisonInputs) {
        const match = name.endsWith('_u') ? predicate(BigInt.asUintN(64, a), BigInt.asUintN(64, b)) : predicate(a, b)
        assert.equal(compare(a, b), 7 + Number(match))
      }
    }
    for (const [body, result, error] of [
      [unary ? 'i32.const 0' : 'i64.const 0 i32.const 0', 'i32', 'invalid'],
      [unary ? '' : 'i64.const 1', 'i32', 'missing operand'],
      [operands, 'i64', 'invalid'],
    ]) {
      const bad = assemble(`(module (func (export "bad") (param i64 i64) (result ${result}) ${body} i64.${name}))`)
      assert.equal(recover(bad, 'bad'), error)
    }
  }
  const unaryInputs = [0n, -1n, 1n, -(1n << 63n), 0x1020304050607080n]
  for (const bits of [8n, 16n, 32n]) {
    const sign = 1n << (bits - 1n)
    unaryInputs.push(sign - 1n, sign, sign + 1n, (1n << 48n) | sign)
  }
  for (const [name, spelling, expected] of [
    ['clz', 'count-leading-zeros', bits => bits === 0n ? 64n : BigInt(64 - bits.toString(2).length)],
    ['ctz', 'count-trailing-zeros', bits => bits === 0n ? 64n : BigInt((bits & -bits).toString(2).length - 1)],
    ['popcnt', 'count-ones', bits => BigInt(bits.toString(2).replaceAll('0', '').length)],
    ...[8, 16, 32].map(width => [`extend${width}_s`, `sign-extend-${width}`, bits => BigInt.asIntN(width, bits)]),
  ]) {
    const original = assemble(`(module (func (export "count") (param i64) (result i64)
      local.get 0 i64.${name}))`)
    const source = recover(original, 'count')
    assert.ok(source.includes(`(i64/${spelling} p0)`), source)
    for (const binary of [original, compile(source)]) {
      const {count} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      for (const value of unaryInputs) assert.equal(count(value), expected(BigInt.asUintN(64, value)))
    }
    for (const [operand, error] of [['i32.const 0', 'invalid'], ['', 'missing operand']]) {
      const bad = assemble(`(module (func (export "bad") (result i64) ${operand} i64.${name}))`)
      assert.equal(recover(bad, 'bad'), error)
    }
  }
  function rotateLeft(value, count) {
    const bits = BigInt.asUintN(64, value)
    const shift = count & 63n
    return (bits << shift) | (bits >> (64n - shift))
  }
  for (const [name, symbol, evaluate] of [
    ['add', '+', (a, b) => a + b],
    ['sub', '-', (a, b) => a - b],
    ['mul', '*', (a, b) => a * b],
    ['div_s', '/', (a, b) => a / b],
    ['div_u', 'div-unsigned', (a, b) => BigInt.asUintN(64, a) / BigInt.asUintN(64, b)],
    ['rem_s', '%', (a, b) => a % b],
    ['rem_u', 'rem-unsigned', (a, b) => BigInt.asUintN(64, a) % BigInt.asUintN(64, b)],
    ['and', '&', (a, b) => a & b],
    ['or', '|', (a, b) => a | b],
    ['xor', '^', (a, b) => a ^ b],
    ['shl', '<<', (a, b) => a << (b & 63n)],
    ['shr_s', '>>', (a, b) => a >> (b & 63n)],
    ['shr_u', '>>>', (a, b) => BigInt.asUintN(64, a) >> (b & 63n)],
    ['rotl', 'rotate-left', rotateLeft],
    ['rotr', 'rotate-right', (a, b) => rotateLeft(a, -b)],
  ]) {
    const original = assemble(`(module (func (export "calc") (param i64 i64) (result i64)
      local.get 0 local.get 1 i64.${name}))`)
    const source = recover(original, 'calc')
    assert.ok(source.includes(`(i64/${symbol} p0 p1)`), source)
    for (const binary of [original, compile(source)]) {
      const {calc} = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
      for (const [a, b] of [[-17n, 6n], [0x7fffffffffffffffn, 1n],
        [-0x8000000000000000n, -1n], [-1n, -2n], [17n, -6n], [1n, 0n], [0n, 0n],
        [0x100000001n, 0x200000003n], [-0x76543210abcdef01n, 0n],
        [-0x76543210abcdef01n, 63n], [-0x76543210abcdef01n, 64n],
        [-0x76543210abcdef01n, -1n]]) {
        if (b === 0n && (name.startsWith('div') || name.startsWith('rem'))) {
          assert.throws(() => calc(a, b), WebAssembly.RuntimeError)
        } else if (name === 'div_s' && a === -0x8000000000000000n && b === -1n) {
          assert.throws(() => calc(a, b), WebAssembly.RuntimeError)
        } else {
          assert.equal(calc(a, b), BigInt.asIntN(64, evaluate(a, b)))
        }
      }
    }
    for (const operands of ['i32.const 0 i64.const 1', 'i64.const 0 i32.const 1', 'i64.const 1']) {
      const bad = assemble(`(module (func (export "bad") (result i64) ${operands} i64.${name}))`)
      assert.equal(recover(bad, 'bad'), operands.includes('i32') ? 'invalid' : 'missing operand')
    }
  }
  const discardedDivision = assemble(`(module
    (import "host" "visit" (func $visit (param i32)))
    (func (export "run") (param i64)
      i32.const 1 call $visit
      i64.const 12 local.get 0 i64.div_s drop
      i32.const 2 call $visit))`)
  for (const binary of [discardedDivision, compile(recover(discardedDivision, 'run'))]) {
    const visits = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      host: {visit: i => visits.push(i)},
    }).exports
    assert.throws(() => run(0n), WebAssembly.RuntimeError)
    assert.deepEqual(visits.splice(0), [1])
    run(3n)
    assert.deepEqual(visits, [1, 2])
  }
  const wideReturn = assemble(`(module
    (import "env" "next" (func $next (param i64) (result i64)))
    (func $tail (param i64) (result i64) local.get 0 return_call $next)
    (func (export "run") (param i32 i64) (result i64)
      block (result i64)
        local.get 1 call $tail
        local.get 0 br_if 0
        return
      end))`)
  for (const binary of [wideReturn, compile(recover(wideReturn, 'run'))]) {
    const calls = []
    const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {
      env: {next(value) { calls.push(value); return ~value }},
    }).exports
    for (const [branch, value] of [[1, 0x123456789abcdef0n], [0, -0x7000000000000000n]]) {
      assert.equal(run(branch, value), ~value)
      assert.deepEqual(calls.splice(0), [value])
    }
  }
  for (const [body, error] of [
    ['i32.const 1', 'invalid'], ['i32.const 1 return', 'invalid'],
    ['i32.const 1 br 0', 'invalid'], ['return_call $narrow', 'signature'],
  ]) {
    const raw = assemble(`(module (func $narrow (result i32) i32.const 1)
      (func (export "bad") (result i64) ${body}))`)
    assert.equal(recover(raw, 'bad'), error)
  }
  const cycle = assemble(`(module
    (import "env" "visit" (func $visit (param i32)))
    (func $a (export "cycle") (param i32) local.get 0 call $visit local.get 0 return_call $b)
    (func $b (param i32) local.get 0 i32.const 1 i32.add return_call $a))`)
  const cycleSource = recover(cycle, 'cycle')
  assert.equal((cycleSource.match(/\(fn\/private /g) ?? []).length, 2)
  for (const binary of [cycle, compile(cycleSource)]) {
    const stop = new Error('stop')
    let count = 0
    const instance = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
      visit(n) { assert.equal(n, count++); if (n === 50_000) throw stop },
    }})
    assert.throws(() => instance.exports.cycle(0), e => e === stop)
    assert.equal(count, 50_001)
  }
  const calls = callModule([16, 0, 65, 3, 16, 1, 26, 16, 0, 65, 7, 16, 1])
  const rebuiltCalls = new WebAssembly.Module(compile(recover(calls, 'run')))
  assert.deepEqual(WebAssembly.Module.imports(rebuiltCalls), ['seed', 'combine'].map(name =>
    ({module: 'env', name, kind: 'function'})))
  for (const module of [new WebAssembly.Module(calls), rebuiltCalls]) {
    for (const fail of [false, true]) {
      const trace = []
      const error = new Error('halt')
      const {run} = new WebAssembly.Instance(module, {env: {unused: 0,
        seed() { trace.push('seed'); return trace.length },
        combine(a, b) { trace.push([a, b]); if (fail) throw error; return a - b },
      }}).exports
      if (fail) assert.throws(run, e => e === error)
      else assert.equal(run(), -4)
      assert.deepEqual(trace, fail ? ['seed', [1, 3]] : ['seed', [1, 3], 'seed', [3, 7]])
    }
  }
  // The first seed is below the arguments.
  // The call after return_call is unreachable.
  const tail = callModule([16, 0, 16, 0, 65, 7, 18, 1, 16, 0])
  const rebuiltTail = compile(recover(tail, 'run'))
  assert.match(execFileSync('wasm-tools', ['print'], {input: rebuiltTail, encoding: 'utf8'}), /\breturn_call 1\b/)
  for (const binary of [tail, rebuiltTail]) {
    for (const fail of [false, true]) {
      const trace = []
      const error = new Error('tail')
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
        unused: 0,
        seed() { trace.push('seed'); return trace.length },
        combine(a, b) { trace.push([a, b]); if (fail) throw error; return a - b },
      }}).exports
      if (fail) assert.throws(run, e => e === error)
      else assert.equal(run(), -5)
      assert.deepEqual(trace, ['seed', 'seed', [2, 7]])
    }
  }
  assert.equal(recover(callModule([65, 1, 18, 1]), 'run'), 'missing operand')
  assert.equal((recover(callModule([18, 2]), 'run').match(/\(fn\/private f2 /g) ?? []).length, 1)
  for (const args of [[], [3, 7]]) {
    const types = section(1, [2, 96, args.length, ...args.map(() => 127), 0, 96, 0, 1, 127])
    assert.equal(recover(callModule([...args.flatMap(arg => [65, arg]), 18, 1], types), 'run'), 'signature')
    const invoke = [...args.flatMap(arg => [65, arg]), 16, 1]
    const raw = callModule([65, 11, ...invoke, ...invoke], types)
    for (const binary of [raw, compile(recover(raw, 'run'))]) {
      const trace = []
      const {run} = new WebAssembly.Instance(new WebAssembly.Module(binary), {env: {
        seed: () => 0, unused: 0, combine(...values) { trace.push(values); return 999 },
      }}).exports
      assert.equal(run(), 11)
      assert.deepEqual(trace, [args, args])
    }
    assert.equal(recover(callModule([...invoke, 26], types), 'run'), 'missing operand')
  }
  assert.equal(recover(callModule([65, 1, 16, 1]), 'run'), 'missing operand')
  assert.equal((recover(callModule([16, 2]), 'run').match(/\(fn\/private f2 /g) ?? []).length, 1)
  assert.equal(recover(callModule([16, 127]), 'run'), 'unsupported call')
  // Three i32 results are valid, but run must leave only one on its stack.
  const triple = section(1, [2, 96, 0, 3, 127, 127, 127, 96, 0, 1, 127])
  assert.equal(recover(callModule([16, 1], triple), 'run'), 'wrong result count')
  // An unknown type still fails before the caller's operand and result checks.
  for (const [signature, error] of [
    [i => [96, 1, 99, i, 1, 127], 'missing operand'],
    [i => [96, 0, 1, 99, i], 'invalid'],
    [i => [96, 0, 3, 127, 99, i, 127], 'wrong result count'],
  ]) {
    const call = i => callModule([16, 1], section(1, [2, ...signature(i), 96, 0, 1, 127]))
    assert.equal(recover(call(0), 'run'), error)
    assert.equal(recover(call(2), 'run'), 'unsupported call')
  }
  // The host can write the cell during the call.
  // Preserve the earlier read.
  const observed = readGlobal(0, [0], mutableImport, [0, 35, 0, 16, 0, 26, 35, 0, 107, 11])
  for (const binary of [observed, compile(recover(observed, 'read'))]) {
    const g = new WebAssembly.Global({value: 'i32', mutable: true}, 3)
    const {read} = new WebAssembly.Instance(new WebAssembly.Module(binary), {m: {g, f() {g.value = 11; return 0}}}).exports
    assert.equal(read(), -8)
    assert.equal(g.value, 11)
  }
  const mutableBinary = readGlobal(0, [0], mutableImport)
  const mutableSource = recover(mutableBinary, 'read')
  const mutableRebuilt = new WebAssembly.Module(compile(mutableSource))
  const cell = new WebAssembly.Global({value: 'i32', mutable: true}, 3)
  const environment = {m: {g: cell, f: () => 5}}
  const rawReader = new WebAssembly.Instance(new WebAssembly.Module(mutableBinary), environment).exports.read
  const rebuiltReader = new WebAssembly.Instance(mutableRebuilt, environment).exports.read
  assert.deepEqual(WebAssembly.Module.imports(mutableRebuilt), [{module: 'm', name: 'g', kind: 'global'}])
  assert.throws(() => new WebAssembly.Instance(mutableRebuilt, {m: {g: 3}}), WebAssembly.LinkError)
  for (const n of [3, -7, 0, 2147483647, -2147483648]) {
    cell.value = n
    assert.equal(rawReader(), n)
    assert.equal(rebuiltReader(), rawReader())
  }
  assert.equal(recover(readGlobal(1, [1, ...ref(0)], mutableImport), 'read'), 'mutable global')
  assert.equal(recover(readGlobal(1, [1, 127, 0, 35, 128]), 'read'), 'global read error')
  assert.equal(recover(readGlobal(1, [1, 127, 0, 109, 11]), 'read'), 'unsupported initializer')
  for (const ops of [[106], [65, 1, 107], [65, 0, 65, 1], []])
    assert.equal(recover(readGlobal(1, [1, 127, 0, ...ops, 11]), 'read'), 'invalid global')
  // (INT_MAX + 2 - 5) * 3, with the first operand read from the preceding global.
  const arithmetic = readGlobal(2, [2, 127, 0, 65, 255, 255, 255, 255, 7, 11,
    127, 0, 35, 1, 65, 2, 106, 65, 5, 107, 65, 3, 108, 11])
  const rawMath = new WebAssembly.Instance(new WebAssembly.Module(arithmetic), {m: {g: 0, f: () => 5}}).exports
  const rebuiltMath = new WebAssembly.Instance(new WebAssembly.Module(compile(recover(arithmetic, 'read')))).exports
  assert.equal(rawMath.read(), Math.imul(2147483647 + 2 - 5, 3))
  assert.equal(rebuiltMath.read(), rawMath.read())
  checkImportedGlobal(readGlobal(1, [1, 127, 0, 65, 2, 35, 0, 107, 11]), 'm', 'g', x => (2 - x) | 0)
  const view = api.load(input(bytes))
  function lookup(view, key) { return api.lookup(view, input(encoder.encode(key))) }
  for (const [key, expected] of [['local', [2, 21]], ['広', [1, 2]], ['last', [3, 3]],
    ['global', [-2, 3]], ['', [1, 2]], ['absent', [-1, 0]]]) assert.deepEqual(lookup(view, key), expected)
  const manyNames = Array.from({length: 12000}, (_, i) => ['alias' + i, 0, 1])
  const aliases = api.load(input([...header, ...types, ...imports, ...exports(manyNames)]))
  for (const i of [11999, 0, 6000]) assert.deepEqual(lookup(aliases, 'alias' + i), [3, 3])
  const compact = section(2, [1, ...name('m'), 0, 126, 32, 1, 2, ...name('a'), ...name('b')])
  assert.deepEqual(lookup(api.load(input([...header, ...types, ...compact, ...exports([['b', 0, 1]])])), 'b'), [1, 2])
  assert.deepEqual(lookup(api.load(input(header)), ''), [-1, 0])
  for (const [parts, expected] of [
    [[types, exports([['f', 0, 0xffffffff]])], [1, -1]],
    [[types, section(3, [1, 99]), exports([['f', 0, 0]])], [2, 99]],
    [[types, section(3, [1, 0]), exports([['f', 0, 0]])], [3, 0]],
    [[types, imports, exports([['dup', 0, 0], ['dup', 3, 0]])], [4, 3]],
    [[section(1, [])], [5, 0]], [[section(2, [])], [6, 0]],
    [[section(3, [])], [7, 0]], [[section(7, [])], [8, 0]], [[[3, 2]], [9, 0]],
  ]) assert.deepEqual(api.status(input([...header, ...parts.flat()])), expected)
}
