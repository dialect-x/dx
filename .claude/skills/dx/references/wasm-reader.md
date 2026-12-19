# Reading and writing Wasm binaries in dX

Run `./dx recover FILE` to recover every supported export in binary order, or add export names to recover a subset.
For a `.wat` file or explicit `--wat` input, the launcher runs `wasm-tools parse` before passing the assembled bytes to the same reader.
WAT comments are lost during assembly and reader offsets refer to binary bytes.
For ordinary binary files and stdin the launcher runs the [dX recovery script](../../../../tools/recover.dx) with the script cache.
The script reads bytes from stdin without a directory grant and receives the cast mode before the export names.
It shares [source recovery and diagnostics](../../../../tools/recovery.dx) with the [in-memory reader](../../../../tools/wasm-to-dx.dx).
Pass `-` for binary stdin or `--wat -` for WAT stdin.
Use `./dx recover --compiler dx.wasm FILE [EXPORT ...]` to build the reader.
An explicit compiler takes precedence over the absolute path in `DX_COMPILER`.
An unsupported export in the selection fails the command before it writes source.

By default, `br_on_cast` and `br_on_cast_fail` require a target reference type that is a subtype of the written source.
Pass `--custom-descriptors` before the input file to allow a target in the same heap hierarchy, including a sibling type or a nullable target for a non-null source.
The ordinary branch opcodes do not encode which rule the producer used.
The option preserves the checks on the actual operand, the label arguments and the fallthrough result.
From dX, pass `:custom-descriptors true` to `wasm/expression`, `wasm/declaration`, `wasm/declarations` or `wasm/all-declarations`.

To inspect a module from dX, import `std/wasm` and pass its bytes to the reader.
The [implementation](../../../../std/wasm.dx) and [round-trip tests](../../../../tests/wasm-sections.mjs) cover the supported instructions.

The reader uses [std/leb128](standard-library.md#leb128) for u32 lengths and indices, u64 memory limits and offsets, signed constants and 33-bit block and heap types.
Preserve the absolute byte offset when translating codec errors into Wasm errors.

The reader matches the [byte prefix](types.md#byte-patterns) `(:bytes 0 97 115 109 1 0 0 0 :rest)` and starts reading sections at offset 8.
Fewer than four bytes gives `UnexpectedEnd 0`.
With four or more bytes, a wrong magic gives `InvalidMagic 0` even if the version is incomplete.
After a valid magic, a short version gives `UnexpectedEnd 4` and an unknown complete version gives `UnsupportedVersion 4`.

## Inspecting components

Call `wasm/component-sections` on bytes beginning with `0 97 115 109 13 0 1 0`.
Like `wasm/sections` for core modules, it returns `(result/T (list/T wasm/Section) wasm/ReadError)` with absolute byte offsets.
The [component binary format](https://github.com/WebAssembly/component-model/blob/main/design/mvp/Binary.md) allows repeated section IDs and preserves their order.
The reader recognizes IDs 0 through 12, including gated sections, and checks only the outer framing.
It leaves embedded modules, nested components and other payloads opaque.

Section 1 holds one core module with its own header.
Use the section’s `payload-offset` as `start` in `(byte-array/slice bytes start (+ start length))`.
Match `(Some module)` and inspect the buffer with `(wasm/sections module)`.
Section 4 contains another component and can be inspected with `wasm/component-sections`.
Offsets in the new result are relative to the sliced buffer.
Selecting a module by its position alone does not establish its role, resolve its imports or check its interface.

## Writing custom sections

`(wasm/encode-name name)` returns UTF-8 bytes prefixed with their unsigned LEB128 byte count.
`(wasm/encode-custom-section name payload)` returns an entire custom section including ID zero, the section size, the encoded name and a copy of the payload.
Append the result directly to a core Wasm module.
Both functions return `(result/T byte-array/T wasm/WriteError)`.
`InvalidText` carries the UTF-16 offset of a malformed name.
`SectionTooLarge` reports a size that would overflow a signed i32 byte count.

Use `(wasm/custom-sections bytes name)` to get `(result/T (array/T byte-array/T) wasm/NameSectionError)`.
Each match contributes a fresh byte buffer after the section name, including zero-length payloads.
Matches retain binary order and an absent name yields an empty array.
Labels must be valid UTF-8 within their own section, including labels after a match.
Payloads remain opaque.
For just the first source map, `wasm/source-map-url` stops decoding labels at the first match after checking module framing.

Run `tests/run-wasm.sh wasm-sections wasm-interface` for debug names, source maps and comparisons against `WebAssembly.Module.customSections`.

The [source-map encoder](../../../../tools/source-map.dx) first encodes the escaped URL as a Wasm name and then wraps those bytes in a section called `sourceMappingURL`.
Test section size boundaries and Unicode names with `tests/run-wasm.sh wasm-interface`.
Run `node tests/source-map.mjs` for the build path.

## Producer metadata

Use `(wasm/producers bytes)` to read the fields of every `producers` section in a core module.
The result is `(result/T (array/T wasm/ProducerField) wasm/NameSectionError)`.
An absent section yields an empty array.
Each field has a `name` and an array of `values`.
Each `wasm/Producer` has a `name` and a `version`, which may be empty.

Field names are open text so unfamiliar fields survive decoding.
The reader keeps order and duplicates, including repeated fields across sections.
It discards section boundaries.
Malformed strings, lengths and trailing bytes fail the whole read with an absolute byte offset.

Use `wasm/encode-producers` to write one complete custom section with the supplied fields.
Append the returned bytes to a module without adding a second section header.
An empty field array encodes a zero field count.
`InvalidText` identifies a UTF-16 offset within the offending string.

```dx
(import std/wasm)

(test "encode the source language without a version"
  (let/* [
    (languages (array/literal _ (new wasm/Producer "dX" "")))
    (fields (array/literal _ (new wasm/ProducerField "language" languages)))]
    (match (wasm/encode-producers fields)
      ((Ok (:bytes 0 25 9 :rest)) true)
      (_ false))))
```

## Target features

Inspect the declarations in a core Wasm binary without instantiating the module.

```sh
./dx run tools/wasm-features.dx < module.wasm
```

The filter prints one S-expression such as `(target-features (used "simd128") (disallowed "threads"))`.
An empty result prints `(target-features)`.
This metadata describes the producer's declarations.
It neither validates instructions nor changes the runtime's enabled proposals.

Use `(wasm/target-features bytes)` for a `(result/T (array/T wasm/TargetFeature) wasm/TargetFeatureError)`.
A `+` entry becomes `(Used name)` and a `-` entry becomes `(Disallowed name)`.
The reader keeps unknown feature names, duplicate entries and their binary order across all `target_features` sections.
It returns an empty array when no features are declared.
A malformed name, count, length or trailing byte produces `(Metadata error)` with a `wasm/NameSectionError`.
An unsupported prefix produces `(UnsupportedPrefix offset byte)` with the absolute byte offset and the unsigned prefix value.
Use `(wasm/custom-sections bytes "target_features")` to retrieve the raw payloads of unfamiliar encodings.

`wasm/encode-target-features` writes a complete custom section using canonical unsigned lengths.
A single canonical payload round-trips byte for byte.
Reading several sections and writing their entries together yields one section.

```dx
(import std/wasm)
(import std/array)
(import std/byte-array)

(test "inspect a target feature declaration"
  (let/* [
    (features (array/literal wasm/TargetFeature (variant _ Used "simd128")))
    (section (match (wasm/encode-target-features features) ((Ok bytes) bytes) (_ (trap))))
    (header (byte-array/literal 0 97 115 109 1 0 0 0))]
    (match (byte-array/concat (array/literal _ header section))
      ((Some bytes) (match (wasm/target-features bytes) ((Ok (:array (Used "simd128"))) true) (_ false)))
      (_ false))))
```

## Sections and imports

The Wasm binary reader is written in dX and ships as `std/wasm`.
Call `(wasm/sections bytes)` to check a core Wasm version 1 header and list sections in file order.
A `wasm/Section` records the ID, header offset, payload offset and byte length.
It indexes the section boundaries so callers can interpret individual payloads separately.
A typed failure carries a byte offset.

Use `(wasm/source-map-url bytes)` to read the first `sourceMappingURL` custom section.
The result type is `(result/T (option/T text/T) wasm/NameSectionError)`.
A missing section yields `Ok None`.
A present section contains exactly one length-prefixed UTF-8 string, so an empty string yields `Ok (Some "")`.
Malformed lengths, invalid UTF-8 and trailing payload bytes report absolute offsets in the binary.
The returned URL retains its original spelling.
[ECMA-426 WebAssembly source map URLs](https://tc39.es/ecma426/#sec-WebAssemblyExtractSourceMapURL)

Declare `(module/name "daily counts")` at the top level of the entry file to name the linked binary.
The declaration accepts one nonempty string per file, including spaces, quotes and Unicode text.
You can run the file as a script or build it with `./dx build`.

Use `(wasm/module-name bytes)` to read the module’s debug name as `(result/T (option/T text/T) wasm/NameSectionError)`.
The reader retains the last nonempty module name in file order.
Missing and empty names yield `None` when no nonempty name was seen.
Other name subsections are skipped by length.
Malformed framing, invalid UTF-8 in a decoded name and extra bytes within a module-name payload report absolute byte offsets.

In the type section, match `(Continuation index)` to inspect a stack-switching continuation declaration.
The reader takes an indexed heap type as a signed 33-bit immediate and returns its unsigned index bits in `i32/T`.
Use `wasm/function-type-at` on that index to resolve the signature.
The continuation declaration itself has a distinct type index.

In function bodies, `(F32Const bits)` carries one i32 word and `(F64Const bits)` carries one i64 word in little-endian Wasm order.
Match `(I32ReinterpretF32)` or `(I64ReinterpretF64)` to read those bits on the operand stack.
A truncated literal gives `Read (UnexpectedEnd offset)` at the declared body end.

For native wide arithmetic, match `(I64Add128 at)`, `(I64Sub128 at)`, `(I64MulWideS at)` or `(I64MulWideU at)`.
The offset points to the first byte of the instruction (0xfc) in the supplied buffer.
Add and subtract consume four i64 words, and each multiplication consumes two.
Each pushes the low result word followed by the high word.
A stored pair uses `(StructNew type-index)` and field reads use `(StructGet type-index field-index)`.
The reader preserves both unsigned indices.
For the four arithmetic instructions, expression recovery destructures one call to the corresponding i64 intrinsic and puts the two words on the recovered stack in Wasm order.
A native result or a direct destructuring pattern can use both words without allocating a pair.
Standalone declarations import `std/pair`.
Include that import when compiling an expression fragment yourself.
General struct construction and field access still require declaration recovery support.

### Continuations

In a decoded function body, `(ContNew type)` names the continuation type and `(ContBind source target)` carries both continuation type indices.
`(Suspend tag)` carries a tag index.
`(Switch type tag)` carries one of each.
Resume instructions appear as `(Resume type handlers)`, `(ResumeThrow type tag handlers)` and `(ResumeThrowRef type handlers)`.
Each handler is either `(OnLabel tag depth)` or `(OnSwitch tag)`.
The reader preserves handler order and reports `InvalidResumeHandler` at an unknown handler kind byte.

Declaration recovery supports `cont.new`, `cont.bind` and `resume` with or without handlers.
It emits [one-shot continuation operations](wasm-interop.md#one-shot-continuations).
A continuation root can name an earlier function in a singleton group or [share a recursion group with its callback](#recursive-functions-and-continuations).
An open, derived or self-recursive function retains its [declared callback type](#groups-of-function-types).
The reader uses `cont/T` for a final standalone root with an anonymous callback.
Otherwise it [declares a name](types.md#named-continuations) such as `(cont/type Job Step)` or `(cont/type Job (FnRef i32/T i32/T) :wasm/open)`.
Two standalone roots share a name when they have the same finality and equivalent callbacks, even if their type indices differ.
A name used only inside the recovered module gets a private declaration.
Construction selects a named target explicitly with `(as Job (cont/new worker))`.
A worker can have a declared subtype of the callback.
This relationship alone does not make a continuation over the child a subtype of the one over the parent.

```dx
(fn/type/private Step (FnRef (FnRef i32/T) i32/T) :wasm/open)
(fn/type/private Ignore (FnRef non-null-funcref i32/T) :wasm/parent Step)
(cont/type/private Job Step)

(fn/private argument [] i32/T 7)
(fn/private ignore [(f non-null-funcref)] i32/T :wasm/type Ignore 42)

; Resumes the declared child through its parent’s continuation.
(fn answer [] i32/T
  (let worker (as (Nullable Step) (ref/func ignore))
    (cont/resume (as Job (cont/new worker)) (ref/func argument))))
```

A standalone continuation can extend an earlier open continuation with [`:wasm/parent`](types.md#named-continuations).
Its callback must be equivalent to the parent’s callback or have a declared chain to it.
Recovery preserves each parent and widens a child explicitly when the consumer expects an ancestor.
For example, the inner ascription constructs a `Task` and the outer one passes it to `run` as a `Job`.

```dx
(fn/type/private Work (FnRef i32/T) :wasm/open)
(fn/type/private Answer (FnRef i32/T) :wasm/parent Work)
(cont/type/private Job Work :wasm/open)
(cont/type/private Task Answer :wasm/parent Job)

(fn/private work [] i32/T :wasm/type Answer 42)
(fn/private run [(job Job)] i32/T (cont/resume job))

; Resumes a final child through the open parent.
(fn answer [] i32/T
  (run (as Job (as Task (cont/new (ref/func work))))))
```

A single callback result uses its bare type.
For multiple results, recovery writes an ordered list such as `[i32/T i64/T]`, selects named targets with `ref/values` and binds all fields from one resume.
For zero results, recovery writes `[]` in the result slot, uses `ref/values` for a named function and retains the resume for its effects without pushing a value.
Binding consumes a prefix of the parameters.
The reader writes `(cont/bind k arg ...)` when the target retains the remaining parameters and results.
If the target narrows a remaining input or widens a result, the reader writes the [destination signature](wasm-interop.md#continuation-argument-inference) explicitly.
For example, `(as (cont/T non-null-funcref) (cont/bind k 42))` erases the signature of a returned callback.
The reader rejects changes in the opposite direction and mismatched result counts.
An empty prefix still consumes the source continuation.
The reader selects the destination explicitly when binding changes the continuation’s identity, even if all parameters and results stay the same.

Wasm pushes arguments before the continuation.
dX evaluates the continuation first.
Bind computations in instruction order before emitting the dX call, including a potentially trapping `cont.new` whose result is dropped.
A typed null callback traps at construction.
For a dynamic null-only function reference, the reader recovers the signature from the continuation type.
For example, a parameter `f` of type `(Nullable nofunc/T)` can become `(cont/new (as (Nullable (FnRef [])) f))`.
The operand still runs once before the trap, so an out-of-bounds table access fails first.
An erased function reference requires an explicit cast in the original module.
A typed null continuation traps on binding or resumption.
The self-hosted reader preserves [`nullcontref`](types.md#null-only-continuation-references) as `(Nullable nocont/T)` in signatures, tables and globals.
When a continuation instruction consumes a null-only table read, recovery preserves the read and supplies the signature from the instruction.
The reader preserves [erased continuation references](types.md#erased-continuation-references) in signatures, globals and tables.
An immutable typed continuation global may initialize an erased global or an erased table with compatible nullability.
The import keeps its original signature.
A [typed continuation table](wasm-interop.md#typed-continuation-tables) retains the parameter list and native result count of its entries.
The reader checks compatible signatures and nullability on writes, copies and element transfers.
A child-typed null can initialize a nullable parent global, a table default or an entry in a segment declared at the parent type.
The recovered initializer uses the declared storage type.
A read of an immutable child global can initialize a parent global or a parent entry.
The reader emits an explicit `as` at the read when the two continuation names differ.
An active `elements` segment keeps its narrower type when it initializes a parent table.
The reader checks the source against the segment and the segment against the table independently.
A read-only record or array field can narrow its continuation type to a declared child.
A mutable field must keep its original type.
The [continuation suite](../../../../tests/continuation-recovery.mjs) links original and recovered providers and consumers in both directions.

Recover [`switch`](wasm-interop.md#switching-between-continuations) as `cont/switch`.
The peer’s final parameter is the outgoing continuation, supplied by Wasm.
Pop only the preceding arguments after consuming the peer.
The payload-free tag, peer and outgoing continuation must agree on the entire final result list, including the empty list.
The outgoing continuation’s parameters supply the replies when the peer resumes it.
Bind multiple replies in declaration order as a nested pair pattern.
A zero-reply switch still executes.
Resolve the outgoing continuation through earlier types or through its named callback in the same group.

Recover [exceptional resumption](wasm-interop.md#raising-an-exception-at-the-suspension-point) as `cont/resume-throw` or `cont/resume-throw-ref`.
The exception replaces the normal reply arguments.
For `resume_throw`, resolve an exception tag with no reply and check its entire payload in order.
For `resume_throw_ref`, consume one exception reference, preserving the null trap.
Both forms use the continuation’s final result type and preserve the ordered handlers for later suspensions.
An uncaught exception propagates to the caller.

A label handler becomes an `:on` clause that transfers the tag payload followed by the captured continuation to the specified label.
By default the continuation takes each reply in declaration order and returns the resumed result.
When the label narrows a reply type or widens a result type, the reader writes a [typed continuation binder](wasm-interop.md#typing-a-captured-continuation) such as `(caught (cont/T (FnRef []) []))`.
Only the fresh capture can change signature this way.
The reader checks the other payload values separately and wraps the capture in `(ref/nullable caught)` for a nullable destination.
A bad depth reports `UnknownLabel`.
An incompatible label signature reports `BranchTypeMismatch`.
Handler order matters when a tag appears more than once.
A switch handler becomes `(:on tag :switch)` when the payload is empty and the tag reply matches the resumed result.

A payload-free handler transfers the continuation directly.
With payloads the reader constructs nested pairs and destructures the block result immediately.
An i32 and i64 payload followed by a continuation, for example, binds as `[first [second rest]]`.
The [handler tests](../../../../tests/continuation-recovery.mjs) check the native three-result block, inspect its handler for pair allocations and run the recovered handler against the original worker.

A reachable `suspend` becomes [`cont/suspend`](wasm-interop.md#suspending-at-a-tag).
Declaration recovery resolves local and imported tags, checks the payload operands in declaration order and places the replies on the stack in declaration order.
The payload and replies may themselves contain typed continuations.
A tag such as `(tag spawn [(cont/T [])] (Nullable (cont/T [])))` sends a non-null job to the handler and accepts a nullable job on resumption.
A tag can use a standalone function signature or the selected member of a [function group](#groups-of-function-types).
A tag may refer to a continuation in a singleton group or in a [recursive pair](#recursive-functions-and-continuations).
Multiple replies use one nested pair binding so the suspension executes once.
Execute the suspension even when the tag has no reply or the next instruction drops it.
A missing tag or unsupported signature reports `UnsupportedSuspend` with the tag index.
Missing or mistyped payloads report the instruction position.

The [suspension fixture](../../../../tests/continuation-recovery.mjs) links each worker with a separately assembled handler.
One handler combines an i32 and an i64 into an i64 reply.
The other resumes without a reply.
Calling the worker directly checks that an unhandled tag traps.

Direct function parameters and results can carry a continuation.
Recovery uses the continuation’s signature to write `(cont/T ...)` and preserves the reference’s nullability at each call.
This includes function imports and exports.
The round-trip tests link the original and rebuilt providers against both clients in Wasmtime.
Passing a continuation through a helper preserves its one-shot state.
A callback can itself take and return a continuation.
For example, a callback that passes through a nullable continuation has type `(FnRef (Nullable (cont/T i32/T i32/T)) (Nullable (cont/T i32/T i32/T)))`.
Resuming either alias consumes the same continuation.

Typed continuation locals, block results and typed `select` preserve the original continuation, including its consumed state.
Assigning a non-null continuation to a nullable slot widens the reference.
Nullable locals start at `(ref/null (cont/T ...))`.
A typed null must match the continuation signature.
The bottom heap type `nocont` also fits.
Reads of uninitialized non-null locals report `UninitializedLocal`.

Global declarations preserve continuation type, nullability and mutability.
A continuation held in a global or table can take a record or return a mutable array declared in an earlier singleton group.
For example, selecting a global of type `(Nullable (cont/T Point i32/T))` retains the declaration of `Point` even when no function is selected.
The [linking tests](../../../../tests/continuation-recovery.mjs) exchange a mutable global between original and rebuilt modules and resume its continuation with a record.
A local initializer may read an earlier immutable global of a compatible type or supply a matching typed null for a nullable global.
A selected export pulls in its initializer dependencies.
A read of a mutable global captures the reference before any later store.
Overwriting the global leaves the saved reference usable.
Resuming a copy consumes the same continuation still held by any other alias.

A continuation assigned once and consumed inside the same block needs no mutable cell.
A continuation read after the arm that assigned it still uses a cell.
The [execution tests](../../../../tests/continuation-recovery.mjs) resume both forms in Wasmtime and check that the rebuilt functions need no GC array.

Run `tests/run-wasm.sh continuation-recovery` for [selected and whole-module round trips](../../../../tests/continuation-recovery.mjs).
The fixture validates the original and rebuilt binaries with wasm-tools and compares results and traps in Wasmtime with stack switching enabled.
Use `wasm-bodies` for instruction decoding.

### Names, exports and imports

Use `(wasm/memory-name bytes index)` to read the memory name map.
Indices count imported memories first.
The result is `Ok None` for a missing or empty label.
Declaration recovery reserves function names first, then eligible memory names in memory-index order.
An unnamed memory, a later duplicate, or a memory with a reserved spelling uses `m` followed by its Wasm index.
A malformed memory name map restores these positional names throughout the module.
Loads, stores, size, growth, bulk operations, data segments and export aliases all use the chosen name.

Use `(wasm/table-name bytes index)` to read the table name map.
Imported tables precede defined tables in this index space.
Recovery reserves eligible table names after function and memory names, before naming parameters and other locals.
Generated table names use `t` followed by the Wasm index.
Element initializers, indirect calls, bulk operations and re-exported tables use the same spelling.

Use `wasm/global-name` and `wasm/tag-name` with the binary and the index in the corresponding Wasm index space.
Both return the same optional label and name-section errors as `wasm/memory-name`.
After reserving table names, recovery reserves global names and then tag names.
A conflicting or ineligible name uses `g` or `tag` followed by the index.
Initializer dependencies retain their global indices during selection and use the chosen labels in emitted source.
Exception tag aliases, throws and both tagged catch forms use the same label.

After tags, recovery reserves data names and then element names in segment order.
Active and passive data declarations use the chosen label.
Active table initializers use the table name.
A passive element declaration uses its segment label.
Bulk memory and table operations, GC array and byte operations and drops use the same labels as their declarations.
Missing, ineligible or conflicting labels fall back to `dN` for data and `eN` for elements, where `N` is the original segment index including preceding active segments.
A malformed map resets only that kind of segment to positional names.

Use `(wasm/function-name bytes index)` for an imported or defined function and `(wasm/local-name bytes function-index local-index)` for a parameter or a declared local.
Both return `(result/T (option/T text/T) wasm/NameSectionError)`.
The first defined function follows all imported functions.
Local numbering starts at zero in each function, with parameters first.
A missing entry or an empty name yields `Ok None`, even when the function has an export name.

The following lookups return the same result type.
All indices start at zero.

| Call | How to count |
| --- | --- |
| `(wasm/type-name bytes index)` | Count each member of a recursion group as a separate type. |
| `(wasm/field-name bytes type-index field-index)` | Use the struct’s type index and the field’s position within that struct. |
| `(wasm/label-name bytes function-index label-index)` | Count structured control labels in instruction order within the function. Branch depth is a separate quantity. |
| `(wasm/element-name bytes index)` | Count segments in the element section, including passive and declarative segments. |
| `(wasm/data-name bytes index)` | Count active and passive segments in data section order. |

Lookup interprets the bits of each `i32/T` index as unsigned.
Indices must increase in unsigned order in each map, including nested maps for locals, labels and fields.
Duplicate or descending indices produce `UnsortedIndex` at the offending index’s first byte.
Lookup checks the whole selected subsection before returning a match.
If a producer repeats the subsection, the last map supplies its names.
Lookup skips unrelated map contents and does not check whether the named declarations exist.

`wasm/declaration` writes a valid module name into recovered dX source.
Missing or malformed optional name metadata leaves the recovered module anonymous.
Use `wasm/module-name` directly when you need diagnostics about this metadata.

Use `(wasm/exports bytes)` to decode section 7.
Each `wasm/Export` contains the UTF-8 name as dX text, its `wasm/ExternalKind` and the unsigned index bits in an i32.
Entries retain declaration order.
Empty and absent export sections both yield an empty list.
The reader checks encoding and section boundaries.
Resolving the indices and validating uniqueness belong to module validation.

Use `(wasm/imports bytes)` to read function, global, memory, table and exception tag imports in declaration order.
Each entry contains the module name, field name and descriptor.
Function and tag descriptors preserve the unsigned type index bits in i32.
Numeric globals carry their value type and mutability.
An unsupported descriptor or value type returns a typed error at its module byte offset.

A memory descriptor carries the address width, sharing flag, unsigned minimum, optional maximum and optional custom page-size exponent.
Limits retain all 64 bits in i64.
An absent exponent means the default 64 KiB page.
An explicit zero means a one-byte page and 16 means an explicit 64 KiB page.
The reader follows the WebAssembly binary grammar.
Checking whether limits and page sizes are valid for a particular engine belongs to validation.

Table descriptors use `(Table ref limits)`.
A `wasm/RefType` carries nullability and a heap type.
The reader accepts the Wasm shorthand heap types and explicit nullable and non-null forms.
A concrete `(TypeIndex i)` retains all 32 unsigned index bits.
The custom-descriptors encoding yields `(Exact i)`.
Table limits retain the address width, sharing flag and unsigned bounds.

Global imports distinguish numeric, vector and reference values.
Match `(ReferenceGlobal ref mutable)` to inspect a reference or `(VectorGlobal mutable)` for v128.
An exact function import produces `(ExactFunction type-index)`.
Index resolution and proposal validation belong to the module validator.

Compact imports share a module name and can also share a descriptor.
`wasm/imports` expands both encodings in declaration order.
To inspect the original layout, use `wasm/import-groups`.
Its `Single`, `Fields` and `Shared` variants preserve group boundaries, empty groups and the common descriptor of an empty shared group.
A nonempty outer field name reports the byte offset of that name’s length prefix.

## Types, functions and code bodies

Use `(wasm/function-type bytes at end)` to read a function type starting at its `0x60` tag within the exclusive byte limit `end`.
On success, destructure the pair as `[signature next]`.
The `parameters` and `results` fields of `wasm/FunctionType` are declaration-order lists of `wasm/ValueType`.
The absolute offset `next` points just past the results, ready for another entry.
An unexpected tag reports `ExpectedFunction at`.
Indexed reference types retain their encoded index and nullability for later module validation.

Use `(wasm/composite-type bytes at end)` at the start of a function, struct or array type.
It returns `[composite next]` in the same exclusive byte range as `wasm/function-type`.
Match `Function` for the signature, `Struct` for fields in declaration order, or `array/T` for its single element field.
Each `wasm/FieldType` has a `mutable` flag and a `storage` value of `I8`, `I16` or `(Value ty)`.
An invalid mutability byte carries its absolute offset.

Use `(wasm/type-section bytes)` to index the core WasmGC types in a module.
In the returned `wasm/TypeSection`, `types` is an array in module type-index order.
Each subtype exposes `final`, its optional `supertype` index and its `composite`.
The optional `describes` and `descriptor` fields preserve the unsigned type indices of custom descriptor clauses.
A type can describe one type and have its own descriptor.
When both prefixes occur, `describes` precedes `descriptor` after any supertype declaration.
A repeated or reversed prefix reports `UnsupportedComposite` at the offending byte.
Use `wasm/composite-type` at the bare layout tag after those prefixes.

Type section inspection does not check index bounds, reciprocal links within one recursion group or the requirement that both members be structs.
The function interface and source recovery check reciprocal links within each descriptor group.
Each descriptor must follow its record in the same group and have the same finality.
All members must be records with immutable numeric storage, including packed integers and vectors.
A malformed link or unsupported group reports `UnsupportedComposite` at its first descriptor clause even when the selection omits that group.
If an ordinary group drops an inherited link, the error points to that group’s first subtype declaration with a parent.
An unused valid group contributes no declarations to the recovered source.

The `groups` array records each group’s first type index, member count and whether it used an explicit recursion group.
An absent section yields two empty arrays.
Decoding preserves declared indices for later validation.
Use `(wasm/function-type-at section index)` to resolve a function signature.
The errors `UnknownTypeIndex` and `NotFunctionType` each carry the requested index.

Use `(wasm/function-type-indices bytes)` to decode section 3 into an `(array/T i32/T)`.
Each entry holds the unsigned type-index bits for one locally defined function, in declaration order.
Imported functions have their type indices in section 2.
An absent or empty function section yields an empty array.
A `wasm/FunctionSectionError` carries either a framing or LEB128 error in `Read`, or the offset of the first extra byte in `TrailingBytes`.
Resolving type indices and checking the number of code bodies belong to module validation.

Build a reusable export index with `(wasm/function-interface bytes)`, then call `(wasm/exported-function interface name)` for a `wasm/FunctionType`.
The index reads the section directory once and counts only function imports, including compact groups and exact function imports, before locally defined functions.
Building it checks that export names are unique and that each exported function refers to a function signature.
Looking up a missing name reports `UnknownExport name`.
Looking up a table, memory, global or tag reports `NotFunctionExport kind`.
This is an interface reader.
Validating instructions and function bodies is a separate operation.

Use `(wasm/code-bodies bytes)` to index section 10 in declaration order.
Each `wasm/CodeBody` has an `offset` at the first byte after its size prefix and a `length` covering both local declarations and instructions.
An absent or empty code section yields an empty array.
A body extending past the section reports `Read (PayloadOutOfBounds offset)`.
The index checks framing only, so it can locate bodies containing unknown instructions.

Use `(wasm/defined-functions bytes)` to pair each local function’s `type-index` with its `body` in declaration order.
The reader builds one section directory.
An absent section contributes zero entries.
The error `CountMismatch declarations bodies` carries the two counts, and `Section` wraps a section decoding error.

Use `(wasm/body-locals bytes body)` with a `wasm/CodeBody` from the same byte buffer.
The result contains the declaration-order list of local groups, their total unsigned `count` (excluding parameters) and the absolute `instructions-offset`.
Each group preserves its unsigned repetition count and numeric, vector or reference type.
Decoding stays inside the supplied span and reports the group that takes the total above 2³²−1.
It requires a byte at the instruction offset and leaves opcode validation to the caller.

The body reader exposes `I64Add`, `I64Sub` and `I64Mul`.
Declaration recovery emits `(i64/+ left right)`, `(i64/- left right)` or `(i64/* left right)`.
The right operand comes from the top of the Wasm stack.
Both operands must be i64, and the result retains the low 64 bits.

For i64 comparison, recovery emits `i64/is-zero`, the symbolic equality or signed ordering operator, or the named unsigned ordering operator.
Each yields an i32 zero or one in recovered Wasm code.
For example, `(if (i64/less-unsigned p0 p1) 1 0)` compares all 64 bits as unsigned values.

The i64 unary instructions recover as `i64/count-leading-zeros`, `i64/count-trailing-zeros`, `i64/count-ones`, `i64/sign-extend-8`, `i64/sign-extend-16` or `i64/sign-extend-32`.
Each consumes one i64 and produces an i64.
For example, sign-extending `0x180` from eight bits yields −128.

For 64-bit bitwise AND, OR and XOR, recovery emits `i64/&`, `i64/|` and `i64/^`.
Shifts use `i64/<<`, `i64/>>` (signed) and `i64/>>>` (unsigned).
Rotations use `i64/rotate-left` and `i64/rotate-right`.
Shifts and rotations use the low six bits of the i64 count, so 64 leaves the input unchanged and −1 acts like 63.

The reader exposes `F32Eq`, `F32Ne`, `F32Lt`, `F32Gt`, `F32Le` and `F32Ge`, with corresponding `F64` variants.
Recovery compares matching float operands at the original width and converts the dX boolean to Wasm’s i32 result.
[Executable comparisons](../../../../tests/recovery-fixtures.mjs)

Float-to-integer instructions distinguish the float width, integer width, signedness and overflow behavior.
For example, `I64TruncF32U` recovers as `i64/truncate-f32-unsigned`, while `I64TruncSatF32U` uses `i64/truncate-saturating-f32-unsigned`.
A negative fraction greater than −1 truncates to unsigned zero.
Dropping a trapping conversion still evaluates it in instruction order.
[Executable boundary and trap tests](../../../../tests/recovery-fixtures.mjs)

Integer-to-float conversions record both widths and the integer signedness.
For example, `F32ConvertI64U` recovers as `f32/from-i64-unsigned`, and `F64ConvertI32S` uses `f64/from-i32`.
The result is rounded directly to its destination width.

Match `F32DemoteF64` or `F64PromoteF32` for width-changing float conversions.
Each consumes the source width and pushes the destination width.
For a bit-preserving conversion from an integer, match `F32ReinterpretI32` or `F64ReinterpretI64`.
[Executable conversion cases](../../../../tests/recovery-fixtures.mjs)

Match `F32Ceil`, `F32Floor`, `F32Trunc`, `F32Nearest` and `F32Sqrt` for f32 rounding and square root.
The corresponding `F64` variants take and return f64.
Recovered code uses the numeric module’s `ceil`, `floor`, `truncate`, `nearest` and `sqrt`.
[Executable float round trips](../../../../tests/recovery-fixtures.mjs)

Match `F32Add`, `F32Sub`, `F32Mul`, `F32Div`, `F32Min` and `F32Max` for scalar f32 arithmetic, or their `F64` counterparts for f64.
Recovery emits the qualified dX operator at the original precision.
For example, a recovered `f64.div` uses `(f64// numerator denominator)`.
[Executable float round trips](../../../../tests/recovery-fixtures.mjs)

Match `F32Abs`, `F32Neg` or `F32CopySign` for the f32 sign instructions and their `F64` counterparts for f64.
Recovery uses `abs`, `neg` and `copy-sign` in the matching numeric module.
The operand widths must match the opcode.
A NaN keeps its payload, and copying a negative sign onto positive zero yields negative zero.

For i64 division and remainder, match `I64DivS`, `I64DivU`, `I64RemS` or `I64RemU`.
Recovery emits `i64//`, `i64/div-unsigned`, `i64/%` or `i64/rem-unsigned`, respectively.
Signed division truncates toward zero.
A zero divisor traps even if the result is dropped.
Signed division of −2⁶³ by −1 also traps, while its signed remainder is zero.

Match `I64ExtendI32S` or `I64ExtendI32U` to recognize integer widening.
Recovery emits `(i64/from-i32 x)` or `(i64/from-i32-unsigned x)`.
Both keep the low 32 bits.
The signed form copies bit 31 into the upper half and the unsigned form fills it with zeros.

Match `(I64Const n)` for a signed i64 immediate and `(I32WrapI64)` for conversion to its low 32 bits.
For example, recovery emits `(i64/low-bits (i64/literal "9007199254740993"))`, which returns 1.
The decoder accepts sign-extended padding through ten bytes.
At byte ten, continuation reports `LengthTooLong` and an invalid sign extension reports `LengthOverflow`, both at that byte’s offset.

Use `(wasm/body-instructions bytes body)` to decode instructions after the local declarations, including nested control flow.
The returned list preserves instruction order and includes the final `End`.
Integer instructions include `LocalGet` with an unsigned index carried in i32, `I32Const` with a signed i32 and i32 arithmetic, bitwise, shift and rotation instructions.
The unary forms `i32/count-leading-zeros`, `i32/count-trailing-zeros` and `i32/count-ones` consume one operand.
For a zero operand they return 32, 32 and 0 respectively.
The reader reconstructs `i32.extend8_s` and `i32.extend16_s` as `i32/sign-extend-8` and `i32/sign-extend-16`.
Each discards the upper bits and extends the low byte or low 16 bits to a signed i32.
Reverse compilation spells the bitwise operations `i32/&`, `i32/|` and `i32/^`.
Signed division and remainder reconstruct as `i32//` and `i32/%`.
Their unsigned forms are `i32/div-unsigned` and `i32/rem-unsigned`.
Shifts reconstruct as `i32/<<`, `i32/>>` (signed) and `i32/>>>` (unsigned).
Rotations use `i32/rotate-left` and `i32/rotate-right`.
All five use the low five bits of the count.
The decoder checks immediate encodings and body boundaries.
Stack typing and local index validation require the function signature and are outside this operation.

### Struct and array instructions

The body reader decodes the 20 GC subopcodes from `struct.new` through `array.init_elem` and the descriptor operations at subopcodes 32 through 38.
It reads unsigned LEB128 indices into i32 values, preserving high bits.
Descriptor casts at 35 and 36 carry a heap type, with target nullability encoded by the subopcode.
Type and segment lookup belong to later validation.

| Immediate fields | Instruction cases |
|---|---|
| Type | `StructNew`, `StructNewDefault`, `ArrayNew`, `ArrayNewDefault`, `ArrayGet`, `ArrayGetS`, `ArrayGetU`, `ArraySet`, `ArrayFill`, `StructNewDesc`, `StructNewDefaultDesc`, `RefGetDesc` |
| Heap type | `RefCastDescEq` |
| Flags, label depth, source heap type, target heap type | `BrOnCastDescEq`, `BrOnCastDescEqFail` |
| Type, field | `StructGet`, `StructGetS`, `StructGetU`, `StructSet` |
| Type, count | `ArrayNewFixed` |
| Type, data segment | `ArrayNewData`, `ArrayInitData` |
| Type, element segment | `ArrayNewElem`, `ArrayInitElem` |
| Destination type, source type | `ArrayCopy` |
| None | `ArrayLen` |

For an array with an open layout or declared parent, recovery emits a [declared array](types.md#declared-wasmgc-arrays).
It preserves the parent chain and emits explicit widening when a function returns a child through its parent type.
Recovery supports length, indexed reads, writes, fills and copies on these arrays.
It emits `array/type/new-default`, `array/type/repeat` and `array/type/literal` with the declared type to preserve the Wasm heap identity.
For passive segments, recovery emits `array/type/from-data` or `array/type/from-elements` with the declared destination type.
The ordinary `array/init-data` and `array/init-elements` operations infer the layout from their destination.
Run `tests/run-wasm.sh cli-array-recovery` for [declared array round trips](../../../../tests/cli-array-recovery.mjs) with independent consumers, unaligned byte offsets, dropped segments and bounds traps.
Packed declarations use the matching byte or u16 storage type.
Recovery checks the storage width independently of the shared `i32/T` operand type and preserves signed and unsigned reads.
Standalone final arrays use structural aliases unless that would merge the array with a distinct recursive member.

Module recovery emits dX records for `struct.new`, `struct.new_default`, `struct.get` and `struct.set`.
Fields may be mutable or immutable.
They accept i32, i64, f32, f64, v128 and the reference types below.
Default construction requires every reference field to be nullable.
Concrete record references work in function bodies, locals, fields, array elements and direct local function signatures.
A record can extend an earlier open record, including a parent in the same recursion group.
The reader follows up to 63 parent links and emits `:wasm/open :wasm/parent Base` for an open intermediate record.
The layouts can contain scalar numbers, packed integers, vectors and references to GC data, functions, continuations, host values or exceptions.
Recovery preserves external handles and caught exceptions across parent views, including fields in recursive groups.
Inherited continuations can use an earlier typed continuation, an erased `contref` or a null-only `nullcontref`.
The [continuation tests](../../../../tests/continuation-recovery.mjs) store through a parent and check that a second resume traps through either view.
An inherited array may have packed or immutable elements and may refer back to the child in the same recursion group.
Mutable reference fields preserve the exact heap type and nullability.
A read-only reference may become non-null or narrow to a subtype, including a concrete array in an `arrayref` field.
Recovery checks the field prefix including packed width and mutability and emits `:wasm/parent Base` with the recovered parent name.
Selecting a leaf retains its entire chain even when no ancestor appears in a signature.
A field access through the base uses `(as Base child)` so different field labels still resolve by position.
A record may be non-final in a singleton group or a supported recursive group.
Recovery emits `:wasm/open` after the field list of each non-final record.
Unsupported aggregate operations report the mnemonic and instruction position.

A record or array in a singleton recursion group can keep its unqualified ASCII type name, including for a self-reference.
After reserving module and segment identifiers, recovery considers eligible records and arrays in type-index order.
Missing, conflicting or malformed names fall back to `R` followed by the zero-padded index.
Members of multi-type groups keep generated names so sorting preserves their Wasm order.
Equivalent types use the name of the layout chosen during recovery.
A type name affects declarations, constructors, nulls and annotations without changing equality.
A cast or test uses the canonical array alias even when the instruction names another equivalent type.

This module names its mutable i32 array `Values`.
The exported function returns a typed null.

```dx
(import std/text)
(import std/wasm)

(test "a typed null uses the recovered array name"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 9 2 94 127 1 96 0 1 99 0
    3 2 1 1
    7 9 1 5 101 109 112 116 121 0 0
    10 6 1 4 0 208 0 11
    0 16 4 110 97 109 101 4 9 1 0 6 86 97 108 117 101 115)
    (match (wasm/declaration data "empty")
      ((Ok source)
        (and (text/contains source "(type/alias Values (array/T i32/T))")
          (text/contains source "(ref/null Values)")))
      (_ false))))
```

`wasm/HeapType` and `wasm/RefType` implement `equal/Eq` and `hash/Hash`.
Equality compares heap variants and any index payloads, plus nullability for references.
The reader resolves equivalent aggregate indices to a canonical index before comparing recovered slots.
Comparing two raw indices directly does not resolve types.

```dx
(import std/set)
(import std/wasm)

(test "reference keys distinguish nullability, heap kind and index"
  (let refs ((set/create wasm/RefType))
    (and
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 1)))
      (! (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 1))))
      (set/insert refs (new wasm/RefType false (variant wasm/HeapType TypeIndex 1)))
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType Exact 1)))
      (set/insert refs (new wasm/RefType true (variant wasm/HeapType TypeIndex 2))))))
```

Field names come from the canonical record layout.
Recovery compares layouts before applying debug names, so equivalent Wasm types share one declaration and one set of labels even when the producer named their fields differently.
A label can recur in other records.
Within a record, the first eligible field keeps a duplicate label.
Unnamed or conflicting fields use `fieldN` with the original zero-based index.
Recovery reserves that spelling, `mut` and the literals `true`, `false` and `null`.
A malformed field map restores positional names throughout the module and leaves local names intact.
Run `tests/run-wasm.sh gc-recovery wasm-sections` to check cross-type reads and writes and malformed metadata.

Recover i8 and i16 fields as [packed fields](types.md#packed-fields).
Include width and mutability in the layout key.
A plain `struct.get` requires an unpacked field.
For packed fields, `struct.get_u` becomes `get` and `struct.get_s` adds the matching sign extension.
Reads and writes use i32 operands regardless of width.
Check the [packed record cases](../../../../tests/gc-recovery.mjs) for cross-module identity and truncation.

A record can have one or more fields of its own type.
For example, `(struct Node [(value i32/T) (mut next (Nullable Node))])` can represent a null-terminated chain or a cycle.
A non-null self link precludes default construction.
Both implicit and explicit singleton groups work.
In layout comparisons, identify a self link relative to its group.
A reference to an earlier record with otherwise identical fields has a different Wasm type.
Keep those declarations distinct.
See [recursive record tests](../../../../tests/gc-recovery.mjs) for links passed between original and recovered instances.

### Groups of function types

The reader preserves an ordered group of function types with one `fn/type` declaration per slot and a single `wasm/rec` for groups with multiple members.
Selecting one function retains all the type declarations in its group.
An unsupported sibling makes recovery fail even when the selected function has a simple signature.
A member can take or return a function from an earlier group or from any position in its own group.
References within a group preserve the target slot and nullability.

An open function uses `:wasm/open`.
A derived function names an earlier open parent with `:wasm/parent`, including a parent in the same group.
A parent in another group stays distinct from a sibling with the same signature.
A child can accept a wider input or return a narrower result along a declared record, array or callback parent chain.
The reader checks nullability in the same direction as each type.
An earlier export can introduce an equivalent parent at a different index without changing which child signatures are valid.
Calling a null child reference through a parent signature still traps.

Here the parent takes a later sibling and the child accepts any non-null function.

```dx
(fn/type/private Use (FnRef Reader i32/T) :wasm/open)
(fn/type/private Ignore (FnRef non-null-funcref i32/T) :wasm/parent Use)
(fn/type/private Reader (FnRef i32/T))
(wasm/rec [Use Ignore Reader])

(fn/private read [] i32/T :wasm/type Reader 7)
(fn/private ignore [(f non-null-funcref)] i32/T :wasm/type Ignore 42)

(test "a grouped child accepts a call through its parent"
  (let use (as Use (ref/func ignore))
    (= (apply use (ref/func read)) 42)))
```

A callback can take or return itself directly or through other callbacks in the group.
A reference back to an active signature closes that path without expanding the signature again.
A [recursive singleton](../../../../tests/wasm-recovery.test.dx) has its own declaration even when a separate function has the same visible parameter and result slots.
Parent indices must still decrease at every step.
The callback depth and size limits include both signature expansion and parent checks.
Each use of a cached group counts its full expansion size and adds its nesting depth to the surrounding signature.
For imports, indirect calls and dynamic casts to named callbacks, the reader checks every sibling and inherited signature for types that require a package identity.

Equivalent groups share declarations by position.
Two slots within one group stay distinct even if their parameters and results match.
The [callback tests](../../../../tests/callback-recovery.mjs) link exports recovered together and separately, reject swapped providers and invoke the chosen type through both a function reference and a table.

### Functions with records and arrays

A function can share a recursion group with records and arrays in any order.
The reader preserves the complete group when parameters, results, fields and array elements use numbers, vectors or supported abstract references.
Fields and array elements can also use packed storage.
A function parent must precede its child in the same group.
A record or array can also extend a type from an earlier group.

Function parameters and results, record fields and array elements can refer to any function, record or array in the same group.
For example, a record can hold a callback that takes the record and returns an array of those records.
A reference to any of these siblings can be exact.
Compare each reference by relative position, nullability and exactness so equivalent groups at different offsets reuse their declarations.
While checking inherited fields, compare sibling links by position.
Looking up the group’s canonical identity at that point would restart its own validation.
An immutable field can narrow its callback type to a declared child while a mutable field must keep its exact type.

A parameter, result, field or element can also refer to a record or array from an earlier group.
The reader resolves these groups before comparing positions in the current one.
A reference beyond the group or to a function from another group prevents recovery through this path.
The separate rules for [records with recursive callbacks](#records-with-recursive-callbacks) describe when a visitor can use an inline signature.
A function import can still require an unavailable nominal type if a sibling signature mentions a record or declared array.

The reader normally names each member and lists the names in binary order in a single `wasm/rec`.
Even an unused packed field affects whether another module can import a selected function.
The [linking tests](../../../../tests/callback-recovery.mjs) change the field width, swap a record and an array or switch a callback to a same-shaped sibling and check that each incompatible import fails.

If a cast or a direct external signature requires structural identity, the reader can preserve one trailing [compact identity marker](types.md#compact-identity-markers).
An example is a module that uses `option/T` internally and exports only scalar functions.
The reader checks all retained uses before emitting the marker.
A reference to that callback through an equivalent group also prevents the conversion.
When a structural layout is unnecessary, an eligible trailing signature reached through its records keeps its named declaration immediately after those records.
The order inside `wasm/rec` stays the same in both cases.

### Private record casts

An internal cast can require a record identity even when the record cannot use `:wasm/structural`.
For example, the result of `path/extension` contains a string stored in an array of writable 16-bit units.
When the module exposes only scalar functions and optional linear memory, the reader can sometimes recover that cast with private nominal records.

Check all imports and exports before choosing this fallback, even for a single requested export.
Allow only ordinary function imports with numeric parameters and results.
The same scalar restriction applies to exported functions.
Reject tables, element segments, tags, descriptors and continuations.
Private globals can hold only immutable bindings to allocated packed arrays, including pooled strings.

Each record group must end with one or more unused compact marker functions.
The compiler splits a long nominal identity into 32-byte chunks, as in the result type of `leb128/read-u32`.
The reader compares every chunk in order when deciding which records share an identity.
A tag-only enum such as `utf16/Order` places its case count immediately before those markers.
Its sole record must be an open root with one immutable i32 field.
A parameterless function encodes the positive case count as base-four digits in its numeric results.
A retained use of the count or any marker as a callback blocks this path, including uses through an equivalent group.
Regular functions have singleton types.

Private records can have writable i32, i64, f32 and f64 fields.
A child keeps the type and mutability of each inherited writable field so a write through one alias remains visible through another.
An ordinary writable reference can hold a record from an earlier recursion group, as in the replaceable phase of a Base64 decoder.
A writable reference can also hold a standalone final array of mutable bytes, as in a UTF-8 decoder that replaces its pending bytes.
A vector that accumulates gzip members can replace its storage of byte arrays.
This outer array must also be a standalone final type and its mutable elements must be non-null references to an earlier standalone final array of mutable bytes.
Each of these writable fields can itself be nullable.
Packed fields, vectors of numeric lanes and references to other arrays or to records in the same group must be immutable.
An immutable field can also hold an ordinary reference to an earlier record or a standalone final array.
An earlier record can belong to the same recursion group.
For example, the tail of a list link points back to the preceding list root.
A field cannot refer to its own type or to a later type.

Numeric arrays use packed bytes, packed 16-bit units or one of the four scalar numeric types.
Preserve the array's own mutability because the original module controls every access.
For example, a bitset can update its i32 words through an immutable field.

Arrays of references also qualify in two cases.
Besides the byte arrays above, a standalone final array can hold non-null mutable slots of an earlier final record with no parent.
For example, `wasm/code-bodies` fills such an array with the offset and length of each body.
The record group still needs compact markers and must pass the same field checks.
A field that holds this array must be immutable even though callers can update its slots.

The reader puts the canonical records in a `recovered-layout` namespace and gives their private aliases the names used by the function bodies.
Equivalent groups share declarations, equal-looking siblings stay distinct and parent links retain their direction.
This preserves the cast results and traps observable inside the closed module.
The rebuilt type section can differ and the fresh identities have no linking guarantee outside that module.

### Recursive functions and continuations

A recursion group can contain functions and continuations.
Each continuation names a function in the same group.
That function can take or return the continuation but does not have to mention it.
Several continuations can share a callback.
A member can extend an earlier open sibling of the same kind.
A child continuation’s callback must be the parent’s callback or one of its declared subtypes.
Function parameters vary contravariantly and results vary covariantly.
The reader checks the full parent chain against the nesting limit.
The [reader](../../../../std/wasm.dx) retains every position in `wasm/rec` and preserves each member’s `:wasm/open` flag independently.
Even a function that no instruction uses contributes to the group’s identity at a module boundary.
For example, a continuation can precede its callback.

```dx
(cont/type/private Job Step :wasm/open)
(fn/type/private Step (FnRef (Nullable Job) i32/T))
(wasm/rec [Job Step])

(fn/private step [(next (Nullable Job))] i32/T :wasm/type Step
  (match next (null 42) ((non-null job) (cont/resume job (ref/null Job)))))

; Runs the recovered callback through its declared continuation.
(fn answer [] i32/T
  (let job (as Job (cont/new (ref/func step)))
    (cont/resume job (ref/null Job))))
```

A function implementing the grouped callback uses `:wasm/type Step`.
An otherwise identical function outside the group has a different Wasm type.
The [continuation tests](../../../../tests/continuation-recovery.mjs) call both signatures through one table and check that the mismatched call traps.
Equivalent copies of a complete group reuse the same declarations in order.
Each use of the group charges a shared callback signature once against the expansion limit.
A continuation costs an additional unit when no parameter or result in the group names it.
A slot that names the continuation already covers that cost.
The [declaration tests](../../../../tests/standalone/wasm.test.dx) distinguish two callbacks that return the same continuation when only one has the required parent.
A reference back to a member on the current path ends that branch of the expansion.

### Records with recursive callbacks

A record and its callback can appear in either order in a two-member Wasm recursion group.
For a leading callback or one whose signature does not refer back to the record, the reader emits a [named native callback](types.md#named-native-callbacks) and preserves binary order with `wasm/rec`.
The record may have no field referencing the named callback.
Both members still contribute to the group’s identity, including the callback signature and position.
A callback global can use the corresponding slot of an equivalent group.
Swapping the members or omitting the record produces a distinct type at link time and at an indirect call.
An ordinary signature outside the group stays separate even when its parameters and results match.
Local definitions and [host imports](wasm-interop.md) using that signature get a `:wasm/type` annotation.
The reader checks each imported parameter and result for package identity before retaining the callback group.
Selecting only the function still retains the entire group.
The [linking tests](../../../../tests/cli-array-recovery.mjs) invoke a recovered function through a record field and check that a client requiring the grouped type rejects the ordinary function.
For zero or multiple results, recovery emits `ref/values` for the named function and `export/values` for its exports.
The tests check the exact i64 result and count side effects across direct and indirect calls.

In a two-member group the callback can be open or extend an earlier open callback if its signature uses neither member of the group.
Its slots can refer to earlier declared functions.
The [group checks](../../../../tests/callback-recovery.mjs) link duplicate parent groups and distinguish callbacks whose companion records differ by one field.
An immutable field can narrow to the child callback while a mutable field keeps its inherited type.
A dynamic cast can target the callback when its parameters, results and ancestors preserve identity across modules.

A trailing callback can also follow a chain of records where each record extends its immediate predecessor.
When a parameter or result refers to the last record and a field refers back to the callback, the reader emits the trailing callback inline.
Without that field, the function can use a [named declaration for an earlier record](#functions-with-records-and-arrays).
That reference can appear in any position.
Other parameters and results may refer to ancestors of the last record.
Other slots can mix numbers, vectors, supported abstract references, further references to the same record and earlier types.
These include standalone functions, continuations and members of earlier groups of records and arrays.
The reader preserves the parameter types, results and nullability of nested function and continuation references.
For example, `(FnRef Node (cont/T Point i32/T) (cont/T Point i32/T))` can pass a continuation through a visitor on `Node`.
Selecting an export that exposes only `Node` also exposes `Point` through the continuation signature.
The [continuation tests](../../../../tests/continuation-recovery.mjs) resume the returned continuation with a record and check its field value.
The callback can return zero, one or multiple values.
The same types work as results subject to the [identity rules for records and declared arrays in native result lists](#recovering-a-function).
A callback whose signature refers back to the record must be final and have no parent.
The first record can extend an earlier open record outside the group.
At least one field must refer to the callback.
The field can be nullable or mutable, and the record can have other supported fields.
Here is the corresponding dX shape.

```dx
(struct Node [(visit (FnRef Node Node))])
(fn identity [(item Node)] Node item)

(test "a recursive callback returns the same record"
  (let item (new Node (ref/func identity))
    (ref/same item (apply (get item visit) item))))
```

A parent can store a visitor that takes the child as its argument.
Writing the visitor through the parent updates the same slot that the child calls.

```dx
(struct Base [(mut visit (Nullable (FnRef Leaf i32/T)))] :wasm/open)
(struct Leaf [(mut visit (Nullable (FnRef Leaf i32/T))) (n i32/T)] :wasm/parent Base)

(fn read-leaf [(leaf Leaf)] i32/T (get leaf n))

(test "an inherited visitor reads the child"
  (let/* [
    (leaf (new Leaf (ref/null (FnRef Leaf i32/T)) 42))
    (base (as Base leaf))]
    (do
      (set base visit (ref/nullable (ref/func read-leaf)))
      (= (apply (ref/require-non-null (get leaf visit)) leaf) 42))))
```

A visitor can accept a typed function that operates on a single value.

```dx
(struct Node [(visit (FnRef Node (FnRef i32/T i32/T) i32/T))])
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn call [(node Node) (f (FnRef i32/T i32/T))] i32/T (apply f 41))

(test "a recursive callback invokes another typed function"
  (let node (new Node (ref/func call))
    (= (apply (get node visit) node (ref/func inc)) 42)))
```

A callback with no parameters can construct another record with the same callback.
The result closes the cycle in the type graph.

```dx
(struct Node [(next (FnRef Node))])
(fn make [] Node (new Node (ref/func make)))

(test "a callback can refer to its record only through its result"
  (let node (make)
    (! (ref/same node (apply (get node next))))))
```

The callback can receive a separate record before its own record argument.
Here the reader must resolve `Point` before the recursive group and make it public whenever `Node` is public.
If only a private local mentions `Node`, both types can stay private.

```dx
(struct Point [(x i32/T)])
(struct Node [(visit (FnRef Point Node i32/T))])
(fn read [(point Point) (node Node)] i32/T (get point x))

(test "a recursive callback reads an earlier record"
  (let node (new Node (ref/func read))
    (= (apply (get node visit) (new Point 42) node) 42)))
```

A callback can read a field and return its value.
The result type is part of the record’s identity.
A consumer expecting this record cannot use one whose callback returns `i64/T`, even if both records store the same `i32/T` value.

```dx
(struct Node [(value i32/T) (read (FnRef Node i32/T))])
(fn read-value [(node Node)] i32/T (get node value))

(test "a callback reads a number from its own record"
  (let node (new Node 42 (ref/func read-value))
    (= (apply (get node read) node) 42)))
```

Additional arguments follow the record in both the function type and the call.
Their order and widths are part of the record’s identity.
For example, changing the offset to `i64/T` changes which consumers can link to the record.

```dx
(struct Node [(value i32/T) (add (FnRef Node i32/T i32/T))])
(fn add-offset [(node Node) (offset i32/T)] i32/T
  (i32/+ (get node value) offset))

(test "a recursive callback accepts an offset"
  (let node (new Node 40 (ref/func add-offset))
    (= (apply (get node add) node 2) 42)))
```

The field, first argument and record result each have their own nullability.
In this example the field always holds a callable function and the argument must be a record.
The function may return null to signal the end of a traversal.

```dx
(struct Node [(next (FnRef Node (Nullable Node)))])
(fn stop [(node Node)] (Nullable Node) (ref/null Node))

(test "a present callback can return null"
  (let node (new Node (ref/func stop))
    (ref/is-null (apply (get node next) node))))
```

An external reference retains its identity across a call through the field.
Here the argument and result can both be null.

```dx
(struct Node [(visit (FnRef Node (Nullable extern/T) (Nullable extern/T)))])
(fn keep [(node Node) (value (Nullable extern/T))] (Nullable extern/T) value)

(test "a recursive callback can return a null external reference"
  (let node (new Node (ref/func keep))
    (ref/is-null (apply (get node visit) node (ref/null extern/T)))))
```

The callback signature refers back to the record by name.
Recovery compares every parameter and result position, including reference nullability, before sharing a declaration.
An empty result list stays distinct from a single i32 result.
The reader checks both directions of the cycle and compares the ordered field types before sharing a declaration across equivalent groups.
A function declared outside the group with the same parameters and result has a different Wasm identity.
For inline visitors, recovery rejects that declaration because dX would assign it the group’s function type.
This check also applies to a callback nested in another signature.
A visitor may take records from earlier visitor groups, so compare the signature with the visitor of each distinct record it mentions.

A local function can take or return the visitor itself, including a nullable visitor.
For example, a dispatcher can take `(FnRef Node i32/T)` and `Node` as separate parameters.
It can also take a factory of type `(FnRef (FnRef Node i32/T))`.
Each inline visitor shares the enclosing expansion budget and counts toward the depth limit.
An imported function still needs package identity for the visitor’s record.

Both `call_ref` and `return_call_ref` can invoke a visitor supplied directly or read from a field.
A null callback traps before the callee runs.
A local or block result holding the callback uses the same type index as the field after equivalent groups have been merged.
The [linking tests](../../../../tests/gc-recovery.mjs) pass records between independently assembled and rebuilt modules and check the number of calls, the returned reference and null traps.

### Custom descriptor records

A [custom descriptor](types.md#custom-descriptors) contributes to the identity of every member of its group.
Recovery emits the forward `:wasm/descriptor` link, marks every record `:wasm/structural` and preserves the order in `wasm/rec`.
The compiler derives the reciprocal `describes` link.
Equivalent groups reuse the same names even when their type indices differ.
Changing a link or removing both clauses produces a distinct group.

Open records and their descriptors can be extended together.
Both children must name the corresponding immediate parents, either earlier in the same group or in an earlier group.
Their fields must retain the inherited prefix including packed widths.
A child cannot add or drop either descriptor role, even when it belongs to a group with no descriptor clauses.
The reader checks the original pair of parent indices before merging duplicate groups.

A descriptor may have its own descriptor later in the group.
Only records without a forward link permit ordinary `struct.new` and `struct.new_default`.
The reader can recover accessors, imported storage and nullable or exact references to described records.
A direct parameter or result can name either side of a descriptor link in a function import, indirect table call or native result list.
These records already have a complete [structural layout](types.md#records).
The reader preserves the exact and nullable qualifiers of each position.
A sibling without a descriptor link keeps its own position and can qualify independently as a direct record slot.
An enclosing array still needs its own identity.
See the [linking tests](../../../../tests/callback-recovery.mjs) for selected and complete clients, re-exported imports and three native results.

For `struct.new_desc`, recovery appends the descriptor to the field list, as in `(new Row 42 :wasm/descriptor info)`.
The descriptor follows all fields in the evaluation order.
For `struct.new_default_desc`, recovery supplies the numeric defaults before the descriptor.
Both constructors require an exact descriptor of the declared type and trap on null even when the result is discarded.
Their result is an exact reference to the new record.
Recovery preserves this fact through immediate descriptor reads and nested allocations.
An ordinary local still drops exactness.

The reader emits `(ref/descriptor Base value)` for `ref.get_desc` with the type index of `Base`.
It checks the target index and its descriptor link throughout the selected function, including unreachable code.
A nullable input traps on null even when the result is discarded.
The result is non-null and has the descriptor type of the named record.
An exact input of that same canonical type yields an exact descriptor.
Reading an exact child through its parent yields the parent's ordinary descriptor.
A bottom null fits the exact input type and recovery emits an exact typed null to preserve the result type.

For `ref.cast_desc_eq`, the reader emits `(ref/cast Base value :wasm/descriptor info)`.
An ordinary target accepts the descriptor of a child.
An exact target such as `(ref/cast :wasm/exact (Nullable Base) value :wasm/descriptor info)` requires an exact descriptor of `Base`.
The cast evaluates the value before the descriptor and traps on a null descriptor even for a null value.
A non-null value must carry that same descriptor object.
The reader keeps the cast even when the value already has the requested type or the caller drops the result.
A cast feeding the function's final `end` or an explicit `return` must fit the declared result even when its operands are unreachable.

For `br_on_cast_desc_eq` and `br_on_cast_desc_eq_fail`, the reader evaluates the value and descriptor once in stack order.
It tests descriptor identity with `(ref/test Base value :wasm/descriptor info)` and recovers the matching reference with the corresponding `ref/cast`.
Even a known null value still requires the descriptor check.
The two branches transfer on success and failure respectively and preserve branch hints.
The source and target may be unrelated internal reference types.
The failed path retains the declared source heap and excludes null when the target accepts null.
Earlier label arguments retain their values at the label's declared types on both paths.
In each entered scope, recovery checks the target label even for a skipped branch.
A branch feeding an `end` or `return` must leave compatible results for the scope or function respectively.

The compiler implements a descriptor test with two blocks that discard the reference and return zero on failure or one on success.
For this sequence with simple operands, recovery emits a single `ref/test` and keeps any immediate boolean conversion or negation in the same expression.
This avoids adding another pair of blocks and a descriptor cast on each round trip.
Branches with hints, alternative label transfers or different result constants keep the general control flow.

### Mutually recursive records and arrays

A multi-member recursion group can contain mutually recursive records and declared arrays in either order.
Keep the finality and parent of every member in the group’s layout key.
Changing only the second member from final to open also changes the Wasm type of the first member.
Check whether every member can reach every other member through fields, array elements or parent links.
For example, a field in the parent can point to the child while the child’s parent declaration supplies the return edge.
Include isolated members in the count.
When the group contains independent components, recovery emits [`wasm/rec`](types.md#explicit-wasmgc-recursion-groups) and lists all records and declared arrays in binary order.
The [linking tests](../../../../tests/cli-array-recovery.mjs) rebuild each export separately and pass both results to a consumer expecting the original group.
The [callback tests](../../../../tests/gc-recovery.mjs) exercise both orders in one module so matching fields cannot hide distinct group identities.
Resolve references to earlier groups first.
Compare the entire ordered group using relative positions for internal references, then reuse equivalent groups by member position.
Exposing one member in a signature exposes the whole group.

The [heap emitter](../../../../compiler/layout.dx) sorts a recursive component by expanded type name length and then by spelling.
A parent in the same component moves ahead of its child if needed.
Generated names for records and declared arrays have equal width.
Their fixed-width decimal indices preserve member order even for references to later members.
Structural arrays must follow these declarations because their expanded names are longer.
Each structural array refers to an earlier member of the group, possibly another array, with either nullability.

Check the order without expanding nested names.
Track the width added by each structural array and nullable wrapper.
At equal width compare the outer array spelling first, then the nullable wrapper and finally the element positions whose order has already been checked.
When aliases would reorder or merge members, emit positional `array/type` declarations for all arrays in that group.
A final array without a parent needs no layout options.
This keeps an array before a record it references and distinguishes identical array slots at different positions.
When a singleton array would collide with a structural member of an earlier group, give the singleton its own declaration.
The [group tests](../../../../tests/gc-recovery.mjs) pass arrays between original and rebuilt modules and check that unrelated values still fail at the boundary.

Check both whole-module and selected-export recovery.
A selected function must keep every sibling in its own recursion group even when its signature uses only abstract references.
Link it to a consumer assembled with the original group so a missing sibling cannot go unnoticed.
A selected export may lower a private subtype call to a direct call.
Whole-module recovery must check every local function type, including unused definitions.
When changing group recovery, test indices 9 and 10, equivalent groups at different offsets and groups that differ only in a later field.
Exchange each type between independently assembled and rebuilt modules.
Internal round trips can hide a permutation.
See [mixed group tests](../../../../tests/gc-recovery.mjs) for nested arrays, a single selected export, a body-only cycle and cross-module mutations.

Use `array/T` for mutable arrays and `immutable-array/T` for immutable arrays with unpacked elements.
Final roots of either kind use a generated alias for typed references.
Recovery handles `array.new`, `array.new_default`, `array.new_fixed`, `array.get`, `array.set`, `array.fill` and `array.copy` inside functions.
A fixed literal consumes the available operands before allocating output for them.
Keep the count bounded by the actual input stack when handling malformed binaries.
Use `array/length` directly on a concrete array or an abstract array reference.
An immutable array can supply the source of a copy.
Reject set, fill, copy destinations and segment initializations that write to immutable slots.

A singleton `(type $node (sub (array (mut (ref null $node)))))` recovers as `(array/type node (array/T (Nullable node)) :wasm/open)`.
The [declared array checks](../../../../tests/cli-array-recovery.mjs) link independent modules to check cyclic values, required references and the ordering of mixed groups.
A singleton `(type $tree (array (mut (ref null $tree))))` recovers as an alias of [`recursive-array/T`](standard-library.md#arrays).
The reader preserves its self-reference across imports, exports and repeated equivalent type declarations.
An outer array with the same element type retains its own heap identity.
Immutable slots use the `immutable-recursive-array` namespace.
A non-null slot selects `Required` in either namespace and rejects `array.new_default`.
For `array.new_elem`, the destination heap selects `from-elements` or `from-elements/required` in the mutable or immutable namespace.
An ordinary outer array can read the same segment and keeps its ordinary array constructor.
For `array.init_elem`, the reader checks the mutable destination and emits `array/init-elements`.
Both operations preserve the segment’s declared reference type, including non-null entries supplied by imported globals.

Arrays and record fields accept `any/T`, `none/T`, `eq/T`, `i31/T`, `structref`, `arrayref`, `exception`, function references and earlier supported arrays and records, with either nullability.
An [exact record or array](wasm-interop.md#exact-record-and-array-references) in a field or element keeps its qualifier on every read.
For example, `(array/T (Nullable (:wasm/exact Row)))` accepts null or an exact `Row`.
A child can narrow a read-only field to an exact type.
A writable field must preserve the inherited type, including exactness and nullability.
Inside a supported recursion group the qualifier still identifies the member at its original position.
A self-referential exact array element uses a named `array/type` declaration.
A field or element can hold a standalone open or derived callback.
An [exact native callback](wasm-interop.md#exact-function-references) keeps its qualifier when read, written or copied between arrays.
For example, a nullable field of type `(Nullable (:wasm/exact Step))` accepts a typed null for the exact target or the function bottom type.
A null typed as an ordinary `Step` or an exact child cannot supply that field.
Constructing or updating a slot declared with the parent signature widens a child callback to the parent.
Reading the slot keeps its declared signature even when the last write used a child.
An immutable field can narrow its signature in a derived layout, while a writable field must keep the same type.

A callback stored in a field or element can refer to a record or array from an earlier aggregate group.
For example, selecting a function that takes `(struct Holder [(read (FnRef Point i32/T))])` also retains the declaration of `Point`.
The same dependency is visible through `(array/T (FnRef Point i32/T))`.

Resolve dependencies with an explicit work list.
Inspect each signature index once per traversal and follow its parameter and result references before emitting the parent.
A named record ends inline expansion, so a long chain of records connected by callbacks can exceed 16 records.
The [callback tests](../../../../tests/callback-recovery.mjs) check that each inline signature still has a depth limit of 16 and an expansion limit of 4,096 units.
Compare parent layouts using the canonical names of their children.
Equivalent child indices share one declaration.
Keep the containing storage invariant even when individual entries can widen.

Classify operands by instruction and position.
A null receiver traps, including either receiver of `array.copy`.
A nullable element can be stored or read as null.
See the [reference array fixtures](../../../../tests/reference-array-recovery.mjs) for cross-module identity, a link mismatch confined to element nullability, exception rethrows and nested arrays spanning multiple LEB128 bytes.

Collect all selected functions before writing aggregate declarations.
A layout first seen in a body may appear later in a signature.
Propagate visibility from signatures to their field and element types, then write children before parents.
Keep body-only records and aliases private.
Test both single-export and whole-module recovery.
See the [record fixtures](../../../../tests/gc-recovery.mjs) for object identity across modules, null receivers and deep dependencies.

Local functions can take records and arrays of records as parameters and return one such value.
A function import, indirect table call or native result list can use a [structural layout](wasm-interop.md#typed-callbacks) for a direct record or declared array slot.
Every member of its recursion group and each parent group must meet the [structural storage rules](types.md#records).
The reader marks the complete layout `:wasm/structural` and preserves field packing, parent links and member positions.
Equivalent groups can share declarations, but equal-looking siblings remain distinct.
A record field may reference a standalone final immutable array of packed bytes or 16-bit units.
Recovery keeps the field's nullability and exactness and uses the corresponding immutable array alias.
A mutable field, any other reference field or a callback sibling other than an unused [compact marker](types.md#compact-identity-markers) prevents this conversion for the whole group.
[Descriptor groups](#custom-descriptor-records) still require numeric fields.
A declared array retains its element type, packed width and read-only operations.
For example, an open immutable byte array becomes `(array/type Bytes immutable-byte-array/T :wasm/open :wasm/structural)`.
Using a record or declared array directly does not give it a package identity inside a separate array or callback.
A dynamic downcast to a record or declared array can use a checked immutable layout.
A closed module can also recover certain [private record casts](#private-record-casts).
Reject unsupported signatures and dynamic targets, including arrays nested around records and arrays of callbacks whose signatures mention records.
Ordinary arrays, packed bytes and supported callback arrays can still cross these boundaries.
Reuse the canonical layout index for `ref.test`, `ref.cast` and the stack value after a cast.
Test both directions by linking original and rebuilt providers and consumers.
Vary the type order across the boundary and isolate mismatches in each result of a two-result import.

A mutable i8 array recovers as `byte-array/T` and a mutable i16 array as `u16-array/T`.
Immutable i8 and i16 arrays use `immutable-byte-array/T` and `immutable-u16-array/T` respectively.
Include width and mutability in the layout key even though all packed slots use i32 operands.
Recover `array.get_s` as `get-signed` and `array.get_u` as `get` in the corresponding namespace.
Reject plain reads on packed slots, packed reads on unpacked slots and copies across widths.
Check truncation and both extensions on the same allocation.

Arrays of `funcref`, `non-null-funcref` and [typed callbacks](#references-elements-and-calls) support `array.new_elem`.
Only mutable arrays support `array.init_elem`.
Preserve segment nullability explicitly when emitting `passive-elements`.
An empty segment or a nullable segment that happens to contain only functions loses that information if the element type is inferred.
Test shared segment drops, a widening copy and a rejected zero-length narrowing copy.
Arrays with non-nullable elements cannot use `array.new_default`.

For typed passive segments, check each named function and typed null against the declared signature.
Transfers can widen entries to nullable slots or erase a callback signature.
They cannot change the parameter or result types of a typed slot.
Check these constraints even for an empty transfer.
The [execution fixtures](../../../../tests/gc-recovery.mjs) call a recovered entry through `call_ref` and check the trap on a null entry.

For `array.new_data` and `array.init_data`, the source offset counts bytes and the length counts elements.
Include both instructions in the data-count check alongside `memory.init` and `data.drop`.
Test a nonzero segment index and unaligned offsets.
See [numeric array fixtures](../../../../tests/gc-recovery.mjs) for a 16-byte load at the last valid offset, a one-byte shortage and reads after dropping the segment.

Run `tests/run-wasm.sh gc-recovery` for identity, evaluation order, null traps and reads across writes.
Compare selected exports and whole-module recovery when testing duplicate type indices.
A selected export can choose a different canonical index for the same layout.
Use `./dx recover FILE` without an export filter to see whole-module diagnostics.

When decoding prefixed instructions, advance past the entire subopcode before reading operands.
Test a collision with a primary opcode, such as `0xfb 0x0a` (`array.new_elem`) followed by `0x0a` (`throw_ref`) after both indices.
Run `tests/run-wasm.sh wasm-bodies` for independent assembler fixtures and truncation checks.

### Whole-vector instructions

Match `(V128Const data)` to get a fresh 16-byte buffer in Wasm memory order.
The reader accepts padded unsigned LEB128 subopcodes.
A truncated literal reports `Read (UnexpectedEnd end)` at the declared boundary, even when more bytes follow in the module.
An unknown SIMD subopcode reports `UnsupportedOpcode` at the prefix.

Recovery uses `v128/T` for vector parameters, results, locals and globals.
Constants become `(v128/literal [...])`.
The reader maps `V128Not`, `V128And`, `V128AndNot`, `V128Or` and `V128Xor` to `v128/~`, `v128/&`, `v128/and-not`, `v128/|` and `v128/^`.
The three inputs of `V128BitSelect` are the first vector, second vector and mask.
`V128AnyTrue` converts the dX predicate back to Wasm's i32 result.

The six splats use the shape's scalar input and return `v128/T`.
The reader emits `I8x16Splat`, `I16x8Splat` and `I32x4Splat` for i32 inputs, `I64x2Splat` for i64, `F32x4Splat` for f32 and `F64x2Splat` for f64.
Recovery emits the corresponding operation such as `(i8x16/splat p0)`.
Narrow integer splats keep the low bits.
Floating-point splats preserve signed zero and NaN payloads.

### SIMD lanes and byte permutations

Lane instructions carry one immediate byte.
Match `(I8x16ExtractLaneS lane)` or `(I8x16ExtractLaneU lane)` for signed or unsigned extraction.
The same suffixes apply to i16x8.
Other shapes use a single extract case such as `(F32x4ExtractLane lane)`.
All six shapes have a replacement case such as `(I64x2ReplaceLane lane)`.
Recovery emits a literal index between the vector and the replacement scalar.
Narrow extraction returns i32, so test the sign bit by observing the full i32 before narrowing.

`(I8x16Shuffle mask)` holds 16 bytes.
Each index selects a byte from the left vector (0–15) or the right vector (16–31).
Duplicates are valid.
A complete mask with an invalid index reports `InvalidLaneIndex` at the first bad byte.
A single lane outside its shape uses the same error.
Truncated immediates report `Read (UnexpectedEnd end)`.
Only the subopcode uses LEB128.

`I8x16Swizzle` and `I8x16RelaxedSwizzle` take both vectors from the stack.
Standard swizzle produces zero for indices above 15.
Compare relaxed swizzle on indices below 16 when checking exact output across engines.

### SIMD comparisons

Match `(LaneCompare shape comparison)` for all 48 comparison instructions.
Shapes are `I8x16`, `I16x8`, `I32x4`, `I64x2`, `F32x4` and `F64x2`.
All support `Eq`, `Ne`, `Lt`, `Gt`, `Le` and `Ge`.
Integer shapes up to 32 bits also support `LtU`, `GtU`, `LeU` and `GeU`.
Recovery emits a vector mask.
A true lane has every bit set.

### SIMD arithmetic and conversions

The reader groups operations by their operand and result types.
The lane shape is the prefix of the dX call.
For widening and narrowing it describes the destination lanes.

| Instruction pattern | Stack inputs in source order | Recovered example |
|---|---|---|
| `(LaneUnary shape op)` | one vector | `(i32x4/widen-high-unsigned v)` |
| `(LaneBinary shape op)` | two vectors | `(i16x8/add-saturating a b)` |
| `(LaneShift shape op)` | vector, i32 count | `(i64x2/>>> v count)` |
| `(LaneReduce shape op)` | one vector | `(i8x16/bitmask v)` |
| `(LaneTernary shape op)` | three vectors | `(f32x4/relaxed-mul-add a b c)` |

Unary, binary, shift and ternary operations produce vectors.
Reductions produce i32.
The reader emits `(if (i16x8/all-true v) 1 0)` for the predicate and keeps the bits of `bitmask` unchanged.
Relaxed instructions retain their relaxed spelling.
For exact comparisons across engines, use inputs with a single permitted result, including exactly representable multiply-adds and all-zero or all-one selection masks.

### Testing vector recovery

Group related operations as named exports of one module.
Use `wasm/all-declarations` to recover the group, compile once and compare each export by name.
Include less-than, equal and greater-than inputs alongside signed zeros and NaNs.
With only unordered or equal lanes, swapping the operands can pass unnoticed.

Run `tests/run-wasm.sh simd-recovery` for execution checks or add `wasm-bodies` for padded encodings and malformed immediates.
The broader `wasm-interface` group runs the same execution checks.
Add arithmetic fixtures to [simd-recovery.mjs](../../../../tests/simd-recovery.mjs).
To check a vector result from JavaScript, import the recovered function into a small Wasm module and store its result with `v128.store`.
Compare all 16 bytes with the original module.
Use different values for each operand to catch reversed arguments.

After extending `Instruction` or `ExpressionError`, run `tests/run-wasm.sh wasm-bodies` even for a diagnostic-only change.
The embedded dX helpers `report-instructions` and `expression` in [wasm-sections.mjs](../../../../tests/wasm-sections.mjs) match those enums exhaustively.
Assign a distinct report value and assert it on a fixture.

When adding support for a Wasm instruction, search `tests/cli*recovery.mjs` for the WAT mnemonic as well as the dX spelling.
A whole-module failure test may use that instruction in an unexported helper.
Check that the helper now survives whole-module recovery, that a named selection can omit it and that another unsupported case still exercises the original error.

## Recovering a function

Parameter names in recovered declarations come from local-name metadata, indexed once for the entry and its reachable helpers.
For example, a subtraction can recover as `(i32/- right left)` when the binary reads parameter 1 before parameter 0.
Recovery accepts unqualified identifiers, including Unicode names.
It uses `p` followed by the original index for missing names, later duplicates, spellings outside its identifier subset and names reserved for generated code.
A malformed local-name map restores positional names throughout the recovery.
Standalone `wasm/expression` uses positional parameters.

Local names share the parameter namespace.
The earliest eligible slot in Wasm index order keeps each name.
The first assignment can appear as a named immutable binding even inside a block.
Later writes preserve values already on the operand stack.
When a local needs mutable storage across control flow, the cell carries its name.
A default-initialized named i32, i64 or supported nullable GC local can appear in the outer binding group.
The source compiler may inline unnamed values.

Use `(wasm/all-declarations bytes)` to recover every local function and export.
The reader schedules definitions in function-index order and writes each body once, including unused helpers.
A local function can use a standalone function type with or without a parent, a member of a [group of function types](#groups-of-function-types), a [recursive continuation’s callback](#recursive-functions-and-continuations) or the function type of a [record with a recursive callback](#records-with-recursive-callbacks).
It can also share a group with [records and arrays](#functions-with-records-and-arrays).
An unsupported body fails the whole request.
Named export selections can omit an unrelated unsupported body.
Recovered definitions are private, and multi-value modules declare `(module/exports explicit)` so `std/pair` dependencies do not add host exports.
All supported imports retain their binary order, including unused functions, globals, tables, tags and memories.
The full reader also reconstructs unreferenced local globals, memories, tables and tags.
It preserves the IEEE bits of local f32 and f64 constants and all 16 bytes of a v128 constant.
A recovered vector initializer uses `(v128/literal [ ... ])` in Wasm lane order.
It emits integer cells in dependency order and preserves supported null, i31 and typed function reference initializers.
An unsupported private global fails filename-only recovery before the command writes source.
Each kind starts its local indices after its own imports.
Table initializers can refer to private functions.
A repeated host field triggers one lookup per import.
The host must supply each global with the required value type and mutability, each memory or table with compatible limits and each tag with its declared signature.
Active element segments can install functions into an unexported imported table, including when there are no exports.
Their order and bounds traps are observable during instantiation.
The returned text for an anonymous empty module is empty dX source.

Use `(wasm/declarations bytes (array/literal text/T "increment" "read"))` to recover named exports together.
Select functions, globals (numeric, vector or supported reference types), linear memories, reference tables and tags.
Each can be local or imported.
Tag aliases preserve exception identity and payload order.
The reader writes ordinary final signatures inline, including suspension tags with multiple reply values.
For an open, derived, self-recursive or grouped function it preserves the [named tag signature](wasm-interop.md#named-tag-signatures) with `:wasm/type`.
A local tag can use a stable signature even if another function in its group mentions a record without a package identity.
Importing or exporting the tag still requires stable signatures throughout the group.
Two functions with the same parameters and results occupy distinct positions within a group.
The [link tests](../../../../tests/cli-recovery.mjs) verify that selecting the wrong position still fails to link.
`TagSection` reports a malformed descriptor at a byte offset and `UnsupportedTag` identifies an unsupported tag index or type.
Any of these can be selected on its own.
An exported table retains its supported initializer, active elements and limits.
An indirect call observes a slot replacement made through any export of that table.
Names for one global share storage, including after a host write.
Memory exports preserve limits, sharing, address width and active data covered by the reader.
The returned source defines each reachable function and shared global once.
It emits export labels in request order.
Repeating a name emits one label, and two labels for the same function preserve its identity.
If the binary declares a start function, the recovered module calls it once during instantiation.
Local starts bring in their dependencies, and imported starts use the original host binding.
A startup trap prevents instantiation.
An invalid start index, signature or payload gives `StartSection` with the payload offset.
An empty selection gives `EmptySelection`.
An unknown label, out-of-range index, unsupported signature or malformed export kind fails the entire selection.

The body reader decodes `try_table` with its block type, ordered catch clauses and nested instructions.
Tag indices and label depths are separate immediates.
Declaration recovery emits a dX `try` with tagged catches and an optional final `catch/all`.
Repeated tagged catches retain their original order.
Clauses after the first `catch_all` or `catch_all_ref` still undergo label, tag and payload checks but generate no handlers.
A selected export needs no imports used only in those omitted clauses.
The depth in each catch counts labels enclosing the try table, starting at zero.
Branch instructions inside the protected body also see the try table’s own label.
Catches check the payload against the destination label.
Scalar i32 and i64 payloads are supported within the existing block and function layouts.
A reachable `catch_all_ref` emits a `catch/all` with an exception binding and transfers that reference to the enclosing label.
A Wasm `throw_ref` emits `rethrow`.
A tagged `catch_ref` emits `catch/ref`, binding the payload first and the original exception last.
A two-result block can receive different types, for example an i64 payload followed by a nullable exception reference.

The body reader also decodes a legacy exception block as `(LegacyTry type body handlers)`.
Each `wasm/LegacyCatch` holds an optional tag index and its instructions.
A missing tag marks the final `catch_all`.
Repeated tagged handlers retain source order.
A handler starts with only its tag payload while the protected body starts with the block parameters.
The body and handlers share the original result label at depth zero.
An exception thrown by a handler skips the other handlers of that same try.
A try without handlers behaves like a block.

Recovery emits the ordinary dX `try` and `catch` forms, which compile to modern `try_table` instructions.
A misplaced catch or a handler following a catch-all reports `InvalidCatchClause` at the delimiter.
Recovery checks tag indices and rejects result-bearing tags even in skipped legacy catches.
Selecting an export still drops imports used only in a skipped handler.
Legacy `rethrow` and `delegate` remain unsupported.

For `return_call`, `return_call_indirect` and `return_call_ref` under a handler, a labeled block carries the evaluated arguments and any dynamic target out of the protected expression.
The call runs outside all handlers in the current function.
An ordinary call followed by `return` still runs inside the handler.

A reachable Wasm `throw` recovers as `(throw tagN operands...)`.
Declaration recovery includes the exception tag even when its only use is a throw.
Integer payloads retain their widths, and calls producing payload values execute once in source order.
A trapping operand skips later operands.
The instruction reader also reports a truncated tag index within a function body.

Use `(wasm/declaration bytes name)` to recover standalone dX source for one supported export.
For a local function, the reader also recovers the definitions it calls.
The source uses eligible unqualified ASCII function debug names for definitions, direct calls, references, table elements and imported function bindings.
The lowest Wasm index keeps a duplicate name.
Missing, reserved or conflicting spellings fall back to `f` followed by the function index.
Parameters that would shadow a selected function name use their positional spelling.
External import and export labels keep their exact original text, including quotes and Unicode.
Compile each returned source as its own module.
A function re-export retains its original host module and field and uses the imported function index directly.
Imports can have zero, one or multiple results, including mixed scalar widths.
Signature recovery for a re-export is independent of the instruction support for calls inside a recovered body.
An [exact function import](wasm-interop.md#host-function-imports) retains `:wasm/exact` after any `:wasm/type` annotation.
The named type preserves open declarations, parents and supported recursion groups.
An immutable non-null [function global](wasm-interop.md#module-globals) with an exact heap type also retains `:wasm/exact` on its import or definition.
Its initializer must supply the same exact type, including the position within a recursion group.
The reader rejects a proper subtype even when the parameters and results match.
Immutable [record and array globals](wasm-interop.md#module-globals) carry `(:wasm/exact T)` in the value type, optionally wrapped in `Nullable`.
Their initializers can allocate the matching heap, supply a compatible null or copy an earlier immutable global.
An exact read retains the declared heap and nullability.
Mutable exact globals and nullable exact function globals remain unsupported.

For a supported indexed target, the reader preserves an exact dynamic test or cast with `:wasm/exact` before the target type.
The same check reconstructs the matching path of `br_on_cast` and `br_on_cast_fail`.
A known proper subtype still needs the runtime test against its exact parent.
Successful exact casts, parameters, results and locals keep `(:wasm/exact T)` for [records and arrays](wasm-interop.md#exact-record-and-array-references) and [native functions](wasm-interop.md#exact-function-references).
The reader resolves duplicate layouts to the same canonical slot and preserves nullability and recursion group position.
The reader also preserves exact slots inside supported callback signatures and native result vectors.
An exact child reference can widen to its ordinary parent but cannot stand in for an exact parent.
The reader annotates a direct `struct.new`, `struct.new_default` or array construction with `as` when the function result, current control result or immediately assigned local calls for the same exact heap.
A later argument, another field initializer or a computed fill count can separate the allocation from its use.
If a reachable call argument or aggregate initializer requires the exact type, the reader renders the decoded body again with that constructor annotated.
The same rule applies to field, array and table writes.
Direct, indirect and reference calls use the parameter type at the call site, including in tail position.
The reader checks the call site signature even when the callee is known to accept a wider parameter.
Constant initializers keep the annotated constructor inline.
The allocation supplies the exact type without an extra cast.
Storing it in an ordinary local discards that information.
Function constants and native function global reads expose the ordinary dX callback type.
Recovery rejects an exact result supplied by an ordinary reference, including a bare `ref.func` or a read of an ordinary global.
Exact continuation references in signatures, exact function tables and segments and casts that lack a representable runtime identity remain unsupported.
`UnknownExport` carries the missing label.
Run `./dx recover FILE EXPORT` to write the standalone source to stdout.

Direct function declarations and imports can mix i32, i64, f32 and f64 parameters.
A declaration names them in Wasm order, for example `[(p0 i64/T) (p1 i32/T)]`.
Local reads, writes and tees retain the parameter type, including assignments inside branches.
Direct calls and tail calls validate each argument at its declared width.
Each field of a multi-result call can independently be a number, an erased or typed callback, an exception reference or a supported abstract GC reference (`any/T`, `none/T`, `eq/T`, `i31/T`, `structref`, `arrayref`).
Reference fields retain nullability.
For example, a nullable unary callback followed by an i64 becomes `(pair/T (Nullable (FnRef i32/T i32/T)) i64/T)`.
Use the [callback signature rules](#references-elements-and-calls) for parameter and result types.
Any result can also hold a [supported mutable array](#struct-and-array-instructions).
A record or declared array returned directly among several native results can use a [checked structural layout](#struct-and-array-instructions).
Selected functions export all native results in declaration order.
A tail call checks every result type.

Use `(wasm/expression bytes body signature)` to recover dX source for a function body with scalar i32, i64, f32 or f64 parameters.
A float local defaults to positive zero.
Local reads, assignments and direct calls retain its width and bits, including a NaN payload.
A literal or a constant integer reinterpreted at the same width can initialize a fresh mutable local at function scope.
The reader retains the raw bits in `f32/from-bits` or `f64/reinterpret-i64` and keeps later writes in place.
A single result may be either float type.
Supply its `wasm/CodeBody` and `wasm/FunctionType` from the same module.
Parameters are named `p0`, `p1` and so on.
For example, reading two parameters and adding them produces `(i32/+ p0 p1)`.
For a reachable `global.get`, the reader resolves the index in the supplied module.
It emits a known immutable i32 value directly in the recovered expression.
An i32 initializer may combine signed literals and earlier immutable i32 globals using wrapping addition, subtraction and multiplication.
Each operation requires two operands, and the final stack must contain one value.
Chains rooted in a literal recover that literal.
Expression-only recovery reports `Imported` with the original import’s global index.
Standalone declaration recovery emits the i32 imports and derived global initializers that the function uses.
A read of a mutable imported i32 global emits an `import/global (mut ...)` declaration and reads the host cell each time the function runs.
A reachable `global.set` writes that cell at the original instruction position.
Earlier reads retain their values, and a later trap preserves the completed write.
Import module and field names are preserved.
Mutable sources, wrong-type sources and self or forward references are rejected.
Imported globals precede defined globals.
The reader can traverse numeric literal initializers of all four scalar widths up to the referenced global.
A locally defined mutable i32 global retains its initializer and its own cell in each rebuilt instance.
Expression-only recovery reports `Mutable` when that declaration is needed.
Other value types and unsupported initializer expressions produce explicit errors.
The reader handles all i32 comparisons, including the unary zero test and signed and unsigned ordering.
A Wasm comparison produces an integer.
The recovered dX spells that conversion explicitly, for example `(i32/+ (if (= p0 p1) 1 0) 7)`.
A comparison, reference predicate or SIMD truth test already produces zero or one.
If the next instruction is an unhinted `if (result i32)` with only `i32.const 1` and `i32.const 0` in its respective arms, recovery keeps just the predicate conversion.
This prevents another conditional from appearing on every rebuild.
Recovery preserves general i32 conditions, reversed arms, branch hints and frequency annotations.

The body reader preserves the value type of a typed `select` as `(TypedSelect ty)`.
It requires exactly one type and reports an invalid count at the start of the encoded count.
Untyped numeric `select` requires two candidates of the same scalar type.
Typed numeric `select` requires both candidates to match its i32, i64, f32 or f64 annotation.
Both forms require an i32 condition and reconstruct as `(select first second (!= condition 0))`.
When the condition is already `x != 0`, recovery uses `x` directly in this test.
It still checks the operands at the comparison and evaluates both candidates before the condition.
A reference selection can declare eq, i31, struct or array as its heap type.
Recovery widens each candidate to the declared type and preserves the selected object.
An unselected operand that traps prevents the condition from running.
Declaration recovery also supports a typed select between callbacks with matching numeric signatures.
The declared reference type determines the nullability of the result.
Both candidates are evaluated before the condition, including a candidate that traps.

Standalone declaration recovery follows direct calls to locally defined functions and ordinary imported functions with numeric or supported reference parameters and multiple supported results.
A multi-result call binds its fields once, even when the caller discards them all.
The last field is on top of the Wasm stack.
A call with no result emits a unit-returning import and consumes only its arguments.
It emits each reachable local function once under a private name derived from its original function index.
Shared helpers, self-calls and mutual calls use the same definitions.
Imports retain their original module and field names.
Calls execute in Wasm order even when a result is discarded.
A direct `return_call` can target a local function or an import with matching results, including mixed numeric pairs.
A native multi-result export forwards all results through tail calls, including calls that cross a Wasm module boundary.
Earlier operands still run, and the decoded suffix is unreachable.
Expression-only recovery reports `UnsupportedCall` at a reachable call, since the import requires a declaration.

A reachable `return` takes the top i32 value after evaluating earlier stack operands.
Reconstruction emits `(return value)` and omits later instructions from the dX source.
The reader still decodes the entire body through its final `end`.
A reachable `unreachable` evaluates pending operands in order and then emits `(trap)`.
A `nop` emits no expression.
A Wasm `drop` reconstructs using `do`.
When an earlier value survives the drop, a local binding saves it before the discarded computation runs.

Standalone declaration recovery also accepts nullable and non-null typed callback parameters in any position.
Use the [callback signature rules](#references-elements-and-calls) for parameter and result types.
A recovered import or private helper retains those parameter types through ordinary and tail calls.
Parameter reassignment uses the declared type and preserves earlier reads.

Expression and declaration recovery accept no results, one scalar numeric result, or two independently typed scalar numeric results.
Declaration recovery also accepts a typed callback result and preserves its nullability.
A direct call evaluates the producing function once.
The caller can invoke the returned callback, pass it onward, or return it to the host.
A tail call may widen a non-null result to nullable.

For multiple results, declaration recovery imports `std/pair`, constructs right-nested pairs in Wasm result order and uses `export/values` to expose the native results.
Expression-only recovery emits `pair/make` and expects the caller to import `std/pair`.
Fallthrough requires exactly the declared stack shape.
An explicit return or branch to the function label takes the top declared results.
A procedure requires an empty stack at fallthrough.
An explicit return evaluates and discards its pending operands.
Procedure declarations use unit and `export/values` to preserve the Wasm signature.

Function bodies recover `global.get` and `global.set` for f32 and f64 cells.
Reads capture the value at the instruction, including across a host call that updates the same import.
A store takes the cell’s exact float type and requires a mutable declaration.
A float initializer may read an earlier immutable float of the same width.
Declaration recovery retains each intermediate global.
Expression-only recovery follows an immutable chain to its original literal bits or reports the originating import index.
A mutable local or an imported cell needs declaration recovery.

For an immutable local i64 global initialized by `i64.const`, both reader entry points can emit the literal directly.
Declaration recovery also emits imported i64 globals with their original names and mutability and local mutable globals with their literal initializers.
A read before a write retains its earlier value.
Stores require an i64 operand and a mutable destination.
An i64 initializer may also read an earlier immutable i64 global.
Initializers accept nested i64 addition, subtraction and multiplication.
Literal operands fold with 64-bit wraparound.
Import-dependent arithmetic is emitted in operand order.
Chains rooted in a literal fold to that value.
For chains rooted in a host import, declaration recovery emits the import and expression-only recovery reports its index.

Non-null callback, continuation and supported GC locals require a successful `local.set` or `local.tee` before `local.get`.
Parameters enter initialized.
A write counts in the current control frame and its descendants.
It cannot justify a read in a sibling arm or after the frame ends, even for a constant condition.
A premature read produces `UninitializedLocal` with the original index.
Keep this check separate from runtime storage.
A nullable cell can hold a value across branches without establishing that a write occurred.

Local indices start after the parameters.
A read before the first write reconstructs as `0` for an i32 local or `(i64/literal "0")` for an i64 local.
A nullable eq, i31, struct, array, erased callback, typed callback or continuation local starts at null on every invocation.
A first null assignment at function scope can initialize a fresh cell after the reader checks that the source heap type fits the declared local.
Writes to parameters and resets inside loops or branches remain explicit.
A read of a reference preserves object identity across later assignments and branches.
Both `local.set` and `local.tee` update the local, and `local.tee` also leaves the value on the stack.
In bodies with writes, computed values use sequential `let/*` bindings.
An earlier stack operand keeps the value it had before reassignment, and a computation can still trap when its stored result goes unused.

Top-level writes alone need no mutable cell.
A single nested assignment also stays immutable when every read follows it within its scope.
That scope includes the rest of its block, loop, protected body, legacy handler or conditional arm and any nested bodies there.
On loop reentry the assignment executes again before any such read.
For a local assigned inside control flow, a second write, an earlier read or a read outside the assignment’s scope requires a per-invocation cell.
This check includes parameters and decoded instructions in unreachable code.
An initial i32, i64 or v128 literal assigned at function scope can seed a fresh cell directly.
A parameter, a cell already in use or a write nested inside control flow keeps its separate assignment.
Non-null locals still require initialization on every path to a read.
The reader handles local declarations as counted groups.
Accessing a local with an unsupported type reports `UnsupportedLocalType`, and an out-of-range index reports `UnknownLocal`.
Both errors carry the original unsigned index in an i32.
Missing operands and a final stack with the wrong result count are also rejected.

## Blocks, loops and conditionals

The instruction cases `(BrOnCast offset depth source target)` and `(BrOnCastFail offset depth source target)` report the absolute offset of the GC opcode prefix and the unsigned label depth.
The descriptor variants `BrOnCastDescEq` and `BrOnCastDescEqFail` carry the same fields.
Both type fields are `wasm/RefType`.
The flags byte sets source nullability in bit 0 and target nullability in bit 1.
A reserved bit produces `InvalidCastFlags` at that byte.
The reader decodes the immediates independently of label arity.
For ordinary casts of a known null, source recovery takes the success path exactly when the destination is nullable.
It checks the encoded types and the label arguments before folding the branch.
The failure path carries the source heap type.
A block returning two nullable equality references recovers as a `(pair/T (Nullable eq/T) (Nullable eq/T))` and preserves the earlier operand.
For a runtime equality reference with an abstract eq, i31, struct or array target, recovery emits a conditional branch using `ref/test`.
The matching path yields the checked reference.
When a nullable target matches all nulls, the other path carries a non-null equality reference.
Both paths reuse the evaluated operand.

`RefI31`, `I31GetS` and `I31GetU` recover as `i31/from-i32`, `i32/from-i31` and `i32/from-i31-unsigned`.
Extraction from a nullable i31 emits a non-null check.
The check still runs when the result is discarded.

The decoded cases `(BrOnNull opcode-offset depth)` and `(BrOnNonNull opcode-offset depth)` carry the absolute opcode offset and unsigned label depth.
For `br_on_null`, null consumes the reference and branches with the label arguments beneath it.
Fallthrough retains the non-null reference and those arguments.
Recovery resolves a known null or known function directly.
A nullable callback global produces a run-time null test with any original branch hint.
A mutable global read uses its value at the original instruction.

For `br_on_non_null`, the taken edge supplies a non-null reference after any other label arguments.
The target can accept a function, external, GC, exception or continuation reference.
A null falls through with the reference removed and the earlier arguments still on the stack.
Even a literal null must match the target heap and all preceding arguments must have the expected types.

Declaration recovery accepts a single callback result on a block, including an indexed block signature.
Use the [callback signature rules](#references-elements-and-calls) for parameter and result types.
The recovered block has result type `(FnRef ...)` or `(Nullable (FnRef ...))` according to the Wasm declaration.
Its result can feed a subsequent `call_ref`.

The reader exposes `(Block block-type body)` and `(Loop opcode-offset block-type body)`.
The loop offset is the absolute byte position of the opcode.
Declaration recovery uses it to restore [loop frequencies](wasm-interop.md#loop-frequency) on surviving loops.
A loop simplified to a straight-line expression loses its hint.
An `end` closes the innermost construct.
An `else` must belong to the immediately enclosing `if`.
Blocks and loops accept mixed numeric, vector and supported reference parameters.
Loop backedges check the type of each input slot independently of the loop result.
Each construct can return multiple supported numeric or reference values.
The reader checks each result position separately.
Three or more results use right-nested pairs in declaration order.
Function signatures use the same ordering.

A labeled block carries its declared result type.
When the reader removes the label of a multi-result expression, it keeps the type with an explicit `as` around the whole expression.
For example, `(as (pair/T i32/T i64/T) (return 42))` supplies both types to the surrounding destructuring even though the return leaves the function before it can produce a pair.
The same rule covers a conditional with an early exit in each arm.

A branch carrying an i64 to the block or function label checks its width, as does normal fallthrough.
When compiling an expression recovered from a multi-result scope, import `std/pair` even if the enclosing function returns a scalar.
Standalone declaration recovery adds this import automatically.
An indexed loop takes its initial values from the enclosing stack and its next iteration’s values from the taken backedge.
All backedge arguments refer to the current iteration, so two slots can exchange values.
An untaken backedge leaves those arguments on the stack.
The reader exposes `(Br depth)` and `(BrIf opcode-offset depth)` with the unsigned Wasm label depth.
Recovery reads the likelihood at the original opcode offset and uses it on the dX conditional guarding the transfer.
A likely taken branch becomes `if/likely` for both a loop backedge and a block exit.
Depth zero targets the innermost construct.
A block or conditional exit carries its declared results in order.
A loop branch restarts its body.
A branch to the function label returns.
An untaken `br_if` consumes only its condition and leaves its branch arguments on the stack.
`(BrTable depths fallback)` preserves the ordered case depths and the default depth.
Recovery emits an i32 match on the selector.
An out-of-range unsigned selector takes the default, including when there are no cases.
All destinations must take the same number of operands.
Each destination checks the original operands independently and widens references to its own declared types.
For example, the following module sends a non-null i31 value to either an inner `eqref` block or an outer `anyref` block.
Changing the inner result to `externref` or removing that result makes the branch invalid.

```dx
(import std/wasm)

(test "branch table destinations accept different supertypes of an i31"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 6 1 96 1 127 1 110
    3 2 1 0
    7 8 1 4 112 105 99 107 0 0
    10 23 1 21 0 2 110 2 109 65 12 251 28 32 0 14 1 0 1 11 26 208 110 11 11)
    (and
      (match (wasm/declaration data "pick") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 38 111)
        (match (wasm/declaration data "pick")
          ((Err (Expression (BranchTypeMismatch 0))) true)
          (_ false)))
      (do
        (byte-array/set data 38 64)
        (match (wasm/declaration data "pick")
          ((Err (Expression (BranchTypeMismatch 0))) true)
          (_ false))))))
```

A reachable depth outside the enclosing labels reports `UnknownLabel`.
A block body starts with its declared operands in their original order.
Values below those operands remain on the enclosing stack.
A loop that reaches its end falls through after one pass.

Declaration recovery restores [function priorities](wasm-interop.md#function-priorities) from `metadata.code.compilation_priority` before the code section.
The section uses absolute function indices and offset zero.
Only function imports contribute to the index base.
Recovery reads at most two unsigned words inside each length-delimited payload and skips future fields.
It ignores nonzero offsets and discards the priority map on malformed lengths, duplicate function priorities or invalid indices.
Selecting a subset of exports can change the indices, so recompile the declarations to generate fresh metadata.

The reader records direct calls as `(Call opcode-offset index)` or `(ReturnCall opcode-offset index)`.
Both carry the absolute byte offset of the opcode and the target function index.
Declaration recovery restores [call frequencies](wasm-interop.md#call-frequency) from `metadata.code.instr_freq` at matching offsets.
The offset in the section starts at the function’s local declaration vector.
Recompute it after emitting locals, spills and expanded function indices.
A hint on the immediate following an opcode must never attach to that call.

Declaration recovery reads [predicted call targets](wasm-interop.md#predicted-call-targets) from `metadata.code.call_targets`.
Each payload contains pairs of unsigned LEB128 function indices and percentages.
The reader checks the payload boundary, distinct indices and the total percentage.
It uses declarations retained by executable dependencies and compares their signatures with the invocation.
A later definition can supply a prediction without changing which functions are selected.
When a known reference becomes a direct call, only the frequency remains applicable.

The body reader represents a nested conditional as `(If opcode-offset block-type then-arm else-arm)`.
The opcode offset is absolute within the original module.
Expression and declaration recovery use this position to restore `if/likely` and `if/unlikely` from body-relative branch hints.
Both paths also restore `:frequency` at the same opcode from `metadata.code.instr_freq`.
The decoder reads the sections independently so a truncated section leaves the other hint intact.
Each payload must be a single byte and a direction must be zero or one.
Its block type can be empty, a single value type, or a type index.
The optional else arm distinguishes an absent else from an explicitly empty arm.
Only the outer function terminator appears as `End`.
An `if` with numeric, vector or supported reference parameters reconstructs as a dX `if`.
Its block signature may name a module type index.
A zero-result arm must fall through with an empty stack or exit early.
Both arms start with the same input values, evaluated before the condition.
An omitted else passes its inputs through and requires each declared input type to fit the corresponding result.
A narrow operand passed to a wider input slot cannot justify a narrower result.
The condition runs once.
Only the selected arm executes its calls, writes, returns or traps.
Each conditional arm has its own scope, so a local assigned in one arm and read in the other needs a cell.
Unsupported block signatures report `UnsupportedControl`.

This module takes an `externref` and an i32 condition.
Its second signature describes the input and result of the `if`.
The true arm drops the reference and produces null.
The implicit false arm returns the same reference.
Changing byte 19 from `externref` to `funcref` makes the input incompatible at the third instruction.

```dx
(import std/wasm)

(test "a conditional checks its reference input before either arm"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 12 2 96 2 111 127 1 111 96 1 111 1 111
    3 2 1 0
    7 7 1 3 114 117 110 0 0
    10 14 1 12 0 32 0 32 1 4 1 26 208 111 11 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 19 112)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedOperandType 2))) true)
          (_ false))))))
```

## Concrete record and array globals

Recovery retains the type of a [record or array global](wasm-interop.md#module-globals) across imports, exports, reads and writes.
Initializers support a compatible null or a read of an earlier immutable global.
A child global can supply a reference to any declared ancestor, including through intermediate aliases.
Recovery emits an explicit `as` view and retains the original allocation when selecting only the alias.
A nullable source requires a nullable destination.
Mutable global imports still require the exact declared reference type.
A read of a mutable global captures the reference at the instruction, even if a later write replaces the global before the reference is used.
The standalone `gc-recovery` checks compare sharing through table defaults, global aliases and selected exports.
[Table defaults and segment entries](wasm-interop.md#allocating-table-entries) use the same constructor checks as globals.
Validate a constructor against the declared segment type before widening it to an active table’s slot type.
An erased destination such as `eqref` could otherwise hide a mismatch between two concrete record types.
The reader recovers `struct.new`, `struct.new_default`, `struct.new_desc` and `struct.new_default_desc` in global initializers, including nested records, integer arithmetic and exact floating-point bits.
It checks field types and retains earlier immutable dependencies when selecting one export.
Global initializers also support `array.new_fixed`, `array.new` and `array.new_default`.
Repeated reference values retain their identity and empty literals keep their element type.
When a record or array contains `ref.func`, selecting an export follows the callback and the globals it reads.
A callback can read the global that contains it without duplicating the function or the global.

## Concrete record and array tables

The reader emits a visible record or array declaration for a [concrete table](wasm-interop.md#concrete-record-and-array-tables) or element segment.
Equivalent Wasm layouts share the recovered declaration.
A copy preserves the object reference and a write through either alias changes the shared object.
The reader checks typed null initializers against the declared element layout and preserves nullability on reads.
Run the standalone `gc-recovery` checks to exercise both directions of linking between original and recovered modules.

## Exception reference tables

The reader maps `exnref` to `(Nullable exception)` and `(ref exn)` to `exception`.
Both `ref.null exn` and `ref.null noexn` give a null exception reference.
The `none` heap belongs to a separate hierarchy.
Keep the table’s nullability on import and export, including when selecting a table with an immutable imported global as its initializer.

See [exception reference tables](wasm-interop.md#exception-reference-tables) for dX syntax.
Run `tests/run-wasm.sh gc-recovery` to check saving, copying, growing and rethrowing.
Use a second tag with the same signature to distinguish tag identity from payload compatibility.
Keep the exception inside Wasm and compare the handler’s result.

## Equality reference tables

The reader recovers tables of either index width over the abstract `any`, `eq`, `struct`, `array` and `none` heaps.
The [null-only type](types.md#null-only-internal-references) preserves `nullref` as `(Nullable none/T)` across tables, globals, signatures and aggregate storage.
A global of this type accepts `ref.null none` and rejects `ref.null eq` because the initializer’s static heap is wider.
Use `any/T` for `(ref any)` and `(Nullable any/T)` for `anyref`.
Recover widening to the any heap with `any/of-ref`.
Reject `ref.eq` on these slots until narrowed, even for two `ref.null any` operands.
A nullable `eqref` slot becomes `(Nullable eq/T)`.
A non-null `(ref eq)` slot becomes `eq/T`.
The corresponding abstract struct and array types are `structref` and `arrayref`.
These names describe the heap.
Nullability always uses `Nullable` in dX.

For active segments, check each initializer against the segment type before widening it to the destination table type.
For example, a segment of `structref` values may initialize an `eqref` table.
An array reference in that segment must still fail.
Keep a passive segment’s own type because several tables or arrays can use it.
The [executable examples](wasm-interop.md#equality-reference-tables) compare references at the same nullability and use an array with stable runtime identity for the concrete cast.

Run `tests/run-wasm.sh gc-recovery arrays` to check original and rebuilt providers and clients in both directions.
Include a provider with a narrower element type and the same limits to test import invariance independently of table size.

## Packed integer tables

The reader maps `i31ref` tables to `(Nullable i31/T)` and `(ref i31)` tables to `i31/T`.
It keeps null distinct from packed zero and preserves the low 31 bits when packing a word.
An initializer can use `ref.i31` after an i32 constant, an immutable imported global read or constant addition, subtraction and multiplication.
A segment may also reference immutable local globals.
Selecting a table by its export name retains the globals needed by its initializer and active segments.

See [packed integer tables](wasm-interop.md#packed-integer-tables) for dX syntax.
Run `tests/run-wasm.sh gc-recovery cli-recovery` to compare original and reconstructed providers and clients.
Check the same passive segment in a table and an array when changing element widening.

## External reference tables

The reader recovers `externref` tables as `(Nullable extern/T)` tables and `(ref extern)` tables as `extern/T` tables.
Selecting an exported table preserves its limits, import binding, initialization and active segments.
A local non-null external table needs a seed from an immutable imported global.
Active and passive segments can also read immutable local external globals.
Active offset expressions must match the table index type.

Recovered reads, writes, growth, fills and copies preserve handle identity.
A non-null entry may flow into a nullable slot.
The reader emits `ref/nullable` when a global read needs widening, including when an active segment has a narrower type than its destination.
A nullable segment may contain `ref.null extern` or `ref.null noextern`.
The reader rejects indirect calls through external tables and transfers between external and function tables.

See [external reference tables](wasm-interop.md#external-reference-tables) for dX syntax.
Run `tests/run-wasm.sh gc-recovery cli-recovery` for runtime checks and cross-module linking.

## Active segment offsets

The reader recovers offsets for active element and data segments.
Each offset uses the address type of its destination table or memory, either i32 or i64.
Literals, immutable global reads, addition, subtraction and multiplication must all match that width.
A folded i32 offset prints as an unsigned address, so a negative bit pattern still traps when out of bounds.

Selecting just a table or memory retains imported globals used by the offset, including through local initializers.
Placement depends on the imports at instantiation.
Test the same rebuilt module with different values, overlapping segments and a write past the end.
Use `tests/run-wasm.sh wasm-interface` for both tables and memories.
An invalid offset reports `UnsupportedTable` for elements or `DataSection` for data.

## Function tables

When widening recovery, check both the source compiler and the recovered call.
Reuse `signature-layout` for direct and indirect calls.
Exercise the original and rebuilt consumers against the same independently assembled provider, including a runtime mismatch.
Reject a recursion group if the recovered call would lose its type identity.

Match `(TableSize index)` in a body to read the unsigned table index.
The byte span limits both the prefixed opcode and the index.
Declaration recovery resolves indices in the combined space of imported and local tables.
It emits `import/table` with the original host labels or `table` for a local, preserving limits, signature and nullability.
A 64-bit table has `i64/T` before its element type.
Large bounds use the same exact `i64/literal` bit patterns as memory64.
The slot index in a read, write or indirect call matches the address type of the selected table.
Slot types include `funcref`, `non-null-funcref`, `FnRef` and nullable `FnRef`.
A local non-nullable table needs an initializer.
The reader accepts `ref.func`, matching `ref.null` and `global.get` of an immutable imported function reference.
Selecting just the table includes the required global.
Active element segments then overwrite their slots in module order.
Repeated reads share a declaration.
A read before a host call observes the size before the call.
Unknown indices, unsupported initializer expressions and unsupported table types report `UnsupportedTable index`.
Expression-only recovery also reports this error because it has no table declarations.

Match `(CallIndirect opcode-offset type-index table-index)` or `(ReturnCallIndirect opcode-offset type-index table-index)` for table calls.
Recovery accepts a final, parentless singleton function type or a [named callback](types.md#named-native-callbacks).
A recovered `table/call` or `table/call-values` carries `:wasm/type` for a named callback so its group identity survives even when the table stores erased references.
The [mixed table test](../../../../tests/cli-array-recovery.mjs) invokes both a grouped callback and an ordinary function of the same signature and checks that swapping slots traps.
The [cross-module tests](../../../../tests/cli-array-recovery.mjs) cover imported entries, ordinary dispatch and tail calls with zero or multiple results.
Its parameters and results can mix i32, i64, f32, f64, supported abstract GC references, exception references and typed callbacks.
Parameters and results can also reference arrays whose element types preserve identity across modules.
An array alias used only inside the call stays private.
A direct record or declared array parameter or result can use a [checked immutable layout](#struct-and-array-instructions).
Records and arrays that depend on nominal record identity cannot cross this boundary.
Use the [callback signature rules](#references-elements-and-calls) for parameter and result types.
Nullability is preserved.
Recovery captures Wasm arguments before the slot index to preserve operand evaluation order.
Zero or one result uses `table/call`.
Multiple results use `table/call-values` and right-nested pairs in Wasm order, with the last result on top of the operand stack.
A native tail call forwards the values directly.
The Wasm instruction checks bounds, nullability and the runtime signature.
For a local target with zero or multiple results, recovery writes `(ref/values name)` in element segments and table updates.
Repeated references have the same identity.
If the recovered function is also exported, its `export/values` entry shares that identity.

For a standalone open or derived callback, recovery writes the active segment’s declared type between the offset and the entries.
A child segment can initialize a parent table without changing the parent type seen by readers.
The [callback table tests](../../../../tests/callback-recovery.mjs) check shared updates, null entries and runtime dispatch after two recovery passes.

A mismatched `call_indirect` signature on a typed table is valid Wasm.
When the requested signature and the element type are related by inheritance, the reader preserves the requested type so the runtime can check the chosen entry.
For an unrelated anonymous target, the reader writes an explicit `:wasm/type (FnRef ...)` when both sides have stable runtime identities.
This keeps the actual Wasm bounds, null and signature checks even if the displayed parameters and results agree.
For unrelated named targets or layouts that lack the required identity, the reader preserves operand evaluation, reads the indexed slot for the bounds check and emits a trap.
This fallback can report an unreachable instruction for a null or mismatched slot.
A mismatched `table.copy` is invalid before execution.
See [typed table tests](../../../../tests/table-recovery.mjs) for mismatched imports and observable argument evaluation.
Run `tests/run-wasm.sh gc-recovery`.

Match `(TableGet index)` and `(TableSet index)` for slot access.
A recovered read carries the declared slot type into later instructions such as `call_ref`.
Check stores, growth, fills, copies and segment initialization against that same type.
A transfer can widen a non-null entry into a nullable destination, erase a signature or copy a record into an ancestor slot.
The same ancestry check applies to array copies and initialization from element segments.
For active segments, recovery checks each entry against the segment type before widening it to the table type.
The reader preserves [exact record and array elements](wasm-interop.md#exact-table-elements) on local and imported tables, active and passive segments and typed nulls.
An imported mutable table still requires its declared element type, including exactness and nullability.
Reject narrowing and signature mismatches even when the transfer count is zero.
For example, a function can read a slot, clear it, then write the saved callback into another slot.
Both reads and writes preserve the Wasm bounds trap and its order relative to other writes.

Match `(TableCopy destination source)` to read both unsigned table indices.
The reconstructed `table/copy` takes the destination offset, source offset and count in that order.
Native Wasm copy semantics preserve reference identity and handle overlap even when two imports bind the same host table.
Each offset uses its table’s address type and the count uses the narrower width.
Table recovery emits active segments in their original order, including segments on tables used only during initialization.
Entries may be compact function indices or single `ref.func` expressions.
A nullable `funcref` segment can also use `ref.null func` to initialize or clear a slot.
Unsupported active initializers report `UnsupportedTable`.

Match `(TableInit segment table)` and `(ElemDrop segment)` when reading instructions.
The recovered dX call uses `(table/init table segment destination source count)`.
The destination follows the table width, while the segment offset and count are always i32.
Each referenced passive segment is declared once, and its entries can mix functions and nulls.
Dropping the segment leaves copied slots intact.
Active and declarative segments are empty when a function accesses them after instantiation.
Unknown segment indices and unsupported segment types report `UnsupportedElement index`.
Whole-module recovery retains passive segments with descriptor allocations even if no function accesses them.
A declarative segment with one of these allocations reports `UnsupportedElement` because an empty segment would lose a potential trap at instantiation.

Match `(TableGrow index)` or `(TableFill index)` for table mutation.
Declaration recovery emits `table/grow` or `table/fill` for the same supported tables as `table.size`.
The initializer can be a null in the function heap hierarchy, a declared function with a recoverable signature or a supported typed callback.
The table stores the supplied reference, preserving callback identity.
Growth returns the old size or −1 on failure, with the same width as `table.size`.
Filling zero entries at the end succeeds.
A fill extending past the end traps before writing any slots.

## Atomic memory instructions

Match `(Atomic op field arg)` to inspect an atomic memory instruction.
The argument is a `MemoryArgument` with a memory index, alignment exponent and unsigned offset.
`AtomicOp` distinguishes load, store, add, sub, and, or, xor, exchange, compare-exchange, wait and notify.
Wait32 and wait64 use the full-width fields.
Notify uses `I32`.
The operand-free `AtomicFence` is separate.
Its reserved byte must be zero.
`InvalidFenceFlags` points at an invalid byte.

| AtomicField | Bytes accessed | Value type |
|---|---:|---|
| `I32`, `I64` | 4, 8 | i32, i64 respectively |
| `I32Byte`, `I32Half` | 1, 2 | i32 |
| `I64Byte`, `I64Half`, `I64Word` | 1, 2, 4 | i64 |

The decoder preserves the encoded alignment.
Source recovery requires natural alignment and checks that offsets fit the memory address width.
Updates return the previous field value, zero-extended for packed fields.
Stores and fences have no stack result.
Wait and notify return i32.
A wait timeout is always i64.

Run `tests/run-wasm.sh atomic-recovery` for executable comparisons with memory32 and memory64 and `wasm-bodies` for the raw encodings.
Compare the printed atomic opcodes too.
A single-threaded value test can miss an ordinary load substituted for an atomic one.
Use a zero timeout for deterministic wait tests without a worker.

## Linear memory and data

The body reader represents full-width integer accesses with `I32Load`, `I32Store`, `I64Load` and `I64Store`.
Each carries one memory argument.
A `wasm/MemoryArgument` carries the unsigned memory index, the encoded alignment exponent (`alignment-log2`) and all 64 unsigned offset bits in an i64.
For example, `i32.load $m1 offset=8` from memory index 1 has fields `1`, `2` and `8` at natural alignment.
An omitted memory index selects memory zero.
Reserved flag bits report `InvalidMemoryFlags` at the flags field.
Declaration recovery emits each accessed memory with its address width, limits, sharing and explicit page size.
It emits Memory64 limits above 2⁵³−1 as exact i64 literals.
An access takes an i32 address on memory32 or an i64 address on memory64.
Its opcode determines the value width independently.
The reader emits offsets above 2³²−1 with `i64/literal` to preserve every offset bit.
An imported memory retains its host labels.
A locally declared memory starts with fresh storage on each instantiation.
Active data segments initialize their target in binary order, including memories used only during initialization.
An i32 memory requires an `i32.const` offset.
Memory64 requires `i64.const`, which recovers as an exact signed literal, for example `(data seed heap (i64/literal "7") [42])`.
A mismatched offset width reports a data-section error.
Use `(data seed heap 4 [1 2])` to name an active segment.
Its bytes initialize memory during instantiation, then the segment is empty.
A passive segment such as `(passive-data seed [1 2])` keeps its bytes until `(data/drop seed)`.
Recovered code copies from either kind with `(memory/init heap seed destination source-offset length)`.
Source and destination bounds are checked before any bytes are written.
Dropping a segment twice succeeds, and a zero-length copy from offset zero still succeeds after a drop if the destination is in bounds.
Expression-only recovery reports `UnsupportedMemory` with the memory index.

`F32Load`, `F64Load`, `F32Store` and `F64Store` use the same memory argument.
Recovery emits operations such as `(memory/load-f32 heap :offset 3 :align 1 p)`.
Alignment can be up to four bytes for f32 or eight for f64.
Loads preserve the bits observed at the instruction, including NaN payloads.

Vector loads and stores carry the same memory argument.
For example, match `(V128Load8x8S arg)` for a widening read or `(V128Store32Lane arg lane)` for a single-lane write.
Lane indices follow the entire memory argument, including any explicit memory index and offset.
Recovery preserves the address width, memory index, unsigned offset and alignment.
A lane load consumes both an address and the original vector, then returns a vector.
A lane store consumes the same inputs and leaves no stack value.

Packed i64 instructions carry the same memory argument.
For example, `I64Store16` recovers as `memory/store-i64-as-i16`.
Read the slot with `memory/load-i16-as-i64` for sign extension or `memory/load-u16-as-i64` for zero extension.
An 8-, 16- or 32-bit slot allows alignment up to 1, 2 or 4 bytes respectively.

The body reader exposes `(MemorySize index)` and `(MemoryGrow index)`.
Recovered code reads the current page count with `(memory/size heap)`.
An attempt to grow by `delta` pages with `(memory/grow heap delta)` returns the previous size on success or −1 on failure.
New pages start at zero.
Reads before a grow retain the earlier count, and a grow whose result is discarded still takes effect.
For a Memory64 declaration or import the delta and the page count are i64.
For example, `(i64/low-bits (memory/size m0))` reads the low 32 bits of the page count.
Recovery emits the `i64/T` marker, accepts standard-page limits up to 2⁴⁸ and preserves the shared marker and host import names.

The reader decodes `(MemoryCopy destination-memory source-memory)` and `(MemoryFill memory)`.
Declaration recovery emits `memory/copy` and `memory/fill` for either memory width.
Each copy address has the width of its own memory, and the count has the narrower width.
Fill uses the memory width for its destination and count and an i32 for the byte value.
For `memory/init` only the destination uses the memory width.
The segment offset and count are i32 even on Memory64.
Overlapping copies preserve the original source bytes, and fill uses the low eight bits of its value.
Either instruction traps before writing if a range exceeds the memory bounds.

The body reader represents bulk data instructions as `(MemoryInit data-index memory-index)` and `(DataDrop data-index)`.
Declaration recovery preserves the order of active and passive segments and checks the data-count section against the data section.
Each data instruction in a recovered body needs an index within the declared count, including instructions after an unconditional return.

## References, elements and calls

The self-hosted reader preserves [`nullfuncref`](types.md#null-only-function-references) as `(Nullable nofunc/T)` and `(ref nofunc)` as `nofunc/T`.
An immutable null-only global can initialize a typed nullable callback or an erased nullable function reference.
Calls through a null-only table or reference trap.

Wasm `funcref` and `(ref func)` correspond to dX `funcref` and `non-null-funcref`.
The reader preserves the declared type at assignment and selection.
For example, `(as funcref p0)` can erase the signature of a typed function.
The value keeps its identity when sent through a local, a table or a return value.
A nullable local starts at `(ref/null-func)`.
A non-null local requires definite initialization.
A branch that needs a mutable cell stores it in a `funcref` cell.

For an imported function with zero or multiple Wasm results, a recovered `ref.func` uses `ref/values`.
This keeps the function's identity and native signature in a typed table or after erasure.
A dX `ref/func` reference to a plain zero-result import uses an adapter with one `unit/T` slot.

An erased value supports `ref.is_null`, `ref.as_non_null` and null branches.
A non-null check retains the erased type.
Reject `call_ref` on such a value even if the last write stored a known function.
Use typed callbacks for a known signature.

For an erased function target, the reader writes `funcref` for `(ref null func)` and `non-null-funcref` for `(ref func)`.
The [cast tests](../../../../tests/callback-recovery.mjs) check that the operand runs once and a failing cast traps before the next host call.

For a runtime function reference and a supported indexed function target, recover `ref.test` as `ref/test` and `ref.cast` as `ref/cast`.
The checked result can be called with `call_ref` or `return_call_ref`.
A nullable cast preserves null.
A failed cast traps at its original position, even when its result is dropped.
A test returns zero for an incompatible signature.
Function and equality references cannot cross heap hierarchies.

For `br_on_cast` or `br_on_cast_fail` with an erased function as the declared source, the operand can be an erased reference, a typed callback, a null-only function reference or a `ref.func` instruction.
The reader evaluates it once.
The matching path receives the checked callback.
The other path uses the declared function type and excludes null when the target accepts null.
For example, a failed cast from `funcref` to a nullable callback leaves `non-null-funcref` even if the operand had a known signature.
Separate type indices can describe the same callback, so compare full signatures when checking the branch label.
Earlier label arguments take their declared types on both paths.
If the label widens a typed callback to `funcref`, a later `call_ref` on the fallthrough path needs an explicit cast.
In each entered scope, skipped cast branches still check the declared heaps and label type.
An incompatible fallthrough result at an immediate `return` or `end` reports the position of that instruction, skipping any intervening `nop` instructions.

A dynamic callback can mix i32, i64, f32, f64, v128, eq, i31, struct, array, exception, external reference and erased function parameters and return zero, one or multiple values from those types.
Each reference retains its own nullability.
A non-null struct argument can widen to a nullable eq parameter.
Signature matching still checks the exact heap type and nullability at each position.
Its type must be a final root in a singleton or supported callback group.
For example, a nullable callback with Wasm signature `(param i64 i32) (result i64)` becomes `(Nullable (FnRef i64/T i32/T i64/T))`.
A function returning only an i64 with no parameters has type `(FnRef i64/T)`.
A parameter or the result can also be a typed callback with zero or one result.

For local function signatures and `call_ref` or `return_call_ref`, callback parameters and results can reference an earlier concrete record or mutable array.
The aggregate can occupy a singleton group or belong to an earlier strongly connected group of records and arrays.
The entire group must precede the callback even if only one member appears in its signature.
A record can inherit from an earlier member of its group.
Records and arrays may be open.
A record grouped with its own visitor can also appear in a separate callback with a different signature.
For example, a record with a field of type `(FnRef Node i32/T)` can pass through a callback of type `(FnRef Node Node)`.
For example, a function taking a callback of type `(FnRef Point i32/T)` and a `Point` shares one record declaration between both parameters.
The reader also follows these references through nested callbacks.
Types used only by callback locals remain private.
Ordinary arrays can appear inside imported callback signatures, while records nested in those callbacks still require package identity.
See the [concrete callback tests](../../../../tests/gc-recovery.mjs) for cross-module calls and nullable results.

The reader follows chains of up to 16 signatures, counting callbacks and continuations together.
For example, a function taking a nullable step and returning the same nullable step has this type.

```dx
(FnRef (Nullable (FnRef i64/T i32/T i64/T)) (Nullable (FnRef i64/T i32/T i64/T)))
```

An outer callback can take a relay that accepts and returns a nullable step.
The outer callback, relay and step use three levels.

```dx
(FnRef (FnRef (Nullable (FnRef i64/T i32/T i64/T)) i32/T (Nullable (FnRef i64/T i32/T i64/T))) i32/T)
```

Run `tests/run-wasm.sh callback-recovery` for [nested parameters, results and null traps](../../../../tests/callback-recovery.mjs).
Add `continuation-recovery` for [mixed signatures across modules](../../../../tests/continuation-recovery.mjs).

`SignatureScope` controls type lookup.
Direct declarations can introduce records and array aliases in the enclosing module.
Callbacks at module scope can use standalone function types with or without parents, [groups of function types](#groups-of-function-types), [recursive function and continuation groups](#recursive-functions-and-continuations) or [callbacks in recursive records](#records-with-recursive-callbacks).
Ordinary callback slots can refer to earlier singleton functions, continuations and supported groups of records or arrays.
Records and standalone continuation roots may be non-final among those dependencies.
A recursive callback can also refer directly to its own record.
A function underlying a singleton continuation must precede the continuation.
Within a recursive pair either member can come first.
A continuation and its underlying function occupy one level together.
Each standalone continuation parent adds one level of nesting.
Repeated uses of a named continuation still count against the enclosing signature’s expansion limit.
At level 16, scalar and supported abstract reference slots still work.

To bound the size of the inline types it emits, the reader allows 4,096 units of expansion per enclosing signature.
Each nested function costs one unit plus one per parameter and result.
A [record or array grouped with functions](#functions-with-records-and-arrays) costs one unit plus one per field or element slot.
An earlier callback used as a field or array element also counts its signature expansion at the nested depth.
A parameter or result that refers to another signature also incurs the cost of expanding that signature.
Repeated uses count separately even when the binary shares one type index.
For example, eight callbacks with 511 parameters and no results use exactly 4,096 units.
The enclosing function's own slots do not count toward this limit.
A recursive callback field starts at level one and pays for its signature and each slot.
A reference back to the record ends that branch of the expansion.
Exceeding the depth limit in an exported function signature produces `CallbackDepthLimit 16`.
Exhausting the shared size allowance produces `CallbackSizeLimit 4096`.
Both errors identify the limit in the output of `dx recover`.
These limits apply only to binary recovery.
Handwritten dX can use deeper types.

When checking an inner signature, vary just one parameter width, result type or nullability.
Also test structurally equivalent signatures at different indices.
Use an independent provider and check the returned function by identity before invoking it.

The reader preserves [explicit reference conversions](wasm-interop.md#converting-host-references) in function bodies and constant expressions.
Check the input heap before applying each conversion and the destination type after the last one.
When a constructor has conversions in its fields, only conversions after the final constructor change the result heap.
For example, an array can store `any.convert_extern` of a host object and then cross the host boundary itself through `extern.convert_any`.
The [initializer checks](../../../../tests/gc-recovery.mjs) use an independent Wasm consumer to cast the returned objects and inspect their contents.
Copying the same passive segment twice must preserve the identity of its converted entries.
Global initializers can read earlier immutable globals.
Table defaults can only read immutable imports while element segments can also read immutable local globals.
For active segments, check conversions against the segment’s declared type before widening to the table slot.

The reader maps Wasm `(ref extern)` to `extern/T` and `externref` to `(Nullable extern/T)`.
It preserves nullability in function imports and exports, locals, globals, struct fields and array elements.
The self-hosted reader preserves `nullexternref` as `(Nullable noextern/T)` and `(ref noextern)` as `noextern/T`, including in tables.
A nullable external global initialized with `ref.null noextern` can widen that null to `(Nullable extern/T)`.
The `none` heap belongs to a different hierarchy and cannot initialize this global.
See [opaque host references](wasm-interop.md#opaque-host-references) for the host contract.

The self-hosted reader preserves [`nullexnref`](types.md#null-only-exception-references) as `(Nullable noexn/T)` and `(ref noexn)` as `noexn/T`.
A null-only table can supply entries to a nullable exception table.
The reverse transfer fails static checking.

To test exception references, keep them inside Wasm.
Catch a tagged payload with `catch_all_ref`, pass the exception through the recovered function, rethrow it and check the original tag and payload.
See the `wasm-interface` tests.

A `return_call_ref` can send a reference result to a wider caller.
Recovery widens the reference without adding a runtime cast after the call.
A known function can become a direct `return_call` and a dynamic callback keeps `return_call_ref`.
A known null still has to satisfy the caller’s result type even though execution will trap.

With multiple results, each slot must fit the corresponding slot in the caller.
The reader expresses a widening as a destructuring binding and an ordered pair construction.
The native emitter forwards the original results when the bindings stay in order and all conversions are static.
This also works for `return_call` and `return_call_indirect`.

The following module widens the second result from `eqref` to `anyref`.
Changing the caller’s first result from i32 to i64 makes the call invalid.

```dx
(import std/wasm)

(test "multi-value tail calls check every result slot"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 11 2 96 0 2 127 109 96 0 2 127 110
    3 3 2 0 1
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 17 2 8 0 65 1 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 19 126)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

The following module calls a function returning `eqref` from a function returning `anyref`.
Changing `ref.func` to `ref.null` preserves the static result check.
Changing the caller to return `externref` then makes the call invalid.

```dx
(import std/wasm)

(test "tail callback widening checks the result even for a known null"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 9 2 96 0 1 109 96 0 1 110
    3 3 2 0 1
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 15 2 6 0 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 52 208)
        (match (wasm/declaration data "run") ((Ok _) true) (_ false)))
      (do
        (byte-array/set data 18 111)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

When extending recovery, check each parameter and result position against a separate provider.
Include a mismatch with equal arity, a typed null and an invalid subtype with the same result but a different parameter width.
Confirm the original fails validation and recovery rejects the signature even when the callee would trap.

The decoded instruction `(RefNull heap)` carries a `wasm/HeapType`.
Match `(TypeIndex i)` for an indexed heap, or a case such as `(Eq)` for an abstract heap.
`(RefFunc i)` carries the original unsigned function index as i32.
The operand-free instructions are `(RefIsNull)`, `(RefEq)` and `(RefAsNonNull)`.

In a `wasm/body-instructions` result, match `(RefTest target)`, `(RefCast target)` or `(RefCastDescEq target)` and read `(get target nullable)` and `(get target heap)`.
The heap can be abstract, `(TypeIndex index)`, or `(Exact index)`.
Index resolution belongs to module validation.
The body reader decodes the immediate within the supplied body span.

Select an exported reference global by name just as you would a function.
The reader supports abstract `eq`, `i31`, `struct`, `array`, `extern` and `exn` globals.
It keeps the declared heap type, nullability and mutability even when the initializer is more specific.
For example, a nullable equality reference initialized with a non-null i31 still exports as `(Nullable eq/T)`.
A re-exported mutable import shares its cell with the provider.
A locally declared mutable global gets a fresh cell in each instance.

A global of Wasm type `(ref eq)` initialized with `ref.i31` recovers as an `eq/T` global whose initializer widens the packed value with `eq/of-ref`.
The reader also handles an i31 global and either nullable declaration.
It decodes the i32 initializer up to the packing instruction and retains immutable import dependencies.
Reading a mutable global captures its value at that instruction, so a later write cannot change the saved reference.
[Executable reference-global tests](../../../../tests/gc-recovery.mjs)

A reference global can also read an earlier immutable global in its initializer.
Declaration recovery emits the dependencies in order, including the original import, and preserves each global’s declared type and nullability.
For example, an immutable imported struct can initialize a mutable nullable equality reference.
Both initially refer to the same object.
A later write replaces only the mutable global’s value.
Nullable globals can also start with `ref.null` of a concrete struct or array type in the declared hierarchy.

For runtime `any/T`, `none/T`, `eq/T`, `i31/T`, `structref` and `arrayref`, the reader reconstructs standalone reference tests and casts with either nullability.
Tests produce Wasm’s integer 0 or 1.
Casts preserve identity and execute at their original instruction even if the result is dropped.
A recovered `ref.eq` widens the operands to a common equality-reference type before comparing them.

For `ref.test`, `ref.cast`, `br_on_cast` and `br_on_cast_fail`, a concrete record or array operand can already prove membership in a nominal target.
Check the canonical parent chain before testing just the abstract heap and widening the original operand.
A branch can name equivalent declarations with different indices on either side, including the heap of a typed null.
Resolve both record or array indices and compare their canonical positions within the recursion group.
Preserve non-null assertions on the successful path.
The failed path of either branch has the declared source heap even when the operand is narrower.
It excludes null if the target accepts null.

When membership is unknown, a group of records and declared arrays with [checked immutable storage](#struct-and-array-instructions) can use `:wasm/structural`.
The reader checks every member and every group that supplies a parent before marking the complete set of declarations.
Preserve member order, packed widths, finality and each parent even when consecutive members have identical layouts.
A record field can reference `immutable-byte-array/T` or `immutable-u16-array/T`.
Any other reference slot, mutable slot or function type in these groups rules out this layout.
A layout check alone does not make a declaration eligible for an imported function or a multiple result signature.
[Branch tests](../../../../tests/cli-recovery.mjs) check single evaluation, identity, both null paths and unsupported downcasts.
[Packed record and array tests](../../../../tests/gc-recovery.mjs) exchange values between original, rebuilt and twice recovered modules.

The decoded `ArrayLen` instruction recovers as `array/length`, checking a nullable operand for null before reading its length.
[Executable cases](../../../../tests/gc-recovery.mjs)

On a known null, `ref.is_null` recovers as `1`.
On a known non-null reference it recovers as `0` after evaluating the expression that produced the reference.
For example, a preceding `ref.as_non_null` can still trap.
A `drop` above a live reference retains its type and any traps from evaluating the discarded operand.
For `ref.test`, source and target must resolve within the same supported heap hierarchy.
The result is `1` for a nullable target and `0` for a non-null target.
A nullable `ref.cast` retypes a known null.
A non-null cast recovers a trapping cast expression.
A comparison of two known null equality references also recovers as `1`.
Indexed and exact heap types must resolve to an array or struct.
The stack tracks each null’s heap type across intervening integer computations and calls.
Applying `ref.as_non_null` to that value recovers an explicit null assertion, preserving the Wasm trap and earlier effects.
Reference values cannot supply an i32 result, local, branch argument or arithmetic operand.

Use `wasm/element-segments` to read the active, passive and declarative segments in binary order.
Match the `items` field on `(Functions indices)` for compact entries or `(Expressions sequences)` for instruction lists.
An `(Active table offset)` mode carries its offset instruction list.
Each expression includes its terminating `End`.
The reader reports unsupported opcodes at their byte offsets.

For `ref.func` followed by `ref.is_null`, recovery checks the function index against the imports and definitions, then checks for declaration evidence in function exports, element entries, global initializers or explicit table initializers.
The result is zero.
Function references can survive intervening calls, be dropped, or pass through `ref.as_non_null`.
In a global or explicit table initializer, the scanner records each decoded `ref.func` operand, including one used to construct a struct or array.
A matching signature alone leaves the function undeclared.

Match `(CallRef opcode-offset type-index)` and `(ReturnCallRef opcode-offset type-index)` for typed reference calls.
The immediate names a function type.
The top operand supplies the callee, with the arguments beneath it.
For a known `ref.func`, declaration recovery resolves the function and emits a direct ordinary or tail call with the original frequency hint.
For a typed null it preserves argument effects before the null trap.
A known function or typed null can use a declared subtype with wider reference parameters and narrower reference results.
Each argument must fit the parent’s declared parameter before recovery widens it for the child.
The reader checks each declared edge and keeps the parent’s result types on the operand stack after `call_ref`.
For `return_call_ref`, the caller must accept the parent’s declared results even when the child returns something more specific.
Compatible signatures alone do not establish a subtype relationship.

The child below accepts `anyref`, but the call through its parent requires `eqref`.
Changing the enclosing function’s input to `anyref` leaves the child able to accept it and makes the call through the parent invalid.

```dx
(import std/wasm)

(test "a wider child parameter does not relax the parent call"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 21 3 80 0 96 1 109 1 127 79 1 0 96 1 110 1 127 96 1 109 1 127
    3 3 2 1 2
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 16 2 5 0 32 0 209 11 8 0 32 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 28 110)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedOperandType 2))) true)
          (_ false))))))
```

Here the child returns `eqref` and the call uses its parent’s `anyref` result.
Changing only the enclosing function’s result to `eqref` makes the tail call invalid.

```dx
(import std/wasm)

(test "a known child cannot narrow the parent call result"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 18 3 80 0 96 0 1 110 79 1 0 96 0 1 109 96 0 1 110
    3 3 2 1 2
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 15 2 6 0 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 27 109)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

Calls to a known function can return multiple values in declaration order.
A tail call must supply the enclosing result count and each slot must fit its destination in order.
The same check applies when a table’s declared callback type guarantees a trap.

A `funcref` global can start at `(ref/null-func)`, a named function or an earlier immutable function global.
A `non-null-funcref` global rejects nullable seeds.
Recovery preserves the declared type even when the initial value has a more specific signature.
Multiple export labels for a mutable global share writes.
A new global initialized with `global.get` copies the value into its own storage.

Active and passive function element segments can read immutable local or imported globals.
When selecting a table alone, verify that its active segment brings in the seed and the function behind it.
Use `tests/run-wasm.sh gc-recovery cli-recovery` for table entries, global exports and partial selection errors.

Selecting a typed or erased function global by export name retains its initializer, including earlier immutable globals and any function named by `ref.func`.
A re-exported import retains the host callback.
An imported or locally defined global can hold a callback whose signature references an earlier standalone record.
For example, selecting a cell of type `(Nullable (FnRef Point i32/T))` retains the declaration of `Point` even when the initializer is a typed null.
The [callback tests](../../../../tests/callback-recovery.mjs) link the selected cell to an independent client that replaces the function and calls it with a freshly constructed record.
Equivalent function indices can share the cell when they refer to the same record type.
A different field width makes the signatures incompatible.
Test selection separately from whole-module recovery.
Keeping every function can hide a missing dependency when only one global is selected.

The reader can inline a known function or typed null from an immutable global with a final root signature.
For an open or derived function type, recovery retains the global and reads its declared type with `global/get`.
A child function can initialize a parent global or replace the value of a mutable parent cell.
The reader emits `as` to widen the initializer or assignment and preserves the parent signature at the call site.
Calling the parent as a child is invalid even when the initializer happens to be that child.
An abstract `funcref` cannot satisfy a typed call.

Repeated reads of a named callback share the recovered function declaration.
For an imported immutable callback global, recovery emits `import/global` with the original nullability and calls its instance-specific value with `apply`.
Imported callbacks follow the signature rules above.
`ref.is_null` reads the runtime value, and `ref.as_non_null` on a nullable callback checks it at the original instruction.
For a mutable imported cell, recovery binds each read before subsequent host calls so a callback already on the stack retains its identity.
A recovered `global.set` can install a named callback, copy another cell’s current value or clear a nullable cell with a typed null.
The destination checks the source’s declared signature and nullability.
A write completed before a trap remains visible to the host.
A locally defined mutable cell initialized by `ref.func` or `ref.null` has independent storage in each rebuilt instance.
A cell can also copy an earlier immutable typed callback global at initialization.
Recovery emits the chain of initializers and the original host import in dependency order.
