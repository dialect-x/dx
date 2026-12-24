# Numeric literals, branches and exits

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For explicit floating-point literals, follow `float-literal` in `body.dx` and `word` in `emit.dx`.
Keep the original binary32 decimal string until rounding to avoid a second rounding through binary64.
Run `node tests/signatures.mjs --items` to compare both widths across literals, arithmetic, comparisons and formatting.

Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body scan` for `raise` and `try/result`.
During inference, follow `record-failure` for an error type supplied by a concrete raise or unmapped propagation.
After checking the payload, `raise-error` builds a `Return` containing the resolved `Err` variant.
Use the whole form for the synthetic constructor token so definition queries only see written names.
Check effect inference on both the direct return and a branch that exits before the rest of a binding sequence.
The final check requires a complete result type.
The successful value can differ from the enclosing success type.
Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/argument.dx body prepare-commands` for a callback that needs only the enclosing error type.
The call to `array/try-for-each` returns a unit success while the enclosing function returns a map.
A `:map-error` callback translates the operand’s error into the error expected at the return site.
The expected success type can guide the operand even when the mapper changes the failure type.
See `json/read-as` for a call to `decode` that needs this evidence.
When the operand itself has a partial result type, `try-value` can recover its missing error type from a typed mapper input.
Check the origin of the partial type before retrying so a nested argument cannot supply the operand’s type.
Keep every known slot on a retry.
Test a nested nullary constructor that needs the expected success type while the mapper determines the error in [the standalone result tests](../../../../../tests/standalone/result.test.dx).
Use [the propagation tests](../../../../../tests/propagation.test.dx) to check that deferred errors retain their lexical scope.
Join the branches in `probe.errors` separately from successful returns before checking the lambda again.
Use `try/option` for a missing option or supply `:error` inside a function returning a result.
The backend emits named and inline lambda mappers and evaluates fallback expressions only on absence.
For a fresh success, `emit/propagate` lowers the payload directly after the checker validates the entire expression.
For a direct standard-library recovery call on a fresh success, `recovered` evaluates the payload before the callback expression.
The local step stack can discard a literal callback after processing any enclosing bindings or sequence.
For a fresh failure, `propagate-failure` constructs the destination variant and emits an exit at the current depth.
Use `strict` when the parent can discard its remaining work on an unconditional exit.
Use `expression` at a conditional arm or callback boundary so a local exit cannot suppress the caller’s continuation.
For known guards, keep `body/boolean-tail` consistent across `effect/constant-boolean` and `fold/simplify-arm`.
A known final value can follow calls or an early exit.
Test both the effect report and a command with no implementation for the unreachable import.

When pruning branches, use the same decision in `fold/control` for local reads, direct lambda captures and emission.
For short-circuit operations, use `fold/logical-prefix` in both invocation analysis and command emission.
Keep type checking and callback obligations on the full expression.
Test a skipped call alongside the same call before the decisive operand and in an eager `select`.
Compare a command with its minimal equivalent and run a dynamic prefix with a host callback and a trapping operand.
Use `tests/run-wasm.sh --changed` for [branch and aggregate fixtures](../../../../../docs/spec/emission-tests.md#optimization-checks).
Run `tests/commands.sh command-exports` at integration to include the command diagnostics.
Keep runtime assertions on both paths and scope exact instruction or byte comparisons to the compiler that promises that layout.
A reversed conditional can have the same behavior with a different instruction sequence.
Compare each compiler’s output with its own direct payload and instantiate without an unused handler import.
When adding many builds of the same entry, use a resident session and keep a cold CLI comparison.
Verify that the same fixtures return identical bytes through both paths before switching.
See `checkPropagation` in the comparison suite for executable examples.

For a wrong `leave` destination, compare the binder token in `leave-block` with the stack in `emit.dx`.
Count every intervening Wasm control frame in `nested`, including anonymous frames introduced by short-circuit logic.
Start each lambda with a fresh label scope.
Run `node tests/signatures.mjs --items` for the shadowing and branch depth comparisons in `checkNamedBlocks`.

For receiver and static methods, follow `declaring-trait`, `method-signature` and `resolve-method` in `trait.dx`.
Keep the requested trait for checking receiver evidence and the declaring trait for dispatch.
Validate the default against an abstract receiver in `check-default` even when every implementation overrides it.
Specialize a default with the entire receiver and an explicit constructor implementation with the receiver’s arguments.
Check namespace resolution with a private default and a same-named caller function.
Run `./dx test --compiler FILE.wasm tests/default-method.test.dx tests/static-methods.test.dx` and `node tests/signatures.mjs --items`.

To exercise derived bounds, run the graph query with `--entry compiler/symbol.dx`.
The index uses derived equality and hashing on its key.
See `derive.dx` for field and payload requirements on standard `Eq`, `Hash`, `Ord`, `text/Display`, `enum/Values`, `default/T`, `json/Decode` and `json/Encode`.
Exercise a declaration without callers through `check` before testing the method through `emit`.
Follow `program/check-type` into `trait/check-derivations` for conflicts and `derive/validate` for the requirements of each member.
Use `./dx test --filter deriv compiler/program.test.dx` to cover recursive declarations, unused implementations and specialized overlaps.
Follow `trait/constructor-bounds` into `derive/require` for the traits a container demands of each argument.
The checker records each parameter slot and trait once in `derive/mark` and replays the requirements at actual type arguments in `derive/derived-bound`.
Use `derive/check-parents` for inherited obligations on the receiver.
For missing bounds, follow `derive/through` and `derive/explain`.
Keep the first path for each parameter and trait and substitute concrete types only when rendering a failure.
A finite proof can still produce exponentially many lines when two applications share a nested requirement.
Reserve space for the outer field before expanding children and test the omission marker with the repeated-layer case.
Run `node tests/check-session.mjs --compiler FILE.wasm --derivations` to verify field edits in an imported record while the caller stays unchanged.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" derived-traits` for defaults, set equality, nested maps and missing bounds.
For ordering, follow `method-work`, `derived-enum` and `derived-fields` in `emit.dx`.
Check short-circuiting with a trapping comparison in a later field and check tie handling with distinct equal references.
Run `./dx test --compiler FILE.wasm tests/bool-order.test.dx tests/duration.test.dx tests/enum-hash.test.dx`.
For `enum/Values`, follow `check-values` in `derive.dx` and `enum-values` in `emit.dx` through ordinary array lowering.
For `default/T`, trace the eager field dependencies through `derive/check-eager` and the zero-argument method through `body/default-record` and `emit/lower-generated`.
Follow `body/derive-method` to the record decoder or to `derive-form.dx` for display, enum decoding and both encoders.
When adding a generated method, include its operation in `emit/can-reuse` so different traits on one receiver get distinct bodies.
Run `tests/derived-display.test.dx` for field read order and `tests/json-encode.test.dx` for a receiver with multiple derivations.
The record decoder resolves helpers inside `std/json`.
Generated forms that access opaque fields or cases use the declaration's import alias.
When adding a second method for the same type, test both methods in a single export to catch collisions in the work queue.
Run `node tests/signatures.mjs --items` for round trips, recursive payloads, error paths and opaque records.
Use `node tests/bootstrap.mjs lib/dx.wasm` to compare the rebuilt location command with the production version.

The `check` query validates local functions and entry-file tests without executing them.
Keep test validation out of ordinary builds and imported files.
Run `./dx test FILE` for execution results.

This query covers a subset of dX.
Use `compiler/program.test.dx` for vector defaults and the tests for delayed calls when checking inference from later uses of a local function.
Use `./dx check FILE` to validate the whole program.
