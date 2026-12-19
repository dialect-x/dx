# Arrays, records and variants

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Use `./dx run --read-dir . compiler/lookup.dx --std --entry tools/test-report.dx body print-row` for a destructured function parameter.
The header retains one argument with a checked projection plan.
The body checker uses the same irrefutable match as a `let` binding.
Use `pattern/binding-form` to distinguish unannotated binders from annotations across local bindings, function headers and callback inference.
Check an alias child with `binder` in binding positions so a refutable match cannot enter a single-arm projection.
The `calls` group checks alias identity, capture and evaluation order.
Run `node tests/signatures.mjs --exports` for nested pairs, field visibility, closure capture and duplicate bindings.
Try `./dx run --read-dir . compiler/lookup.dx --std --entry std/array.dx body map`.

For array operations, check `body clone` and `body init-rest` in the same file.
The checker handles `array/literal`, `array/repeat`, `array/length`, `array/get`, `array/set`, `array/fill` and `array/copy` with compatible element types.
The element can be explicit, as in `(array/literal T)`, or inferred with `_` from the surrounding type or a sibling value.
Trace `literal-prefix` for delayed elements and `literal-items` for the final expressions in source order.
Use `./dx test --compiler FILE.wasm tests/array-literals.test.dx tests/contextual-variants.test.dx tests/partial-calls.test.dx` for complementary constructors, early exits and delayed calls.
Use `signature/open-type` for nested holes in literal annotations.
`reference/can-copy` checks widening of individual elements while the mutable arrays remain invariant.

Use `node tests/signatures.mjs --arrays --quick` to compare array effects and results.
An `Exit` carries the result type that a strict operation would have produced.
Use `as-result` when a receiver or repeated value needs that type and preserve the inner exit for Wasm validation after nested blocks.
Test a declared element mismatch after an exit as well as a successful return so an unreachable read cannot hide a type error.
An explicit literal annotation supplies its own element type, so only consult `literal-hint` when the annotation contains holes.
In `array-operation`, an exiting destination supplies no element hint for a write.
Check the source array and remaining indices independently before calling `strict` to preserve effects through the first exit.

Field reads such as `(get box value)` resolve through record aliases and generic applications.
An opaque record allows field access only inside its defining namespace.
A write such as `(set box value x)` requires a mutable field.
Its type supplies the expected type of `x`.
A misspelled field gets a suggestion when exactly one eligible label matches.
Only mutable fields are eligible for writes.

Positional `new` checks every field in declaration order, including fields with defaults.
For a generic record, the checker accepts a complete annotation such as `(new (Box i32/T) 1)` or infers arguments in `(new Box 1)`.
Check a standard-library constructor with `./dx run --read-dir . compiler/lookup.dx --std --entry std/pair.dx body make`.

Named construction accepts field shorthand and can use a known result type for `(new {:item})`.
The checker supports boolean, text, unit, i32, i64, f32, f64 and empty-array defaults.
Trace explicit numeric defaults through `reader/try-wide`, `default/presence` and `wide-op` in `compiler/body.dx`.
Resolve literal names with `symbol/scalar` in the declaring context before storing the default.
Run `./dx test tests/standalone/literal.test.dx` to exercise colliding caller aliases, omitted fields and wide range endpoints.
Keep exact bits through omission and check a decimal just above a binary32 rounding midpoint with `./dx test tests/numeric-default.test.dx`.
A named optional field takes a payload and wraps it once.
Positional construction and `with` updates take the stored option directly.
A later field or call argument can determine the input of an earlier lambda.
For a delayed local in a record field, wait for sibling inference to finish before replacing a missing-input error.
In `record-problem`, match the saved error by identity and use the visible field label even when the value came through an alias.
Keep an unresolved field open and preserve errors inside a callback body.
When testing recovery after storing a function, give its field and direct calls the same signature because storage fixes the function’s type.
To check a real optional field through aliases, run `./dx run --read-dir . compiler/lookup.dx --std --entry tests/optional-fields.test.dx body missing`.

Use `(variant Color Red)` for an explicit case or `(variant _ Some x)` when the surrounding expression supplies the enum type.
Generic constructors can infer parameters from payloads and fill in individual holes, as in `(variant (Choice _ bool/T) Left 1)`.
A record field can default to a case without a payload.
Its declaring namespace determines which cases are accessible.
Check a recursive payload with `./dx run --read-dir . compiler/lookup.dx --std --entry std/list.dx body prepend`.

Both `while/let` and `if/let` use `conditional-arm` to preserve the guard and body tokens.
When adding loop forms, check that `compiler/position.dx` finds a transfer target by its label position across all supported arities.
Run `tests/editor.mjs` with the rebuilt adapter and command to verify navigation.

The `if-let` helper in `compiler/body.dx` builds two arms for the same checker that handles `match`.
Preserve written tokens when constructing arms so editor queries resolve shadowed bindings.
Give the implicit wildcard its own identity and the fallback span so diagnostics can distinguish a synthetic pattern from a written expression.
Check locations with `./dx test --filter if/let compiler/body.test.dx` and compare emitted bytes with an explicit match in the `booleans` group.
