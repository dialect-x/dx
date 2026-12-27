# Executable output

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Use [emit](../lookup/emission.md#emitting-an-executable-function) to exercise the migrated backend.
Run `node tests/signatures.mjs --emit` during lowering edits.

Reserve function indices on discovery so recursive calls see a stable target.
Test both a deep tail cycle and a non-tail recursive call with pending arithmetic.
Add an unreachable helper with a type outside the lowering subset and require identical bytes.
For reordered labels, preserve evaluation order before loading arguments by parameter slot.
Compare a shadowed local by binder identity and exercise both sides of index 127.

For specialization, use `instance/key` to find candidates and compare declaration identity and resolved type arguments before reusing a function index.
Run the growth check before reusing a specialization reached by a different path.
When changing the key, run `verify/effect.sh --model methods --mutate` to confirm that a collision still exercises full type equality.
Equal Wasm storage types alone cannot establish dX type identity.
Test two instantiations, a repeated one through another generic and a recursive call.
Keep substitution in `emit/instance` and `emit/specialize` when a call or method can reach `instance/expanding`.
Reusing a fixed receiver from a previous invocation can make a finite reset look like a growing argument.
In `layout/resolve`, look up an existing node first and separate type occurrences before expanding a new layout.
Exercise a value that appears both directly and inside an array in a nested pair with `./dx test tests/standalone/specialization.test.dx support/vendor/technical-analysis/crossing.test.dx`.
When checking recursive growth, pass the same generic argument to several slots and move an existing wrapper between them.
Compare against the depth simulation in `compiler/program.test.dx` and run `tests/standalone/specialization.test.dx` to exercise both call and layout emission.
Exercise both slots of a finite nominal chain with a compound sibling.
A key that follows only the first compound child can put every level in one bucket.
Constructor counts can rule out growth but a larger argument must still wrap the original occurrence in the same slot.
Run `./dx test --filter 'generic expansion guards' compiler/signature.test.dx compiler/pipeline.test.dx` for forwarded occurrences, named callbacks and the counting budget.
For a standard import, compare bytes with and without the unused import.
Then exercise a call that reaches a private helper in the imported namespace.
Probe exported booleans with raw host values such as `-1` and `2`.

For floating-point reinterpretation, pass integer bits into Wasm and return integer bits after both conversions.
Keep NaN payloads inside Wasm so host number conversion cannot change them.
For early returns, test both a direct tail call and a return inside a loop in an inline error mapper.
Count both the loop and its enclosing block when computing the branch depth to the mapper result.

When emitting a local function index in a body, use `binary/function-index`.
It defers the immediate until the writer knows how many imports precede local functions.
Use `binary/unsigned` for a raw import index.
Check direct calls, tail calls, callback references, the start function and a shift across index 127.
For memory instructions, check a nonzero memory index, bounds and the host export separately.

When removing recursive descent, test mixed operators, both nesting directions and early exits with the default stack limit.
A deep expression can compile and still exhaust the stack during an editor query.
Use `tests/run-wasm.sh arithmetic` and check `type` and `definition` at the deepest operand.

For nested enum constructors, isolate checking from emission and both from the cursor walk.
Use `./dx build --source-map compiler/lookup.dx -o "$work/named.wasm"` and pass the named compiler to the failing command to identify recursive frames.
Use `body/constructor-steps` for direct record and enum children and `body/collect-input` to share type evidence with ordinary argument inference.
Keep the retry path through `body/finish-inputs` for children that need a later sibling.
For recursive generic inputs, give only the outer constructor an explicit type.
Repeating the annotation can hide a growing chain of `Substitution` nodes.
Check that `signature/resolve` keeps the current use site and shares the forwarded argument in `compiler/signature.test.dx`.
Keep record fields, case payloads and implicit optional wrappers on the same `emit/ConstructorStep` stack.
Use `emit/field-args` to spill reordered fields and `emit/case-args` to emit the tag before the payloads.
Follow the child under the cursor in tail position in `position/visit`.
Check the written token first because a generated payload can share the source range of its `variant/fn` case.
Run `./dx test --compiler FILE.wasm compiler/position.test.dx` before a full rebuild when changing cursor traversal.
That test compiles the current query implementation even when the seed predates the edit.
Pass the chain directly to a helper under `:effects []` to exercise `effect/descend` as well.
An unannotated entry can pass every other depth check without reaching that walk.
Check both chains in `tests/commands.sh constructor-depth` and run `node tests/check-session.mjs --compiler FILE.wasm --constructors` for dependency edits and delayed generic payloads.
Group cursor assertions on the same deep input with `checkPositions` so they share one checker session.

For conditionals, run `tests/run-wasm.sh --runtime --compiler FILE.wasm` on a self-built compiler.
Small changes to the emitter can grow its own Wasm stack frames even for unrelated input.
Check both arms through `branch-steps` and follow the cursor through `visit` in `compiler/position.dx`.

Run the `depth` group for nested bindings, field writes, partial annotations and generic applications.
For nested bindings, vary the position in `let/*` and test both the initializer and the body.
Check the innermost local with `type` and `definition` even after the program runs successfully.
A successful `check` alone can miss an overflow during emission or cursor traversal.
Test a successful chain with observable effects and a chain interrupted by a return.
Resolve substitutions with `signature/underlying` before comparing a generic parameter with its binder.
Check definition queries separately for interrupted calls because the typed tree can omit the callee.

Use `function-refs` to exercise native signature widening and test both operand orders.
Check the alias inside a nullable wrapper as well as the outer alias.
A closure cannot join a native function reference.

For exception handlers, run the `exceptions` group.
Keep the first handler’s payload block innermost and emit table entries in source order.
Check both the normal branch past the handlers and a transfer from an early arm to an enclosing label.

For loop transfers, use the resolved loop form as the target identity.
Count both the loop and its surrounding exit block when crossing a nested loop.
Run `tests/run-wasm.sh loops` and repeat with `--compiler FILE.wasm` before the group name.
When a typed initializer always exits, check later bindings against its declared type and verify that only earlier effects run.

For match lowering, check both the number of subject calls in the emitted code and a trap in a skipped guard.
Test ranges spanning the signed boundary and the full integer domain.
To probe a private helper, expose it only in a test copy or add a public wrapper there.
Include the types in its public signature when adjusting fixture visibility.
Keep a negative test that rejects direct exports of private functions from the original source.

When adding a Wasm value type, exercise a conditional, match result, local and reordered labeled argument of that type.
Use the destination parameter layout for argument spills.
A trapping expression has no normal value but Wasm still checks the types of local reloads.
Preserve unreachable control flow after a nested block whose arms all exit.
Check validation as well as the runtime trap.

Pass the same foreign GC reference to independently compiled functions to check interoperability and identity.
Compare freshly allocated text results by reading code units.
Include malformed input from a foreign array when testing UTF-16 validation.
For formatted output, check a surrogate pair split across two fragments and a single argument that must retain its identity.
Run the focused emission tests independently so their standard library fixtures never depend on setup from later checks.

When adding a GC type, request its index through `binary/Heap`.
Use signed LEB128 for heap types in reference encodings and unsigned indices for GC instructions.
Test both discovery orders with text and require that a program using only the new type omits the packed text array.
Check literal initialization when the text index is nonzero.
When adding an array layout, check mutability in the type key, binary encoding, recovery key, recursive group ordering and evaluation preview.
Exchange values between independently assembled and rebuilt modules in both directions.
Test copying from an immutable source and reject an immutable destination even when the copy length is zero.

For mutable arrays, compare contents and identity separately and give each execution fresh input when mutations could mask a mismatch.

For record copies, test a replacement that mutates an inherited field on the original.
Read that field before running the replacement.
When alternatives bind references from different fields, give each shared local the correct nullable heap type and narrow on read after the successful branch initializes it.
See `checkRecords` in [the comparison suite](../../../../../tests/signatures.mjs).

For enum interop, pass one foreign value to both modules’ exports.
Preserve the entire recursion group, including the order of cases with equal payloads.
Count a group once in the type section and count every subtype when assigning heap indices.
Use a case index above 63 to catch unsigned encodings of signed `ref.cast` immediates.

Run `node tests/propagation.mjs ADAPTER.wasm COMMAND.wasm` to check standalone signatures, emission, diagnostics and execution.
For propagation, check failure identity when the operand matches the destination and change the success layout in a second test.
Put an observable mutation in the operand and another in the mapper or fallback.
An inlined mapper needs its own return boundary.
Use `nested` for expression lowering inside a new Wasm control block and test an early exit inside a nested match.

For imported types, test both directions of interop with independently built producers and consumers.
Include a phantom type argument, a tag-only enum and an identity longer than 32 bytes.
Use the defining namespace for the marker even when the caller imports it under an alias.

For callbacks, exchange closures and native references between independently built modules in both directions.
Use `node tests/signatures.mjs --exports` to check the native boundary.
Call a private identity function through a returned reference with a raw boolean argument of 7 and expect 1.
A predicate that only tests for zero would hide a missing normalization step.
Reject a callback with the same Wasm field types but a different boolean or unit position.
Bind one captured variable two lambdas out and check another capture through mutation of a shared object.
For an indirect call, evaluate the callee once before the arguments and load its code reference last.
Only a closure needs a field lookup and an implicit environment argument.
Use the `calls` group for long application chains and the cutoff between unrolled calls and a counted loop.
When changing call lowering, run `tests/commands.sh --compiler FILE.wasm arithmetic-map` to check call locations and compare the stripped mapped binary with the ordinary build.

For recursive layouts, reserve all member indices before writing fields and keep the nominal markers after all members.
Sort by UTF-16 length and then by code unit.
Test arrays nested through records separately from unbounded generic expansion.
Check that the original parsed children cross the module boundary by reference.
