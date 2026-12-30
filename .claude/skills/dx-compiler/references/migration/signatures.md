# Checking signatures and bodies

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

When migrating a rejection test, check the written syntax against the current language before copying its expected error.
If the construct is now valid, test the accepted form alongside the closest malformed input.
For example, an array pattern can bind a suffix with `:rest tail` but rejects a second name after it.
Check the message and offending token in [program tests](../../../../../compiler/program.test.dx) and inspect emitted instructions separately for code generation guarantees.
For a diagnostic with shared setup, use `(marked prefix example message)` in the [diagnostic suite](../../../../../compiler/diagnostic.test.dx).
Put one `|` immediately before the offending token in the example.
The helper removes the marker and computes the line and Unicode scalar column after the prefix.
Use explicit coordinates when testing the location calculation itself.
When changing a reader diagnostic, search for its old wording in `tests/signatures.mjs` and run `tests/commands.sh signature-queries` alongside the dX diagnostic suite.

For [dX signature checks](../lookup/declarations.md#checking-a-written-signature), run `./dx test compiler/signature.test.dx` and `tests/commands.sh signature-queries`.
Exercise an alias that names a type local to the alias’s module and takes a caller type argument with the same spelling.
Resolve the alias body in the defining scope and display its expansion in the function’s scope.
Use `(function/alias-contract)` for declarations and results and `(function/alias-contract false)` for checked inputs and storage.
Ordinary annotations and type arguments use no resolver.
Keep all three contexts distinct in the cache of closed aliases.
A parameterless alias with a compound body can share its successful expansion while each use retains its written token.
Do not cache an expansion reached within an active native declaration because its back edge depends on that declaration.
Check a forwarding alias first as a result, then as a field, a parameter and an ordinary type argument.
Exercise deeply nested syntax with `./dx test --filter 'deep annotations' compiler/signature.test.dx compiler/revision.test.dx`.
Measure checking, querying and module emission separately when a deep annotation slows the suite.
For a layout key change, compare the emitted bytes for deeply nested arrays and native function references with the current compiler.
Use a compound callback slot on each side of a scalar sibling and include a compound sibling to exercise the count used when the traversal moves back to its parent.
Compare nullable and exact wrappers with scalar and compound siblings in both slot orders.
Verify the original layout keys at and around the compound-count limit because output comparisons can miss changes to bucket placement.
Exercise long alias chains in both declaration orders on the default guest stack.
Check chains through ordinary annotations, callback inputs, standard wrappers and helper rows with named result cases.
Keep the defining context and the read mode on each continuation until it restores the caller.
Check the exact error and token for a deep invalid row and a cycle across siblings.
Compare a successful edit, an invalid leaf and a repair in the same session.
Preserve the distinction between callback inputs and ordinary results in the [annotation reader](../../../../../compiler/signature.dx).
Compare declaration identity separately from rendered text.
For a type mismatch, use `signature/render-in` with the caller’s namespace on both sides.
Render the resolved definition through `symbol/display-name` so a local alias named `std` survives and a shadowed standard prefix stays qualified.
Run `node tests/check-session.mjs --compiler FILE.wasm --names` to check fresh and resident answers after changing only imports.

For [body checks](../lookup/body.md), use `./dx test compiler/body.test.dx` to verify the typed tree.
Run `node tests/signatures.mjs --compiler FILE.wasm --emit` for the full emission suite with one compiled command.
Each signature and emission request uses a fresh WASI instance with its own streams and preopened directories.
Use this in-process path only for trusted compiler fixtures.
When changing the host, compare raw output, errors and exit status against the standalone command and repeat the checks with a low descriptor limit.
Use `--items` for declaration checks and `--exports` for export boundaries.
When adding a case, run the focused group and check that the full suite includes it.

Use `derive-emission` for display, JSON, hashing, equality and enum values.
Use `inference-emission` for applied lambdas, local projections and receiver patterns and `siblings-emission` for inference across expressions.
Use `patterns-emission` for casts, nullable values, named blocks and packed or wide patterns.
Use `float-emission` for floating-point operations and formatting and `core-emission` for integer expressions, matching, control flow and specialization.

For standalone scalar emission, run `tests/commands.sh --compiler FILE.wasm scalar-emission`.
Use [the scalar fixtures](../../../../../tests/scalar.mjs) to check returned words and traps independently of compiler output.
Keep integers in BigInt until rounding to the target precision because an intermediate binary64 conversion can round onto a binary32 midpoint.

Run `tests/commands.sh --compiler FILE.wasm simd-emission memory-emission` for vector operations and linear memory.
Use `node tests/signatures.mjs --compiler FILE.wasm --numeric` to include scalar checks in one compiler setup.
In [vector fixtures](../../../../../tests/vector-emission.mjs), pair each dX operation with an explicit Wasm instruction and compare both halves using inputs whose halves differ.
Run relaxed operations on the same engine because valid results may vary across engines.
When replacing generated cases, compare the previous function bodies and input lists with the new ones before removing the old generator.

Run `tests/commands.sh --compiler FILE.wasm tables-emission globals-emission` for indirect calls, traps and stateful globals.
Keep a single instance for ordered calls that observe earlier writes.

Run `tests/commands.sh --compiler FILE.wasm arrays-emission text-emission propagation-emission` for arrays, text and early returns.
Compare raw WasmGC references when identity matters and use a separate module to read back contents when testing mutation.
After a trapping fill or copy, verify the entire destination still matches its initial contents.
Use distinct source and destination arrays as well as overlapping ranges on one array.

Run `tests/commands.sh --compiler FILE.wasm callbacks-emission` for closure captures and cross-module invocation.
Resolve a local by binder identity in the current function before sharing its slot.
Use `read-slot` for a non-null callback because a matched reference can occupy nullable storage.
When sharing captures, compare both the parent slot and its Wasm representation and keep a binding for each token.
If you change a closure layout, check both directions against the independent Wasm fixture in `checkCallbacks`.
Verify that the host still rejects a function with a different result type that shares the same Wasm storage.

Use `native-emission` for native function references and unboxed results, `bindings-emission` for constructors and destructuring, `host-emission` for imports and exports and `continuations-emission` for stack switching.
Check each returned slot against an independent peer and count calls in both directions.
A sum can hide reordered results or offsetting errors.
Run `node tests/signatures.mjs --compiler FILE.wasm --exports` for the combined export checks and include `native-emission` separately for result specialization.

Use `views-emission` for packed receivers, `implementations-emission` for method targets and trait requirements and `associated-emission` for projections and associated type inference.
Run `./dx test tests/trait-views.test.dx` for stored receivers and dispatch order.
For declaration errors, pass the exact location and message after the source name to `checkTraitError`.

Use `nominal-emission` for records, enums and generic type identity across modules.
In `compareEmission`, put invalid host arguments under `rejected` for a JavaScript `TypeError` and valid arguments that trap inside Wasm under `traps`.

When a new `compiler/*.dx` entry point sits outside the existing import graphs, add the entry to `compilerEntries` in [the signature checks](../../../../../tests/signatures.mjs).
Run `tests/commands.sh --compiler FILE.wasm source-emission` with a current compiler.
This compares the generated checker against the command for every compiler declaration, including private helpers pulled in by the new entry.

Add each standalone emission group as `all NAME-emission emit` to [the command group list](../../../../../tests/command-groups.txt) and its matching `--NAME` entry to `focused` in [the comparison suite](../../../../../tests/signatures.mjs).
Run the new group with `command-runner` to check registration and the isolated driver fixture.
When the driver imports a new local file, include that dependency in the fixture.

For focused dX checks, add `--quick` after `--numeric`, `--arrays`, `--continuations`, `--tables`, `--globals` or `--implementations`.
This builds the dX command from the current checkout and runs the same fixtures, including their output and diagnostic assertions.
Without an explicit compiler, omit `--quick` to compare each emitted binary or diagnostic with a rebuilt in-memory dX compiler.
With an explicit compiler, request `--emit` or `--all` to run that comparison.
The full parallel run builds one adapter for all emission workers and verifies two more generations in the core group.
Keep the full run and focused checks on the same group list so new assertions reach both paths.
Run `tests/commands.sh --compiler FILE.wasm signature-queries type-query`.
The signature checks compare declaration and body queries with the same compiler’s file-based editor answers.
They omit inferred callback rows when comparing unannotated types, so keep the separate editor checks for exact effects.
For conflicting labeled arguments, test both written orders and pin the diagnostic to the offending token.

Include shadowed names and a call through an import alias.
Check binder identity directly because a wrong reference can still produce the expected result type.
For generic calls, compare resolved types with `signature/same` and inspect the ordered type arguments on the `Function` node.
The result token may still name the original type parameter after substitution.

For delayed inference, put the expression in a `let` initializer to remove the enclosing result hint.
Compare a constructor with a generic call in the same branch.
Only the former can take its type from a sibling branch.
Check a shadowed binder after resolving a pending match arm.
Keep an unresolved nested call chain in the comparison suite to catch repeated work when no new type variable has been bound.

Keep the complete written result form alongside its inference plan in `body/Probe`.
The type token alone may cover only the head of a compound annotation and miss a conflicting payload.
Run `node tests/check-session.mjs --compiler FILE.wasm --exits --results` after changing this path.
Compare nested callbacks, private helpers and a pending expression inside a local initializer.
When a raised payload and the successful result both need context, repair them independently.
Keep the outer result shape when reporting the inner hole so a later hint can still complete the call.
Use a parameter in the condition to catch retries that accidentally run outside the lambda’s scope.
Use the [diagnostic comparison](../tooling.md) for the wider callback corpus.
If neither arm supplies a complete type, check whether a later arm solved the parameter mentioned in an earlier diagnostic.
Two callbacks returning only `Ok` should still leave the error type open.
When testing sibling callback hints, swap the arms and vary an identity body, an explicit return, a trap and an array literal.
Inferring only from the sibling’s inputs can expose a whole-function conflict but also hide a more precise diagnostic on the literal.
Check that an empty literal or a trap still receives a result hint when it needs one.
