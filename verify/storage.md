# Bounds on stored callbacks

[Verification](README.md) · [Effect models](models.md) · [Running the verifier](effects.md)

## Paired and optional result storage

The [dX result storage models](result-storage.dx) generate a single `store.dx` library for any selection of the five models.
Its paired declarations give the success and failure callbacks different bounds.
Its forwarding declarations let `resultFields`, `resultWrites` and `resultPayloads` vary the signature while keeping the stored type fixed.
The [model tests](result-storage.test.dx) check both input values, alias order and the diagnostic for each kind of write.
The [callback predictions](diagnostic.dx) distinguish the source name `store/tick` from its host name `env.tick` and identify the field, argument or payload that requires the proof.

Run `node verify/effect.mjs --model pairedStorage --mutate` for 80 writes of a closure or native reference to imported storage.
Compare construction, replacement, mutation through an alias and direct or indirect enum construction.
Exercise both inputs while invoking either callback, selecting just one case or discarding the result.
Check that setup still runs on discard and that removing the assignment proof permits a forbidden host call.

Run `node verify/effect.mjs --model optionalResultStorage --mutate` for the same 80 writes with two standard options around each result.
Compare immediate setup with invocation through two `Some` patterns.
Skipping the payload proof beneath the options must allow an error callback to invoke the success case’s import.

## Result fields, writes and payloads

Run `node verify/effect.mjs --model resultFields --model resultWrites --model resultPayloads --mutate` for 312 pairs of programs storing a bounded callback inside a standard result.
Exercise imported fields, copies, writes through aliases and direct and applied constructors with both result cases.
Check reads through field access and patterns followed by `try/result`.
A discarded write must satisfy the same bound while requiring no host permission to construct a directly stored lambda.
Compare the Wasm bytes for inline and aliased forwarding signatures with the same nominal storage type.
Replay rejected writes with an unchecked storage declaration and confirm that removing each proof lets a forbidden import run.

## Effects during storage

Run `node verify/effect.mjs --model storageSetup --mutate` to compare the reported imports with 420 executions of 210 programs.
The [dX generator](pattern.dx) predicts 180 denials and 30 accepted programs.
Its [tests](pattern.test.dx) check that removing the root bound for replay leaves the callback's own contract intact.
Store direct, nested optional and result callbacks through construction, copying, assignment and direct or applied enum constructors.
Compare a discarded write with a later invocation under both input flags.
The setup import runs in a guard, match subject, condition, sequence, binding or selection.
The invocation import runs only when the callback is selected and used.
Removing the guard visit from `compiler/demand.dx` must admit a program that calls the forbidden setup import.

## Field bounds and writes

The [dX storage models](storage.dx) generate the next five sets of programs in pairs.
Each pair declares the same callback inline and through a generic alias declared after its use.
Compare the Wasm bytes of accepted pairs and the diagnostics of rejected pairs.
Replay rejected pairs with the same unchecked inline declaration.
The [model tests](storage.test.dx) count denied callbacks separately from calls that actually execute.

Run `node verify/effect.mjs --model fieldBounds --mutate` for 144 pairs of immutable record programs.
Supply a closure or native reference at construction or replace it in a copy.
Read the field directly, destructure the record or discard it.
Check both host counters and the result after removing bounds from rejected programs.
Skipping the field proof must let a forbidden callback execute.

Run `node verify/effect.mjs --model optionalFields --mutate` for 288 pairs of fields containing an optional closure or native reference.
Vary the bound, target, presence modifier and whether the record is used.
Supply the field by name, by position or in a copy.
Check absent values against both host counters and require an executed counterexample when the field proof is removed.

Run `node verify/effect.mjs --model fieldWrites --mutate` for 168 pairs of assignments to bounded mutable fields.
Start with a local callback and write through the original record or a second reference.
Read the field directly, destructure it or discard the write result without invoking a callback.
Include clearing an optional field and assigning closures and native references.
Removing just the assignment check must expose a forbidden host call even with construction checks intact.

## Payload bounds and constructor aliases

Run `node verify/effect.mjs --model payloadBounds --mutate` for 224 pairs of enum constructions.
Place a closure or native reference in either slot directly or inside one standard option.
Use `variant` or immediate `apply` and either match the result in a helper or discard it.
Check the case name and one-based position in each rejection.
The mutation skips the payload proof and must execute a forbidden callback through a match.

Run `node verify/effect.mjs --model constructorAliases --mutate` to check 96 pairs of constructor alias calls.
Vary the owner, callback representation, option wrapper, call syntax and whether the program uses the result.
The generic case first specializes at a different type.
Check the alias name and the forbidden import in each rejection.
The mutation drops the proof at the alias call while retaining the earlier call and must execute the disallowed callback.
