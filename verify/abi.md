# WasmGC module boundaries

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

Run `tests/run-wasm.sh --abi` to check the local dX compiler.
Run `tests/run-wasm.sh --abi --compiler dx.wasm` for the standalone checks with Wasmtime and wasm-tools.
All seven ABI suites run without Node.js.
Run `tests/run-wasm.sh --abi --compiler dx.wasm --optimized` with Binaryen 132's `wasm-opt` on the search path.
This checks raw and optimized modules together in both directions and repeats the checks with both sides optimized.
The ordinary standalone run does not need Binaryen.
Use `verify/abi.sh SUITE` with the same options for a focused run.

The mixed pairs cover record factories, recursive enum values, generic type arguments, multi-value calls, native callbacks and scalar arrays.
Tests use Wasm imports to reject incompatible providers at link time and erased references to exercise casts at runtime.

## Nominal record identity

Run `verify/abi.sh nominal-records` for the [record checks](nominal-record.dx) without Node.
Two entry-local records with one i32 field provide the structural baseline.
An [independent encoder](record-marker.dx) assembles expected layouts directly in Wasm text.
Typed imports compare those layouts with dX producers before erasure.
Reference tests then check which types recognize the same value.
The [pattern checks](record-pattern.dx) exercise guarded bindings and nullable round trips between recursive records declared in opposite orders.

The [identity encoder](../compiler/identity.dx) writes the UTF-8 owner, a separator and the UTF-8 type name.
It replaces a leading `std/` in the resolved owner by using separator `0xfd` after the remaining path.
Every other owner keeps its complete path and separator `0xff`.
For example, `std/line-index` and `line-index` both contribute the bytes of `line-index` but have distinct separators.
Neither separator nor the nested argument terminator `0xfe` can occur in UTF-8.
The same encoding applies to owners inside type arguments, including named functions and continuations.
The encoder keeps pending arguments and terminators in explicit frames so deep applications do not exhaust the Wasm call stack.
The [identity tests](../compiler/identity.test.dx) check non-ASCII owners, 20,000 nested applications and a late local argument that suppresses the entire marker.

Small markers map each byte to four parameter types using two bits per parameter.
Consecutive chunks of up to 32 bytes form sibling function types in the record’s recursion group.
Large generic markers use a sibling function type that references an independently interned identity.
Each identity encodes a constructor or qualified name and references the identities of its ordered type arguments.
Name and argument continuations use distinct function signatures and deterministic chunks.
The encoding preserves every distinguishing tag while allowing several specializations to share the same argument identity.
Neither representation adds an instance field.

Recompile both peers when exchanging types whose generic markers now use shared argument identities.
The older flat marker and the reference to a shared identity have different Wasm recursion group types.
The [generic record verifier](phantom-tag.dx) checks independently emitted compact markers using raw and optimized modules.
It distinguishes scalar types with the same storage, recursive argument owners, wide callback signatures and names that differ after a chunk boundary.
The [recursive record checks](phantom-ring.dx) also require a 256-level option signature to fit in less than 64 KiB while retaining every intermediate wrapper type.
The [recovery reader](../.claude/skills/dx/references/wasm-reader/groups.md) names shared markers and preserves their ordered references when rebuilding an exported type.

The v0.2.0 compiler used `0xff` and the complete path for every owner.
When upgrading one side of a Wasm boundary, recompile any v0.2.0 peer that shares a type containing a standard nominal marker.
This includes nested generic arguments, sibling types in a shared recursion group and values passed through erased references for a later cast.
A typed import will reject the old identity and an erased reference will fail the corresponding type test.
Standalone commands and links with no such shared identities need no migration.

A command with a private type space can give each distinct chunk a local number in order of first use.
The [binary writer](../compiler/binary.dx) keeps the same group boundaries and emits an `f64` prefix followed by the positive number in base four, least significant digit first.
The prefix separates the signature from callback and scalar array markers.
[Binary tests](../compiler/binary.test.dx) check repeated chunks, all byte values and the conditions for using the full encoding.
Run `tests/commands.sh --compiler FILE.wasm command-markers command-references` to exchange values with a separately compiled module and check that a discarded import leaves the command unchanged.

In the probe, separately compiled copies of `app/a`’s `Point` link under both import orders.
`app/b`’s `Point` has the same fields and fails the import type check.
The tests also distinguish different component boundaries, different Unicode spellings and long names differing only in the final chunk.
The matching group accepts values after Binaryen `-O3`.
The one-record producer module grows by 49 bytes for `app/a` and `Point`.
A host declaring just the structural layout fails to match the marked group.
Mutually recursive records share a group with a delimiter per source node.
The test reverses their declaration order in a second compilation and checks typed linking, nullable reference tests and trapping casts.
Anonymous entry-local declarations still need a cross-module identity design.

A [JSON settings file](../docs/spec/data-imports.md#single-records) keeps its file identity when built directly.
For example, the owner of `Record-server` in a direct build of `settings.json` is `settings.json:file`.
A loose client importing `"settings.json"` uses that same owner.
A subdirectory prefix or a library qualification changes the logical owner.
The [launcher checks](../tests/launcher.mjs) pass a record and a table between matching builds and reject an identical shape under a different key or file.


## Opaque records across upgrades

An opaque type hides its representation in dX source.
That representation still contributes to the type of a Wasm import or export.
Rebuild both modules together when the layout of a type they exchange changes.

After v0.16.0, [compiled globs](../std/glob.dx) changed from a record to an enum that distinguishes literal paths from patterns.
Wasmtime rejects a typed `glob/T` import in both directions between v0.16.0 and the new layout.
The same producer and consumer versions can still exchange `semver/T`.

The [v0.15.0 upgrade](../docs/guide/installation.md#upgrading-from-v0140) changed both `glob/T` and `semver/T`.
Wasmtime rejects either typed import between v0.14.0 and v0.15.0 in both directions.
A command that keeps these values inside one module needs no source changes.

For independent upgrades, exchange the pattern or version as `text/T`.
Call `glob/try-compile` or `semver/try-parse` in the receiving module.
The receiving module can reuse the result for later matches or comparisons.

## Scalar array identity

Run `verify/abi.sh scalar-arrays --compiler FILE.wasm` to exercise all seven scalar element types without Node.
The [dX generator](scalar-array.dx) builds independent factories, nullable callbacks and consumers.
For each of 49 pairs, a [Wasmtime client](scalar-array/pair.wast) tests the reference and checks that a cast preserves identity or traps.
Each of the 42 mismatches must also reject the wrong factory and the wrong callback separately.
The [matching client](scalar-array/client.wast) checks nullable arguments and the array returned after a write.
The [classifier](scalar-array/classify.dx) checks mutation through narrowed bindings and distinguishes arrays from a nominal record.
Pass `--optimized` to check all four combinations of raw and optimized providers and consumers.
Each run reports type section and binary sizes for the three arrays with i32 storage.
Their type sections occupy 29 bytes for integers, 34 for booleans and 35 for unit.
The binaries occupy 98, 103 and 104 bytes respectively.
The extra types add no storage to array instances.


## Arrays of package types and enum identity

The [recursive array verifier](record-array.dx) compares eight independently compiled array types across two packages.
It varies the nullability of the record or inner-array element, checks imports in both parameter and result positions and tests mutation through the narrowed reference.
Each linking fixture returns an empty array, so type recognition depends only on the Wasm type.

Run `verify/abi.sh nominal-enums` for a recursive enum and record emitted in opposite declaration orders.
It checks payload, recursive and empty cases, array and record patterns, typed linking and nullable reference tests.
The [enum verifier](nominal-enum.dx) uses [independent source roots](nominal-enum) so identical package names can resolve to different declarations.
Pass `--optimized` to check each producer and consumer in both forms.
Use `verify/abi.sh all` to share the driver and batch decoder across the ABI suites.


The enum verifier also checks the typed factory that previously let an integer `Some(42)` reach a consumer as a boolean.
It checks `None` and two phantom parameters in both orders.
For a scalar application the compiler appends byte 0xff and one byte per type argument to the package/name identity.
In order, codes 0 through 6 denote i32, i64, f32, f64, v128, bool and unit.
The two-case `app/term` fixture’s type section grows from 30 bytes for an entry-local enum to 85 bytes for a package enum.
A single phantom scalar parameter takes it to 93 bytes.


Run `verify/abi.sh phantom --compiler FILE.wasm` to check package records with phantom type arguments without Node.
The [mutation checks](phantom-case.dx) verify that a mismatched type leaves a shared counter untouched and matching updates persist across calls.
The tag verifier redirects one fixed-width factory import to an incompatible export and requires a failure at that import.
The consumer keeps its original type declarations and all other imports.

The generic record verifier checks every pair of phantom reference and callable arguments through two independent compilations using different import aliases.
Nullable and array layers have separate prefix bytes.
A named type argument encodes its kind, UTF-8 package path, declared name and ordered arguments.
Byte 0xff separates the name components and byte 0xfe closes the nested argument list.
In the `Tag` fixture, with the same recursive record declaration loaded in both modules, the type section occupies 124 bytes for an i32 argument and 176 bytes for a nullable `app/a` record argument.
Small arguments retain this flat representation.


Callable arguments start with a distinct byte for a closure (36), native function (37) or continuation (38).
The ordered constituent types include the final result and end with 0xfe.
Native result vectors start with 39 and end with 0xfe even when empty.
The fixture distinguishes nested signatures with different arities, calls a boxed callback across modules and compares phantom continuation arguments.
The phantom comparisons run on all architectures because the type markers need no stack switching.


## Multi-value pairs

Run `verify/abi.sh multi-value --optimized` for multi-value pair calls without Node.
The [signature checks](pair-split.dx) link independently compiled providers in both directions and replace table slots with incompatible functions.
The [identity checks](function-identity.dx) compare function indices in exports, returned references and table initializers.
Their [regression test](function-identity.test.dx) substitutes an otherwise identical function at each location.
The [four field orderings](pair-case.dx) exercise raw host results and boolean normalization through direct calls and mutable tables.
The [boxed pair fixture](pair-box.dx) links a one-object import and a two-result import, rejects swapped providers and checks ordinary calls, typed references, indirect calls, tail calls and re-exports.
It checks the exact i64 value 9007199254740993 alongside a narrower result to expose width and field-order errors.


## Native callbacks and closures

Run `verify/abi.sh callback-adapters --optimized` to check [generic specializations and boolean adapters](callback-adapter.dx) without Node.
The [identity checks](function-identity.dx) compare factory results with exported functions, immutable globals, table initializers and active or passive elements.
The [host probe](callback-adapter/predicate.wast) passes raw integers through direct calls, typed callbacks, closures and tables and checks the argument sequence for each call.
The [entry checks](callback-entry.dx) also replace a table slot with an incompatible function and require an indirect call trap.
For one exported identity function, the i32 module uses 6 type-section bytes and the boolean module uses 13.
The verifier reports total sizes separately because names and other sections vary by compiler.

Run `verify/abi.sh callbacks` for [indirect dispatch](callback-dispatch.dx), [callback signatures](callback-signature.dx) and [closure exchange](callback-closure.dx).
Pass `--compiler FILE.wasm --optimized` to exercise both original and optimized providers with a standalone compiler.
The [reference matrix](callback-shape.dx) checks all pairs of 53 callback shapes.
The casts exercise erased references, null, recovery of the original exported function and a trap on a different signature.
Separate invocations cover i64, f32, f64 and v128 results.
The [pattern cases](callback-pattern.dx) cover nullable and non-null subjects, guarded and shared arms and direct invocation of a narrowed enum field.
A 129-parameter case crosses a marker chunk boundary.
A Wasmtime script resumes a matching callback as a continuation and rejects the mismatched factory at instantiation.
The continuation consumer stays unoptimized because it uses stack switching.
On ARM64 the verifier validates that consumer with `wasm-tools` and skips the resume script because Wasmtime 48 cannot run continuations there.
