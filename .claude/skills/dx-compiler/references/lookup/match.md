# Match patterns, references and packed fields

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For `match`, the checker supports enum cases, nested payload patterns, boolean, text and i32 literals, inclusive i32 ranges, `:or` alternatives, `_`, `:as` aliases and `:when` guards.
In `pattern/collect-choices`, flatten adjacent `:or` groups before choosing the canonical binding tokens.
Keep unions inside constructors, aliases and fields local to the child pattern.
Run `./dx test --filter alternative compiler/body.test.dx` for binding identities and locations.
Run `tests/run-wasm.sh cli-diagnostics` for imported pattern errors and `tests/commands.sh pattern-edits patterns-emission` for source edits and emission.
Use `tests/run-wasm.sh --runtime --adapter ADAPTER.wasm` for guard order and side effects.
Each guard and body can use the bindings of its own pattern.
A guarded arm contributes no coverage because the guard may fail.

When changing coverage traversal, keep rows in their existing order until `add-row` expands the leading alternatives and prepends them.
Test an ignored column before a choice and a constrained sibling with `./dx test --filter 'an ignored field keeps' compiler/program.test.dx`.
Check that filling the reported gap succeeds and repeating an earlier combination still fails.

In `specialize`, distinguish no matching row from a matched row whose next column expands to no alternatives.
The coverage API accepts an empty choice even though ordinary source patterns require alternatives.
Run `./dx test --filter 'a repeated case' compiler/coverage.test.dx` when combining row selection and expansion.

For checked references, start with `reference.dx` and compare `pattern/narrow` with `body/cast`.
Use a namespace for a record meant to have runtime identity.
A concrete `:is` arm covers one type in an open class, so retain a witness for the rest of that class.
Check the missing case with `checkReferenceCasts` in `tests/signatures.mjs`.
Emit a signed heap index for a cast, including negative indices for abstract heap types.
Use both source and destination indices for `array.copy` when element types differ.
Run `./dx test --compiler FILE.wasm tests/reference-cast.test.dx tests/closure-casts.test.dx tests/checked-patterns.test.dx tests/reference-arrays.test.dx`.

For scalar literals, trace `pattern/literal` and check the innermost field type after alias resolution.
Run `./dx test compiler/diagnostic.test.dx tests/standalone/pattern.test.dx` to check locations and execute the corresponding valid patterns.
For nullable patterns, look for the reader’s `Null` value and the `non-null` form in `pattern/check`.
Resolve a shared spelling against the subject type before checking arity so an enum constructor can still use that name.
Treat null and presence as two cases in coverage.
In `layout.dx`, follow the inner reference for heap dependencies and keep nullability on the field or value itself.
When adding a type constructor, also check its encoding in `identity.dx`.
Pass a generic record with a phantom argument between independently built modules in `checkNominalTypes`.
An ordinary round trip inside one module can hide an incompatible marker.

In `emit.dx`, a nullable local can represent a source value or temporary storage for a non-null pattern binding.
Only narrow the latter when reading it, including when forwarding a capture through a closure.
Check both paths with `./dx test --compiler FILE.wasm tests/nullable-value.test.dx tests/nullable-patterns.test.dx`.
Use `node tests/signatures.mjs --items` for missing cases, redundant arms and the explicit null trap.

For packed record fields, follow `record/width` through `layout.dx` to `binary/write-struct`.
Verify unsigned loads on direct reads, copies, patterns and derived operations with `tests/fields.test.dx`.
An omitted packed field still constrains the domain of a wildcard during exhaustiveness checking.
Keep the full declaration in the coverage matrix so `coverage/candidate` can recover each field’s limit.
Check `checkPackedFields` in `tests/signatures.mjs` for Wasm storage widths and diagnostics.

For array patterns, trace `pattern.dx` for element types, `match/reachable` for typed coverage rows, `coverage/after-guard` for mutation through aliases and `emit.dx` for length checks before projection.
Treat ignored and named suffixes alike for coverage.
Only `Capture` needs a copy before the guard, with an empty branch that never reads a seed element.
Run `tests/run-wasm.sh --compiler FILE.wasm arrays bytes` to exercise both storage layouts and check the Wasm for bare `:rest`.
Keep packed byte bounds local to the pattern so that a bound byte has the full integer domain when matched again in its body.
Check the behavior with `./dx test --compiler FILE.wasm compiler/binary.test.dx tests/byte-array.test.dx tests/array-patterns.test.dx`.
Use `node tests/signatures.mjs --items` to compare rejected byte patterns and count unsigned loads in the emitted Wasm.
To check nested patterns in the checker itself, run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/coverage.dx body specialize`.

Run `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body header module-name visit` to check nested record and array patterns in one batch.
For field identity, inspect the projections in `declaration/PatternOp` before coverage reorders them.
Each projection keeps the label occurrence, resolved field and typed subpattern.
Even shorthand such as `{:ok}` has separate label and binder tokens.

Try `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body valid-path valid` for text alternatives inside a callback.
Distinct spellings of the same decoded string cover the same values.

Run `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body separator` for a mix of integer literals and ranges inside one alternative group.
Use `body advance` to include text indexing and recursive calls.
For 64-bit patterns, trace `reader/maybe-i64` through `pattern/endpoint`, `coverage/segment-end` and `emit/predicate`.
Exercise the exact endpoints and a gap above the binary64 precision limit in `checkWidePatterns` and `compiler/coverage.test.dx`.
Text operations include `text/=`, `text/code-unit-length`, `text/code-unit-at`, `text/slice` and `text/from-code-units`.

For a check that combines alternatives with shared bindings and text formatting, run `./dx run --read-dir . compiler/lookup.dx --std --entry std/reader.dx body format-error`.
The checker recognizes `text/format` through an import of `std/text`, including aliases.
For text, unit, booleans and signed integers, follow `fragment` in `emit.dx`.
Other arguments go through `display` in `body.dx` and ordinary method resolution.
