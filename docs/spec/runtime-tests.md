# Executable Wasm checks

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [exception tests](../../tests/standalone/exception.test.dx) exercise rethrow identity, early exits, handler patterns and shared result inference.
[Binary checks](../../tests/signatures.mjs) inspect imported tag ordering and direct `throw_ref` emission.
The [SIMD tests](../../tests/standalone/simd.test.dx) combine masks, shifts, saturation and shuffling.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check the first invalid extraction and replacement lane for each vector shape.

The [memory tests](../../tests/standalone/memory.test.dx) check truncation and extension at each packed i64 width on 32-bit and 64-bit memories.
The [emission checks](../../tests/signatures.mjs) compare signed and unsigned reads with independent integer conversions and inspect the selected instructions.
The [session tests](../../tests/check-session.mjs) trace missing ordering and equality implementations through generic calls and enum payloads.

The [reference tests](../../tests/standalone/reference.test.dx) cover identity, nullable generic records, narrowing, equality patterns and signed and unsigned i31 reads.
The [emission checks](../../tests/signatures.mjs) count null tests in both arm orders and check that a wildcard needs none.

The [inference suite](../../tests/standalone/inference.test.dx) executes complementary enum payloads, guarded matches, phantom record arguments and generic callbacks specialized by other branches or fields.
The [diagnostic suite](../../compiler/diagnostic.test.dx) checks callback ambiguity and invalid `select` operands after early returns.

The [block tests](../../tests/standalone/block.test.dx) exercise local bindings in deferred exits, same-named loops and eager evaluation of `select`.
The [session checks](../../tests/check-session.mjs) nest blocks with ambiguous exits in both orders to catch repeated checking of unrelated prefixes.

The [allocation tests](../../tests/standalone/allocation.test.dx) check single evaluation of lengths, byte offsets and copies from typed function segments into nullable slots.
The [array emission checks](../../tests/signatures.mjs) compare inferred and explicit type arguments for default allocation, initialization, mapping, search and folding.
[Segment diagnostics](../../compiler/diagnostic.test.dx) number arguments from the first written operand and still check later operands after an early exit.

The [pattern tests](../../tests/standalone/pattern.test.dx) exercise gaps, captured enum payloads and adjacent i64 intervals beyond binary64 precision.
The [emission checks](../../tests/signatures.mjs) verify branch tables at both i32 limits, preserve tail calls and compare inferred nested callbacks with annotated ones.
Run `tests/run-wasm.sh match-results match-command` to [check one subject evaluation per call](../../tests/wasm/match-results/check.dx) and reference identity across guarded arms.
Use `fresh-results fresh-command` to [check mixed-width results](../../tests/wasm/fresh-results/check.wast) and the exact effects before a trap or early return.
The [block exit checks](../../tests/wasm/block-tails/check.dx) inspect direct, indirect and reference tail calls in `block-tails` and `block-tail-command`.

Run `tests/run-wasm.sh native-bindings native-binding-command` to [check result forwarding](../../tests/wasm/native-bindings/check.dx) and callback counts on success and failure.
Use `host-bindings host-binding-command` to [check named and table calls](../../tests/wasm/host-bindings/host.wast) with full, discarded and partially boxed results.
The index expression clears the table slot and the argument restores it before dispatch.

The [emission tests](../../tests/signatures.mjs) compare inferred constructors and callbacks with their fully specialized forms byte for byte.
They check the bits of a signaling NaN and negative zero before comparing annotated global initializers with the same literals.
The [diagnostic tests](../../compiler/diagnostic.test.dx) check that type annotations preserve constant restrictions and unreachable operands still receive their declared types.

The [namespace tests](../../tests/namespace.test.dx) exercise same-named declarations through aliases, recursive payloads, trait bounds and sequential shadowing.
Run `tests/run-wasm.sh linked-globals linked-global-command` to [check imports from a Unicode namespace](../../tests/wasm/linked-globals/check.dx) and writes through both names of a shared counter.
The [resident checker](../../tests/check-session.mjs) drops an alias suggestion when the dependency makes a function private or changes it to a global.

Run `tests/run-wasm.sh wide` to compare [two-word arithmetic](../../tests/wasm/wide/native.dx) against digit-by-digit addition, subtraction and multiplication in base 256.
The [portable checker](../../tests/wasm/wide/check.dx) receives both words through multi-value exports with native wide instructions disabled.
The native run checks direct and piped calls on the same 98 edge cases and 1,000 generated inputs.

Run `tests/run-wasm.sh global-initializers initializer-command` to [check signed 64-bit wraparound](../../tests/wasm/global-initializers/run.sh) and verify that data and element offsets use the initialized global.
The [binary check](../../tests/wasm/global-initializers/check.dx) verifies that the global and the active element refer to the same private function.
The [operand checks](../../tests/signatures.mjs) reject a narrow import in a wide constant expression.

The [indirect call tests](../../tests/standalone/table.test.dx) pass nullable functions and caught exceptions through erased tables and exercise 100,000 tail calls with an exact i64 result.
Run `tests/run-wasm.sh export-interface export-command` to [compare zero-result and ordinary unit exports](../../tests/wasm/export-interface/results.wast), shared state and native result order.
The [binary checker](../../tests/wasm/export-interface/inspect.dx) compares alias and callback indices and verifies that only the module retains the two unused imports.
The [diagnostic tests](../../compiler/diagnostic.test.dx) distinguish native result lists from ordinary result types and locate aliased call annotations.

The [propagation tests](../../tests/propagation.test.dx) exercise generic recovery with a new error type while [compiler checks](../../tests/propagation.mjs) reject changed success types and invalid raises in unused generic functions.
The [table tests](../../tests/standalone/table.test.dx) exercise overlapping copies, widening, dropped segments and growth.
The [host checks](../../tests/wasm/active-elements/copy.wast) verify forward exports, imported table identity and unchanged entries after failed copies.
Run `tests/run-wasm.sh bindings binding-command` to [check forwarded tags](../../tests/wasm/bindings/check.dx), shared table updates and link failures for incompatible imports.

The [Wasm reader tests](../../tests/standalone/wasm.test.dx) check reference-call offsets and signature indices along with active, passive and declarative element contents.
The [text tests](../../tests/text.test.dx) compose field operations and the [decimal tests](../../tests/decimal.test.dx) cover both signed integer widths.
Run `tests/run-wasm.sh text-globals text-global-command` to [check linked text](../../tests/wasm/text-globals/check.wast) before and after each entry point runs.
The client exports an immutable title and a mutable non-null string, so a writer requiring a mutable title or nullable storage fails to link.

Run `tests/run-wasm.sh boolean-globals boolean-command` to [check raw global initializers and normalized boolean reads](../../tests/wasm/boolean-globals/run.sh).
The host writes through both names of a shared global and checks that saving its value normalizes only the local copy.
The [compiler checks](../../tests/signatures.mjs) verify the source location and argument type reported for invalid calls.

The [data segment checks](../../tests/wasm/data-lifetimes/run.sh) compare builds with and without unused passive data and drop a segment through its declaring namespace.
Use `tests/run-wasm.sh data-lifetimes lifetime-command` to [verify independent segment indices](../../tests/wasm/data-lifetimes/inspect.dx) and check the last byte after trapping copies and fills.
Run `tests/run-wasm.sh array-data array-data-command` to [check passive data](../../.claude/skills/dx/references/wasm-interop/memory.md) in packed, scalar and vector arrays.
The [integer checks](../../tests/wasm/integer-data/check.dx) compare active and passive data with independently encoded bytes at all four integer widths.
Run `tests/run-wasm.sh integer-data` to check modules or `bash tests/wasm/group.sh integer-command --compiler FILE.wasm` to check the command export.
Each check includes the untouched byte before and after the combined segments and reports the first differing offset.
The [floating-point and vector checks](../../tests/wasm/data-runs/check.dx) compare memory contents with [independent Wasm stores](../../tests/wasm/data-runs/reference.wat) for both float widths and all six lane shapes.
Run `tests/run-wasm.sh data-runs` for module builds or `bash tests/wasm/group.sh data-command --compiler FILE.wasm` for exported command memories.
A mismatch reports the first differing byte offset instead of the expected length.
The WAST runner registers each command directly because Wasmtime command preloads reject memory exports.
The [diagnostic tests](../../compiler/diagnostic.test.dx) reject invalid typed runs even in unused segments.

Run `tests/run-wasm.sh active-data active-data-command` to check the [literal data section](../../tests/wasm/active-data/check.dx) and [overlapping segments](../../tests/wasm/active-data/overlap.dx) in local and imported memory.
The start function must see the last write and an empty segment may start exactly at the end of a page.
The [trap checks](../../tests/wasm/active-data/run.sh) use fresh memory for each invalid offset and check the last byte after instantiation fails.

Use `tests/run-wasm.sh memory-imports memory-command` to [check aliasing](../../tests/wasm/memory-imports/check.dx), import limits and overlapping writes before startup.
The [linear memory tests](../../tests/standalone/memory.test.dx) exercise mixed-width copies, overlapping ranges, stores, growth and early exits.
Use `tests/run-wasm.sh memory-sections memory-section-command` to [check memory and code section bytes](../../tests/wasm/memory-sections/check.dx) for imports, definitions, growth, scalar accesses and bulk operations.
The [driver](../../tests/wasm/memory-sections/run.sh) validates every binary and checks the initial page count for each defined memory smaller than 4 GiB.
The encoding and runtime checks share the same [copy and fill functions](../../tests/wasm/memory-operation.dx).
Run `tests/run-wasm.sh scalar-memory bulk-memory` for the [scalar layouts](../../tests/wasm/scalar-memory/check.dx) and [bulk operations](../../tests/wasm/bulk-memory/check.wast) without Node.
The scalar checks read the stored bits from the host memory at an unaligned address and at the end of the page.
The bulk checks retain the same memory across traps and instantiate the same binary with a new memory after dropping a segment.

Run `tests/run-wasm.sh memory-access memory-access-command` for [unaligned integer operations, floating-point copies and memory growth](../../tests/wasm/memory-access/check.dx).
The [driver](../../tests/wasm/memory-access/run.sh) keeps an instance alive across trapping loads and stores and checks that the affected bytes stay unchanged.
The floating-point cases use integer loads to preserve NaN payload bits.
The [operand trace](../../tests/wasm/memory-access/order.dx) distinguishes a return before a store from a bounds trap after both operands run.
The [library expression](../../tests/wasm/memory-access/library.dx) uses the module entry point in both runs so the host can check its return value.

Run `tests/run-wasm.sh atomic-memory atomic-command` for shared memories with 32-bit and 64-bit addresses.
The [worker checks](../../tests/wasm/atomic-memory/wait.sh) share a memory with a new instance, wait on 32-bit and 64-bit cells and require one notification to wake each worker.
The [full-width checks](../../tests/wasm/atomic-memory/full.dx) compare updates at the end of a page with ordinary arithmetic.
The [packed checks](../../tests/wasm/atomic-memory/packed.dx) compare all 32 surrounding bytes after writes, updates and traps.
The runner uses explicit Wasmtime bounds checks for these shared-memory traps.
Use `bash tests/wasm/group.sh scalar-command --compiler FILE.wasm` or `bulk-command` in place of `scalar-command` to check command exports.
The [host checks](../../tests/signatures.mjs) inspect the largest static offsets and verify that effective addresses trap on overflow.
The [decimal tests](../../tests/decimal.test.dx) cover exact exponent cancellation, long fractional tails and underflow.
