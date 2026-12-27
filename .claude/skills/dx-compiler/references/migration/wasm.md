# Replaying Wasm and reference checks

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Use the same host assertions with the checkout compiler or an explicit build.

```sh
tests/run-wasm.sh packed-refs text
tests/run-wasm.sh --compiler dx.wasm packed-refs text
```

Use `tests/run-wasm.sh --shared` to run all shared module checks without Node.
Use `tests/run-wasm.sh --shared --adapter adapter.wasm` for the same groups on the in-memory compiler.
Append `--list` to validate the inventory and entry points without compiling.

Use `--compiler dx.wasm --list` to list supported module and diagnostic groups.
Omit group names to exercise the complete module, CLI, runtime and ABI suites with that compiler.
The runtime, ABI and CLI checks share the bootstrap worker limit and use separate temporary directories.
For shared-memory bounds traps use [explicit bounds checks](../../../../../tests/wasm/atomic-memory/run.sh) with `-O signals-based-traps=n`.
Wasmtime 48 can abort on the fault before a WAST assertion receives the trap.
With multiple workers the full run schedules each dX module group and `wasm-interface` separately in the same worker pool.
The adapter runtime runs dX groups through the parallel focused runner before checking the remaining modules.
Use `tests/run-wasm.sh --compiler dx.wasm --jobs 1` for a serial full run or `--check-jobs 1` on the clean bootstrap.

For a focused run, place `--jobs N` before the group names after any compiler or adapter selection.
When all requested groups have dX drivers, the shell runner starts one worker per available processor by default, up to the number of groups.
It reports results in request order and finishes the other groups after a failure.
Use `tests/run-wasm.sh --jobs 1 bytes loops` for a serial trace or `tests/run-wasm.sh --jobs 2 bytes loops` to overlap the groups without Node.
With two workers `wasm-interface` runs GC recovery separately.
A third worker can run the remaining JavaScript callback checks separately.
A mixed selection reserves one slot for the reader or up to three for `wasm-interface`.
When at least as many slots remain, shared dX groups run alongside the reader.
With two to five slots and `wasm-interface`, the independent groups use the full pool once the reader finishes.
A group selected both by name and through its parent runs once.
Repeating a name explicitly runs it again in the serial loop.
Compare wall times for the entire command because the reader can delay collection of worker exit times.
Each worker builds its own reader, so use `--jobs 1 wasm-interface` for a single ordered trace or when other builds occupy the host.
The full run only assigns extra workers when every other fixture has a slot.

The runner writes each fixture and its imports into a fresh directory and invokes the standalone `module` query.
Run `tests/run-wasm.sh --compiler dx.wasm cli-diagnostics` and `tests/run-wasm.sh cli-diagnostics` for shared file diagnostics.
The standalone runner materializes inline sources and temporary source overrides as files and compares the exact diagnostic after adjusting the filename.
For an indirect trait requirement, check both the default spelling and a caller-supplied alias.
For packed traits, collect `view/headers` before expanding method bodies so a parent can appear later in the graph.
Test view expansion errors in `compiler/pipeline.test.dx` because the direct checker in `compiler/program.test.dx` skips expansion.
Test a parent known only to the imported trait and confirm the importing code cannot use the parent’s alias.
Run `tests/run-wasm.sh --runtime --compiler dx.wasm` to exercise the shared runtime suite.
For fast local iterations, build `compiler/adapter.dx` as a module and run `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm`.
Rebuild the adapter after compiler edits.
Use `compile_recovered` for independent modules with only standard imports.
The [adapter driver](../../../../../tests/wasm/adapter.dx) reads common files once per batch and supplies a fresh source table for each module.
Use `compile_fixture` when an entry needs a different set of dependencies.
Run `tests/run-wasm.sh --adapter ADAPTER.wasm module-inputs` to [check a missing import](../../../../../tests/wasm/module-inputs/run.sh) immediately after building the module it names.
Compare batch outputs with independent builds and check that a failed entry stops later builds without overwriting earlier files.
Use the standalone command for file loading and permission checks.
Use `wasm-tools parse` for shared WAT fixtures.
Verify new host dependencies with `node tests/bootstrap.mjs SEED.wasm --native` because selecting a standalone compiler alone leaves the developer toolchain on the search path.
Put each Node-free driver in `tests/wasm/GROUP/check.dx` and its build and execution steps in a sibling `run.sh`.
In adapter mode `build_driver` uses the seed, so use [`compile_fixture`](../../../../../tests/wasm/bindings/run.sh) for a module that needs newer syntax and run both compiler and adapter checks.
The [shared runner](../../../../../tests/wasm/group.sh) sources the script after defining the compiler and Wasmtime helpers.
The focused runner requires both files so an incomplete migration keeps using the previous driver.
The shared runner reserves the read-only variable `kind` for compiler selection.
Use a distinct loop variable in sourced fixtures and check both interfaces because the adapter and command use different batch paths.
Keeping both files in the group lets `tests/run-wasm.sh --changed` select edits to either one.
If a group also checks an exported command, add the command name after `module` in [the inventory](../../../../../tests/wasm-groups.txt) and handle it in the same `run.sh`.
Run `tests/run-wasm.sh --exports` to check the command variants, then compare `--list --changed` with and without `--adapter FILE.wasm` for a fixture edit.
For shared fixtures, add the repository path followed by its space-separated consumer groups to `tests/wasm/inputs.txt`.
The runner copies each listed fixture into the group's private `$work` directory and selects the same groups when the fixture changes.
Mixed requests still go to the shared runner as a whole.
When importing a dX function returning `unit/T`, specify the [one-result Wasm signature](../../../../../docs/spec/external.md) as in [the WebSocket byte setter](../../../../../tests/wasm/websocket/api.dx).
The default host signature has no result, so verify the link by running the group.
When checking erased callbacks, [round-trip a stateful function](../../../../../tests/wasm/function-refs/check.dx) and verify its effect in the originating module.
Substituting another function with the same signature should fail the check.
Register shared runtime checks as `module` in [the ordered inventory](../../../../../tests/wasm-groups.txt).
Use `focused` for groups shared by both focused compiler interfaces outside the runtime suite and `command` for command-only groups.
For example, run `tests/run-wasm.sh --compiler dx.wasm trait-objects booleans` and repeat without the compiler flag.
For a binding syntax error, include a broken initializer to verify which diagnostic takes precedence.
When several invalid inputs share a prelude, [compile a valid example](../../../../../tests/wasm/exceptions/run.sh) first and use `reject_fixture` to match each intended diagnostic.
A reserved name in the prelude can otherwise make every rejection pass for the wrong reason.
Run `tests/run-wasm.sh --compiler dx.wasm values-recovery` or use `--adapter` for [multi-value calls](../../../../../tests/wasm/values-recovery/run.sh) without Node.
When the adapter builds a recovered module, supply its standard library imports explicitly through [the recovery helper](../../../../../tests/wasm/recovery.sh).
Use the [float recovery group](../../../../../tests/wasm/float-recovery/run.sh) with either compiler interface to check NaN payloads, signed zero, mixed address widths and paired results.
The [literal checks](../../../../../tests/wasm/float-recovery/literals.sh) run each upstream assertion against both binaries and compare the list of invoked names with all exports.
The [float global checks](../../../../../tests/wasm/float-recovery/globals.sh) install the subject callback in a shared table after instantiation to test a reentrant write between a read and its use.
The [arithmetic checks](../../../../../tests/wasm/float-recovery/arithmetic.sh) use a counting host for operand order and a wrapper that reinterprets integer results for WAST NaN assertions.
Run `tests/run-wasm.sh float-recovery` without Node to exercise [trapping and saturating truncation](../../../../../tests/wasm/float-recovery/truncation.sh) and [integer rounding](../../../../../tests/wasm/float-recovery/rounding.dx).
Run `tests/run-wasm.sh continuation-bind-recovery` for [partial binding, open continuations and recursive table identity](../../../../../tests/wasm/continuation-bind-recovery/run.sh) without Node.
Check both recovered generations because equivalent types can receive different indices on the second pass.
For [signature limits](../../../../../tests/wasm/continuation-bind-recovery/limits.sh), validate the input first and compare the exact recovery diagnostic separately from Wasm validation.
The [binding variance cases](../../../../../tests/wasm/continuation-bind-recovery/variance.sh) exercise a bind with no prefix so the target can be the only reference to a private type.
The [operand checks](../../../../../tests/wasm/continuation-bind-recovery/operands.sh) read an exported counter on the same instance after a null continuation trap.
Keep [direct receivers](../../../../../tests/wasm/continuation-bind-recovery/direct.dx) separate from array receivers while the Wasmtime stack switching backend cannot compile GC arrays.
For several independent dX modules, [batch the command builds](../../../../../tests/wasm/continuation-bind-recovery/generic.sh) and compare each output with its individual build.
Pass `std/*.dx` to `compile_provider` for adapter fixtures that import standard modules.
For [multi-result suspension handlers](../../../../../tests/wasm/continuation-bind-recovery/handler.dx), resolve typed blocks through `wasm/function-type-at` and check the capture signature separately from the enclosing result block.
Swap the two fixture modes to verify that each rejects the other layout.
Use `tests/run-wasm.sh continuation-link-recovery` for [cross-module continuation checks](../../../../../tests/wasm/continuation-link-recovery/run.sh).
Execute all four combinations of original and rebuilt providers and clients with fresh instances so matching signature changes on both sides cannot hide a regression.
The [callback diagnostics](../../../../../tests/wasm/continuation-link-recovery/callbacks.sh) cover whole-module and selected exports separately.
The [worker checks](../../../../../tests/wasm/continuation-link-recovery/workers.sh) import a suspension tag both directly and through the worker to detect changes in tag identity.
Pass export names explicitly to `expect_failure` and omit them to recover the whole module.
The [continuation global checks](../../../../../tests/wasm/continuation-bind-recovery/globals.sh) distinguish a consumed slot from a cleared one and check that a local cell disappears from rebuilt Wasm.
The [reply checks](../../../../../tests/wasm/continuation-bind-recovery/replies.sh) distinguish escaping exceptions from null references and consumed continuations with separate Wasmtime assertions.
The [handoff checks](../../../../../tests/wasm/continuation-bind-recovery/handoff.sh) count switch clauses separately from switch instructions because an unused clause can disappear without changing the result.
The [table checks](../../../../../tests/wasm/continuation-link-recovery/tables.sh) run the growth and reuse cases on fresh instances to keep a second growth failure from masking the alias trap.
The [GC continuation driver](../../../../../tests/wasm/continuation-recovery/run.sh) batches module builds and validates every generation before [one V8 process](../../../../../tests/continuation-recovery.mjs) executes the GC storage cases.
Use a fresh instance per independent invocation and share the four inherited record instances across all sixteen ordered pairs.
Execute the original binary and the rebuilt bytes directly.
For integer-to-float checks, compute expected bits with integer arithmetic and test both neighbors of each halfway case.
Rounding a 64-bit integer through a JavaScript number can erase the deciding bit before conversion to binary32.
Use disassembly for structural checks and allow numeric indices where debug names are optional.
Start with `./dx test tests/standalone/wasm.test.dx` for decoded operands, section spans and error offsets from fixed bytes.
Run `tests/run-wasm.sh --compiler dx.wasm wasm-sections wasm-bodies` for module metadata, type signatures and function bodies.
Use `type-sections` for [type indices and recursion groups](../../../../../tests/wasm/type-sections/check.dx) on either compiler interface and `type-section-command` for the command exports.
Run `memory-sections` for [memory limits and instruction bytes](../../../../../tests/wasm/memory-sections/check.dx) and `memory-section-command` to include command entry points.
Use `import-sections` for [memory import limits](../../../../../tests/wasm/import-sections/check.dx), [compact import groups](../../../../../tests/wasm/import-sections/compact.dx) and [reference types](../../../../../tests/wasm/import-sections/reference.dx).
Add `import-section-command` for the command exports.
Use `export-sections` for [export names and indices](../../../../../tests/wasm/export-sections/check.dx) and `section-layout` for [header errors and payload bounds](../../../../../tests/wasm/section-layout/check.dx).
Their command companions are `export-section-command` and `section-layout-command`.
The [shared runner](../../../../../tests/wasm/section-driver.sh) stages each driver beside the inspection module before compiling it.
Run `wasm-sections` as well after editing the [shared section reader](../../../../../tests/wasm/section-reader.dx) to cover the V8 host checks.
Use `gc-recovery`, `callback-recovery`, `atomic-recovery` and `simd-recovery` for the corresponding interface round trips.
The [atomic checks](../../../../../tests/wasm/atomic-recovery/check.dx) predict every result and compare 24 bytes after each successful access and trap.
The [SIMD checks](../../../../../tests/wasm/simd-recovery/check.dx) compare vector results bit for bit and check the recovered operator in each function.
Both `wasm-bodies` and `wasm-interface` select these shared drivers and the parallel scheduler runs each once.
The runtime and recovery suites share compiled code for trusted test compilers and start each module query in a fresh Node WASI instance.
Close both preopens after each invocation and run `(ulimit -n 64 && tests/run-wasm.sh --compiler dx.wasm gc-recovery)` after changing the host.
Run the depth and CLI checks on Wasmtime to retain its stack limits and process diagnostics.
When measuring a change to fixture setup, compare the ordered input sources as well as the elapsed time and assertions.
When testing an exact index, assemble a fixed input and check the execution of the compiler's output separately.
Tree shaking can remove earlier entries without changing the result.
Run `wasm-interface` for all these recovery groups plus deep tail calls across modules.
The [callback entry checker](../../../../../tests/wasm/callback-entry-recovery/check.dx) follows the global initializer, active table element and procedure body to the imported function.
The [cast observer](../../../../../tests/wasm/callback-entry-recovery/cast.wast) calls returned functions and checks nullness, call counts and trap ordering.
The [branch observer](../../../../../tests/wasm/callback-entry-recovery/branch.wast) distinguishes both returned functions by signature after the checker excludes additional functions.
The [recursive callback checks](../../../../../tests/wasm/callback-entry-recovery/cycle.sh) link the original provider to whole and selected clients across two recovery passes.
Check the tail call operand in the emitted body because calling a local function of the same type can pass a runtime signature test.
The [sibling checks](../../../../../tests/wasm/callback-entry-recovery/sibling.sh) exchange functions in both directions between whole and individually selected exports.
They reject a sibling with identical slots in a different position of the recursive group.
The [function group checks](../../../../../tests/wasm/callback-group-recovery/group.sh) also link providers recovered from repeated groups and check that an ungrouped function cannot substitute for a member.
The [mixed group checks](../../../../../tests/wasm/callback-group-recovery/mixed.sh) pass packed records and arrays between modules and reject a provider whose group changes the record field width.
The [recursive member checks](../../../../../tests/wasm/callback-group-recovery/member.sh) exchange records containing callbacks and reject a changed field target or member order.
The [earlier member checks](../../../../../tests/wasm/callback-group-recovery/earlier.sh) change one parameter or field target and exchange callbacks through records and arrays.
The [storage checks](../../../../../tests/wasm/callback-group-recovery/storage.sh) narrow a field after merging duplicate groups and check its parent across module boundaries.
Use `callback-entry-recovery` for entries, casts, sibling types and recursive calls.
The [subtype checks](../../../../../tests/wasm/callback-group-recovery/subtype.sh) change a sibling’s parent or finality and test links, casts and calls through the parent.
The [record checks](../../../../../tests/wasm/callback-group-recovery/record.sh) distinguish duplicate parents from a companion record with an extra field.
The [dX checker](../../../../../tests/wasm/callback-group-recovery/check.dx) verifies global initializers, cast results and the exports retained by selected recovery.
The [variance generator](../../../../../tests/wasm/callback-group-recovery/variance.dx) exercises the same callback through its parent with a concrete argument and through its child with a null argument.
The [parent checks](../../../../../tests/wasm/callback-group-recovery/variance.sh) distinguish invalid inheritance from valid Wasm that exceeds the recovery depth or expansion limit.
The [visitor checks](../../../../../tests/wasm/callback-group-recovery/visitor.sh) exchange callbacks through recursive records and reject a nullable parameter at a required boundary.
Check the tail call itself because returning the argument directly also preserves its identity.
Use `callback-group-recovery` for recursive groups with functions, records and arrays.
Use `callback-subtype-recovery` for [module boundaries](../../../../../tests/wasm/callback-subtype-recovery/run.sh) and [local callback subtypes](../../../../../tests/wasm/callback-subtype-recovery/local-type.dx).
The [global checks](../../../../../tests/wasm/callback-subtype-recovery/global.sh) clear, replace and reset shared callbacks and check that immutable aliases still call the original function.
The [dX checker](../../../../../tests/wasm/callback-subtype-recovery/global.dx) compares initializer targets and checks every link in the 4096-copy chain.
The [record callback checks](../../../../../tests/wasm/callback-subtype-recovery/record-global.sh) instantiate a fresh provider before each client overwrites its slot.
The [table checks](../../../../../tests/wasm/callback-subtype-recovery/table.sh) link a fresh table for each client and inspect active and passive initialization.
The [observer](../../../../../tests/wasm/callback-subtype-recovery/table.wast) distinguishes type, null and bounds traps and verifies all slots after a rejected write.
The [variance checks](../../../../../tests/wasm/callback-subtype-recovery/variance.sh) compare the operands observed before each call or trap and check the order and types of multiple results.
Check both the emitted opcode and its result because a normal call can return the same result as a tail call.
Use `callback-tail-recovery` for [single](../../../../../tests/wasm/callback-tail-recovery/single.dx) and [multiple](../../../../../tests/wasm/callback-tail-recovery/multiple.dx) widened tail results.
The [driver](../../../../../tests/wasm/callback-tail-recovery/run.sh) builds all cases in one generator invocation and tests an alternate provider to distinguish dynamic calls from static targets.
Use `record-recovery` for [shared global fields](../../../../../tests/wasm/record-recovery/cell.dx), [nested defaults and float bits](../../../../../tests/wasm/record-recovery/nested.wast) and removal of unused callbacks.
The [layout checks](../../../../../tests/wasm/record-recovery/layout.sh) recover the parent before its children and link seven recursive groups to independent clients.
The [record exchange](../../../../../tests/wasm/record-recovery/leaf.wast) checks identity across module boundaries.
The [incompatible provider](../../../../../tests/wasm/record-recovery/wrong.wast) changes just the constructor's result type while keeping the original reader.
The [numeric checks](../../../../../tests/wasm/record-recovery/numeric.wast) preserve the NaN payload and the [tick host](../../../../../tests/wasm/record-recovery/tick.wast) checks constructor argument order before a trap.
Use `array-global-recovery` for [literal size limits](../../../../../tests/wasm/array-global-recovery/check.dx), [shared nested arrays](../../../../../tests/wasm/array-global-recovery/row.dx) and [packed initializers](../../../../../tests/wasm/array-global-recovery/packed.wast).
The [initializer callback client](../../../../../tests/wasm/array-global-recovery/hooks.wast) varies the imported offset and calls both entries through the exported alias.
Use `concrete-recovery` for [record and array callbacks](../../../../../tests/wasm/concrete-recovery/run.sh), nullable tail calls and equivalent type indices.
The [pair generator](../../../../../tests/wasm/concrete-recovery/check.dx) puts a concrete reference in each position of a two-result callback.
The [recursive group checks](../../../../../tests/wasm/concrete-recovery/recursive.sh) reject incompatible record layouts and group orders.
The [dispatch client](../../../../../tests/wasm/concrete-recovery/step.wat) counts callback entries so a missing callback must trap before the counter changes.

Use `transfer-recovery` for [inherited global aliases](../../../../../tests/wasm/transfer-recovery/globals.wast), [table and array transfers](../../../../../tests/wasm/transfer-recovery/tables.sh) and [inherited cell references](../../../../../tests/wasm/transfer-recovery/reference.wast).
The [export check](../../../../../tests/wasm/transfer-recovery/check.dx) verifies that selecting the alias keeps its initializer private.

Use `inheritance-recovery` for [open records](../../../../../tests/wasm/inheritance-recovery/open.wast), [ancestor identity](../../../../../tests/wasm/inheritance-recovery/ancestor.wast) and recursive parent links.
The [field checks](../../../../../tests/wasm/inheritance-recovery/fields.sh) exercise [recursive visitors](../../../../../tests/wasm/inheritance-recovery/visitor.wast), [exception payloads](../../../../../tests/wasm/inheritance-recovery/caught.wast) and arrays stored in inherited fields.
Keep JavaScript function identity, tag inspection and incompatible argument checks in `gc-recovery`.
When a Wasm client imports a setter with no results, use [`export/values`](../../../../../tests/wasm/inheritance-recovery/recursive-direct.dx) on the dX implementation.
An ordinary `unit/T` export returns an i32 that JavaScript callers can silently discard.

Use `array-boundary-recovery` for [self-referencing arrays](../../../../../tests/wasm/array-boundary-recovery/tree.wast), [shared mutations](../../../../../tests/wasm/array-boundary-recovery/boundary.wast) and [two-result imports](../../../../../tests/wasm/array-boundary-recovery/check.dx).
Link the matching constructor first and change only one result type for each rejection.

Use `function-array-recovery` for [calls through erased references](../../../../../tests/wasm/function-array-recovery/erased.wast), [typed callback arrays](../../../../../tests/wasm/function-array-recovery/typed.wast) and element segment lifetime.
Keep JavaScript function identity checks in `gc-recovery` using the same [array module](../../../../../tests/wasm/function-array-recovery/erased.wat).

Use `numeric-array-recovery` for [exact float bits and vector lanes](../../../../../tests/wasm/numeric-array-recovery/check.dx), [packed reads](../../../../../tests/wasm/numeric-array-recovery/bytes.wast) and [data segment bounds](../../../../../tests/wasm/numeric-array-recovery/data.wast).
The [operation checks](../../../../../tests/wasm/numeric-array-recovery/operations.wast) count callbacks before and after a trapping write.

Use `recursive-recovery` for [array member order](../../../../../tests/wasm/recursive-recovery/check.dx) and [updates through nested arrays](../../../../../tests/wasm/recursive-recovery/links.wast).
The [sibling arrays](../../../../../tests/wasm/recursive-recovery/twins.wat) cross the boundary between single-digit and double-digit type indices.
The [mixed groups](../../../../../tests/wasm/recursive-recovery/groups.sh) exercise recursive arrays and records with independent clients for all four combinations of open and final record members.
Keep `gc-recovery` for JavaScript calls with incompatible arrays, records and null arguments using the same fixtures.

Use `layout-recovery` for [private and structural casts](../../../../../tests/wasm/layout-recovery/run.sh), [list sharing](../../../../../tests/wasm/layout-recovery/joined.dx) and [equivalent parents](../../../../../tests/wasm/layout-recovery/parents.wast).
The [array clients](../../../../../tests/wasm/layout-recovery/arrays.sh) distinguish sibling arrays, check signed 31-bit values and reject imports whose returned array has a different type.
The [recursive record clients](../../../../../tests/wasm/layout-recovery/cycles.sh) share a tail across both callers and check that every reader observes the same object.
For single integer arguments and results, use `check_scalar_calls` in the [recovery helpers](../../../../../tests/wasm/recovery.sh) with `again` for a second recovery or `all` for whole-module recovery.

Use `private-recovery` for [decoder state, aliases and private type markers](../../../../../tests/wasm/private-recovery/run.sh).
The [UTF-8 fixture](../../../../../tests/wasm/private-recovery/check.dx) overwrites its input before decoding the next chunk.
The [byte array client](../../../../../tests/wasm/private-recovery/shared.wast) passes one array from a separate instance to both echo functions and checks identity.

Use `boxed-recovery` for [shared numeric arrays](../../../../../tests/wasm/boxed-recovery/mutation.wast), [operation tables](../../../../../tests/wasm/boxed-recovery/operations.wast) and [enum identity](../../../../../tests/wasm/boxed-recovery/markers.sh).
The operation table client checks the byte after each of six writes to one item through original and recovered writers.
Keep the JavaScript argument checks for incompatible array layouts in `gc-recovery`.

Use `packed-recovery` for [signed and unsigned reads](../../../../../tests/wasm/packed-recovery/check.dx), truncating writes and [cross-module casts](../../../../../tests/wasm/packed-recovery/cast.wast).
The [field client](../../../../../tests/wasm/packed-recovery/fields.wast) reads the original record after each edit.
The [array checks](../../../../../tests/wasm/packed-recovery/arrays.sh) also cover abstract reference fields and both cases of a [packet enum](../../../../../tests/wasm/packed-recovery/packet.dx) with byte or 16-bit storage.
Keep the JavaScript argument checks in `gc-recovery` for the `TypeError` raised when a wider record reaches a narrower parameter.

Use `dependency-recovery` for [recursive records and arrays](../../../../../tests/wasm/dependency-recovery/check.dx) that appear in callback signatures.
The [link checks](../../../../../tests/wasm/dependency-recovery/run.sh) vary one record’s finality or the width of a field in an earlier group.
The [result checks](../../../../../tests/wasm/dependency-recovery/result.sh) exchange callbacks between original and rebuilt providers and distinguish nullable fields, parameters and results.

Use `signature-recovery` for [numeric, vector and reference callbacks](../../../../../tests/wasm/signature-recovery/check.dx) inside recursive records.
The [linked consumers](../../../../../tests/wasm/signature-recovery/run.sh) use both ordinary and tail calls with whole modules and isolated exports.
The [visitor checks](../../../../../tests/wasm/signature-recovery/visits.sh) combine independently recovered exports and verify that higher-order callbacks preserve record identity.
Wasmtime accepted a WAST `(ref.func 1)` expectation when the returned function was at index zero.
For [function reference round trips](../../../../../tests/wasm/signature-recovery/reference.sh), rule out other sources of function references and invoke a distinct callback with an observable effect.

Use `name-recovery` for [type name checks](../../../../../tests/wasm/name-recovery/check.dx) and [array interoperability](../../../../../tests/wasm/name-recovery/array.wast) across original, rebuilt, twice rebuilt and fallback modules.
The [record client](../../../../../tests/wasm/name-recovery/record.wast) exchanges recursive records and the [field fixture](../../../../../tests/wasm/name-recovery/field.wat) checks duplicate, reserved and Unicode field names.
A shared group needs both `check.dx` and `run.sh` for direct dispatch.
Run `tests/run-wasm.sh --shared --list` to diagnose a missing fixture before testing the Node-free path.

Use `cast-recovery` for [reference tests, casts and branches](../../../../../tests/wasm/cast-recovery/check.dx), [array length traps](../../../../../tests/wasm/cast-recovery/length.wast) and [reference equality](../../../../../tests/wasm/cast-recovery/compare.wast).
The [host](../../../../../tests/wasm/cast-recovery/host.wast) checks the input identity and records 1 after reading it and 12 after completing a discarded cast.
Failed casts must leave the trace at 1.

Use `reference-recovery` for [external reference storage](../../../../../tests/wasm/reference-recovery/storage.wast), null traps and [conversion through a record](../../../../../tests/wasm/reference-recovery/convert.wat).
The [nullable local checks](../../../../../tests/wasm/reference-recovery/local.wast) compare identity with `ref.eq` across the original module and three independently recovered exports.
The [selection host](../../../../../tests/wasm/reference-recovery/select-host.wast) records calls to the left operand, right operand and flag as digits 1, 2 and 3.
The [selection checks](../../../../../tests/wasm/reference-recovery/selection.sh) expect 12 after the null trap and 123 on success.
The [exchange checks](../../../../../tests/wasm/reference-recovery/exchange.sh) read the old value across writes to nullable and non-null globals.
The [alias checks](../../../../../tests/wasm/reference-recovery/alias.sh) cover abstract null types and mutable imports and compare recovery diagnostics for both the global and its reader.
The [text reader](../../../../../tests/wasm/reference-recovery/message.wast) casts the abstract reference to a packed UTF-16 array and checks each code unit.
The [packed integer client](../../../../../tests/wasm/reference-recovery/packed-client.dx) imports ordinary dX unit results with [explicit function types](../../../../../docs/spec/external.md).
Use `(ref.null none)` for an expected null internal reference in Wasmtime WAST checks.
Wasmtime 48 rejects a null i31 result against `(ref.null i31)`.
Keep the JavaScript boundary calls in `gc-recovery` to check host object identity and `TypeError` for null arguments to non-null parameters.
Use `table-recovery` for [equality reference identity](../../../../../tests/wasm/table-recovery/identity.wast), [signed packed integers](../../../../../tests/wasm/table-recovery/i31-client.wast) and [invalid table operations](../../../../../tests/wasm/table-recovery/check.dx).
[External table checks](../../../../../tests/wasm/table-recovery/external.wast) exchange opaque tokens with the host and check that the exported table is the original import.
Use `aggregate-recovery` for [record and array identity across conversions](../../../../../tests/wasm/aggregate-recovery/identity.wast).
The [global checks](../../../../../tests/wasm/aggregate-recovery/global.sh) pair each provider and client build with a fresh instance and compare the original, saved and replacement references after a table write.
The [table checks](../../../../../tests/wasm/aggregate-recovery/table.sh) reuse each provider for all three consumer variants and verify that the second read traps after a passive segment clears the slot.
The group checks null and externalized records on every run and uses the Wasmtime C SDK when installed to [supply an opaque host reference](../../../../../tests/wasm/opaque.c) to an immutable global.
Use `callback-field-recovery` for [callbacks stored in arrays and records](../../../../../tests/wasm/callback-field-recovery/check.dx).
The [mutation checks](../../../../../tests/wasm/callback-field-recovery/mutation.wast) keep one object alive while an independent client clears the callback and the provider restores it.
The [record field limits](../../../../../tests/wasm/callback-limit-recovery/record-field.dx) show where records stop inline expansion and where repeated references count separately.
Use `callback-limit-recovery` for [nested signatures and expansion costs](../../../../../tests/wasm/callback-limit-recovery/expansion.dx) and [recursive groups](../../../../../tests/wasm/callback-limit-recovery/group.dx).
Record fields, repeated visitors and factories consume the same expansion budget even when they refer to a shared canonical group.
The [limit checks](../../../../../tests/wasm/callback-limit-recovery/run.sh) validate every input before checking recovery errors because a valid module can exceed the recovery budget.
The [nested callback checks](../../../../../tests/wasm/callback-entry-recovery/nested.sh) call original and individually recovered functions with independent factories and i64 inputs above the exact integer range of a JavaScript number.
The [observer](../../../../../tests/wasm/callback-entry-recovery/nested.wast) distinguishes returned callbacks by behavior and the [checker](../../../../../tests/wasm/callback-entry-recovery/check.dx) verifies which reference reaches the caller.
The broader `callback-recovery` group includes the shared drivers and the [exact import and custom descriptor checks](../../../../../tests/callback-recovery.mjs) on V8.
Use `cli-imports cli-diagnostics cli-indirect-recovery` to check project loading, diagnostics and indirect dispatch without Node.
When an open and a final function type have identical slots, name both types explicitly in the [WAST client](../../../../../tests/wasm/cli-indirect-recovery/open.wast).
An abbreviated parameter and result list can resolve to the open type.
Check that the matching imports link and substituting the final function for the open one fails.
Use `cli-indirect-recovery` for [equivalent recursive record groups and distinct sibling slots](../../../../../tests/wasm/cli-indirect-recovery/records.sh).
Use `cli-callback-recovery` for grouped exports, record fields and [multi-result branches and callbacks](../../../../../tests/wasm/cli-callback-recovery/vectors.sh) before and after recovery.
For [imported functions and aliases](../../../../../tests/wasm/cli-callback-recovery/reexports.sh), check the export index against the function imports alone.
A wrapper can reproduce every [host observation](../../../../../tests/wasm/cli-callback-recovery/provider.wast) while losing the original function identity.
For [recursive callbacks](../../../../../tests/wasm/cli-callback-recovery/siblings.sh), link both relay versions against both provider versions and repeat with reordered siblings.
For [recursive tags](../../../../../tests/wasm/cli-callback-recovery/tags.sh), reject the wrong slot at link time and catch the expected tag to inspect its payload.
For [tag aliases](../../../../../tests/wasm/cli-callback-recovery/tag-alias.wast), instantiate twice and catch the other local tag first to detect accidental sharing.
Run `global-recovery` for [host globals and mutable aliases](../../../../../tests/wasm/global-recovery/globals.wast), identifier collisions and shared memory exports.
The [function global checks](../../../../../tests/wasm/global-recovery/function.sh) combine the export list and local function count with typed calls through the original slot, its alias and the result of a swap.
The [reference global checks](../../../../../tests/wasm/global-recovery/reference.sh) reject strengthened imports even for non-null initializers and [observe writes through a relay](../../../../../tests/wasm/global-recovery/relay.wast).
The [segment checks](../../../../../tests/wasm/global-recovery/segment.sh) corrupt one name map at a time and distinguish memory traps from table traps after the segments are dropped.
For [duplicate names with different types](../../../../../tests/wasm/global-recovery/positional.sh), verify the original import order before giving repeated fields distinct names in a WAST execution copy.
Run with the Wasmtime C SDK to also [bind the untouched binaries by position](../../../../../tests/wasm/global-recovery/positional.c).
Test missing fields before registering complete providers because registering the same module name can leave earlier fields available.
For [mixed imports](../../../../../tests/wasm/global-recovery/imports.sh), compare the ordered names including duplicates and check that incompatible links leave the start counter at zero.
For [overlapping element segments](../../../../../tests/wasm/global-recovery/elements.sh), compare function indices across the index and expression encodings.
For [table aliases](../../../../../tests/wasm/global-recovery/table.wast), copy a function through the host table before clearing the local slot and restoring it through the re-export.
For [memory aliases](../../../../../tests/wasm/global-recovery/memory.wast), write through the re-export and read through the original host import before growing the local memory.
Check the [import index](../../../../../tests/wasm/global-recovery/check.dx) for an immutable global because a local copy can report the same value.
Use `catch-recovery` for [handler order and rethrows](../../../../../tests/wasm/catch-recovery/ordered.wast) with either compiler interface.
Compare the full import set with selected recovery to check that tags referenced only after a catch-all disappear.
The [exception table checks](../../../../../tests/wasm/catch-recovery/table.sh) distinguish tags with the same signature and keep saved exceptions inside Wasm while testing copy, clear and growth.
Pass [legacy try handlers](../../../../../tests/wasm/catch-recovery/legacy.wat) directly to recovery before translating anything.
Wasmtime runs the rebuilt modules and a [standard exception reference](../../../../../tests/wasm/catch-recovery/legacy-reference.wat).
With Binaryen's `--translate-to-exnref` it also executes an independent translation of the original.
For [protected tail calls](../../../../../tests/wasm/values-recovery/protected.wast), give the function reference and table entry distinct results.
Catch target exceptions in the caller and fail if the protected function returns the payload itself.
Check [throw operands](../../../../../tests/wasm/cli-callback-recovery/throw.wast) against the host call sequence after both a completed throw and an operand failure.
For [non-null branches](../../../../../tests/wasm/cli-callback-recovery/non-null.wast), use distinct external references for the taken branch, fallback and rethrown payload.
The [local name tests](../../../../../tests/wasm/cli-callback-recovery/slots.sh) check local defaults, collisions and conditional updates in both modules.
For [function reference globals](../../../../../tests/wasm/cli-recovery-session/reference.wast), compare initializer indices with the [dX checker](../../../../../tests/wasm/cli-recovery-session/check.dx) because two distinct functions can return the same results.
The [vector global client](../../../../../tests/wasm/cli-recovery-session/vectors.wast) writes through both aliases of each provider and observes every lane through a separate direct import.
The [numeric globals](../../../../../tests/wasm/cli-recovery-session/globals.sh) cover wrapping and independent mutations, with [integer reinterpretation](../../../../../tests/wasm/cli-recovery-session/floats.wast) for exact floating point comparisons.
The [private memory, table and tag tests](../../../../../tests/wasm/cli-recovery-session/fields.wast) exercise growth limits, indirect calls and tag identity after exposing the definitions in a test copy.
The [recursive group selections](../../../../../tests/wasm/cli-recovery-session/groups.sh) compare the source for one independent export across supported and unsupported groups.
The [private function edits](../../../../../tests/wasm/cli-recovery-session/private.sh) expose hidden definitions for one revision, verify native result order and check host calls before and after each edit.
The [shared counter](../../../../../tests/wasm/cli-callback-recovery/shared.sh) checks the selected export order, alias indices and start effects.
Use [the resident session](../../../../../tests/wasm/cli-recovery-session/edits.sh) to check escaped export names containing a null byte.
The [open function groups](../../../../../tests/wasm/cli-callback-recovery/open.sh) pass records through both consumers’ tables and check the exact diagnostics for unsupported references to earlier groups.
The [two-pass fixtures](../../../../../tests/wasm/cli-callback-recovery/bindings.sh) check direct import calls, uninitialized table traps and unboxed results.
Use `cli-recovery-pipeline` for [Wasm and WAT pipes, export selection and launcher failures](../../../../../tests/wasm/cli-recovery-pipeline/run.sh).
Use `cli-recovery-session` for [successive edits of a recovered module](../../../../../tests/wasm/cli-recovery-session/run.sh) and [typed callbacks, tables and arrays](../../../../../tests/wasm/cli-recovery-session/edits.sh).
Use `cli-recovery-input` for [long UTF-8 labels, empty export names and exact byte offsets](../../../../../tests/wasm/cli-recovery-input/run.sh).
For [unsupported fields](../../../../../tests/wasm/cli-recovery-input/exports.sh), check for empty output even when the first selected export is valid.
Keep the original selection when checking malformed sections because a missing export can take precedence over later diagnostics.
The [start tests](../../../../../tests/wasm/cli-recovery-input/start.sh) check the host call count before and after a trapping instantiation as well as a local trap.
The [dX fixture](../../../../../tests/wasm/cli-recovery-input/check.dx) changes SIMD lane and atomic fence operands in valid modules and computes the expected offsets independently of the reader.
Use `cli-array-recovery` for [recursive arrays and independently recovered records](../../../../../tests/wasm/cli-array-recovery/run.sh) and [packed array exchange](../../../../../tests/wasm/cli-array-recovery/word.wast).
The [immutable packed cases](../../../../../tests/wasm/cli-array-recovery/immutable-packed.sh) check signed and unsigned reads at both widths and reject exchanging mutable and immutable arrays.
The [unpacked cases](../../../../../tests/wasm/cli-array-recovery/immutable.wast) include recursive links, an empty callback array and an out-of-bounds read.
The [64-bit table cases](../../../../../tests/wasm/cli-callback-recovery/wide.sh) check index widths and [verify table identity](../../../../../tests/wasm/cli-callback-recovery/wide.wast) by writing through each alias.
Use `cli-callback-recovery` to [link null exception references](../../../../../tests/wasm/cli-callback-recovery/exceptions.sh) across original and recovered modules in both directions.
Use `cli-null-recovery` for [function, external and internal null references](../../../../../tests/wasm/cli-null-recovery/run.sh), including argument effects before a null call traps.
The [table clients](../../../../../tests/wasm/cli-null-recovery/tables.sh) check initializers, active segments and writes through an imported table as well as updates to an external reference global.
The [conversion client](../../../../../tests/wasm/cli-null-recovery/conversion.wast) checks the identity of external handles, arrays, boxed floating point values and the imported seed in both directions.
The [upcast](../../../../../tests/wasm/cli-null-recovery/upcast.wast) and [downcast](../../../../../tests/wasm/cli-null-recovery/downcast.wast) clients compare object identity and branch behavior across parent and child types.
The [anyref client](../../../../../tests/wasm/cli-null-recovery/any.wast) exchanges arrays, boxed values and opaque handles and checks that discarded and selected operands still trap.
For recovered source formatting, start with `tests/commands.sh recover-format` to run the branch and loop round trips in isolation.
Use `tests/run-wasm.sh --abi --compiler dx.wasm` for a focused check of module boundaries in both directions.
Use `tests/run-wasm.sh --abi --compiler dx.wasm --optimized` with Binaryen 132 to check optimized links.
Keep fixture stems unique across [ABI suites](../../../../../verify/abi.sh) because parallel batches unpack into one directory.
Run `verify/abi.sh all` after adding fixtures to catch collisions across suites.
Run [integer proofs](../../../../../verify/arithmetic.md) with `verify/integer.sh --compiler dx.wasm --optimized` after changing widening or two-word arithmetic.
Check both the solver verdicts and concrete replay since a plausible counterexample can still report the wrong result for the altered module.
For `command-exports`, `deps` and `type-query`, run `tests/commands.sh --compiler dx.wasm GROUP`.

## Reproducing the reference checks

Reconstruct each table entry with its shared declarations, imports and enclosing expression before comparing diagnostics.
A duplicate declaration can compile in isolation and a generic target can pass until an implementation selects it.
Check the complete message and location because a rejection alone can hide a misleading type name or a lost import alias.

Use a separate checkout of [the archived compiler](https://github.com/dialect-x/dx/tree/5b85825) from `origin/bootstrap/moonbit`.
Keep the entire tree together because the reference embeds library sources and its tests also use the launcher, tools, examples and documentation from that revision.
The verified Linux environment used MoonBit CLI `454d7df`, moonc `ca74ebe6d`, Node.js 26, Wasmtime 48.0.11 and wasm-tools 1.264.0.
Run `moon update` if the package index is missing.

```sh
unset DX_COMPILER
moon check
moon test
moon info
git diff --exit-code
tests/run-wasm.sh
```

Expect 1,181 passing MoonBit tests and no generated interface changes.
For the independent comparison, install the pinned seed with `tools/seed.sh` in that checkout and run `node tests/self-host.mjs` with the matching Wasmtime C API as in the [reference job](https://github.com/dialect-x/dx/blob/5b85825/.github/workflows/compiler-release.yml).
Keep compiler edits in a different checkout until the suite finishes.
