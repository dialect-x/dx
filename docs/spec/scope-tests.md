# Binding and diagnostic fixtures

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [literal tests](../../tests/standalone/literal.test.dx) exercise defaults across namespace boundaries and the [reader tests](../../tests/reader.test.dx) check vector error spans.
The [table checks](../../tests/wasm/active-elements/seed.wast) distinguish a forward function reference from an imported global that holds a function from another instance.
The [memory checks](../../tests/signatures.mjs) compare encoded page limits against independently assembled Wasm declarations.

The [pattern tests](../../tests/standalone/pattern.test.dx) exercise nullable fields, guarded fallthrough, text alternatives and exact signed 64-bit comparisons.
The [diagnostic tests](../../compiler/diagnostic.test.dx) verify literal types, redundant products and missing-case witnesses next to both signed minima.

The [boolean match tests](../../tests/standalone/pattern.test.dx) check subject effects, guarded fallthrough and the selection of exactly one arm.
The [command checks](../../tests/wasm/known-branches/check.dx) compare both orders of a boolean match with the equivalent conditional at the byte level.

The [Wasm reader tests](../../tests/standalone/wasm.test.dx) check section spans, debug names, typed imports and exports, continuation handlers and instruction operands against fixed byte sequences.
The [source loader tests](../../compiler/source.test.dx) check invalid and duplicate module names in both the entry file and an imported file.
Run `tests/run-wasm.sh module-name` to verify that only the entry file supplies its name.
The [dX driver](../../tests/wasm/module-name/check.dx) executes both entries and passes their emitted bytes to a [reader](../../tests/wasm/module-name/reader.dx) built with the selected compiler.
It checks the escaped Unicode name, the absence of a name on the anonymous entry and the dependency’s own name when built separately.

The [pair tests](../../tests/standalone/pair.test.dx) cover stored values, generic bindings and early returns inside nested constructors.
The [host checks](../../tests/wasm/aggregates/run.sh) verify that fresh pairs cross both exits without record allocations or field reads and that the public signature stays unchanged.

The [control tests](../../tests/standalone/control.test.dx) exercise nested loops, labeled transfers, generic calls and early exits across numeric widths.
The [host tests](../../tests/wasm/known-branches/logical.dx) verify evaluation order, traps and skipped imports in short-circuit expressions.
The [conversion checks](../../tests/scalar.mjs) exercise signed and unsigned boundaries and the [diagnostic tests](../../compiler/diagnostic.test.dx) reject incorrect operand types at each width.

The [result tests](../../tests/standalone/result.test.dx) combine contextual success types, generic error mappers, guarded matches and nested branches.
The [diagnostic tests](../../compiler/diagnostic.test.dx) reject unreachable evidence, incomplete matches and incompatible mapper signatures.
The [pipeline tests](../../compiler/pipeline.test.dx) inspect the instructions emitted for early returns in `do` and `let/*`.

The [session checks](../../tests/check-session.mjs) validate the callback signature of `list/zip-with` even when both lists are empty.
The [numeric checks](../../tests/signatures.mjs) exercise signed and unsigned widening, bit counts and comparison results at both integer widths.

The [pattern tests](../../tests/standalone/pattern.test.dx) check wildcard evaluation, opaque values and nested aliases across alternatives.
The [diagnostic tests](../../compiler/diagnostic.test.dx) cover 27 errors in pattern coverage, binding scope, nullable aliases and constructor visibility.

The [global tests](../../tests/standalone/global.test.dx) exercise immutable boolean copies, exact integers, signed zero and NaN payloads in Wasm.
Run `tests/run-wasm.sh global-cells cell-command` to [distinguish a global from a function with the same name](../../tests/wasm/global-cells/main.dx) and copy both float widths between imported cells.
The [specialization tests](../../tests/standalone/specialization.test.dx) read private generic storage through an opaque record at two widths.

The [pipeline tests](../../compiler/pipeline.test.dx) check invalid dependency exports after cursor queries and compare output bytes when a dependency exports an unused helper.
The [position tests](../../compiler/position.test.dx) follow function names in `start`, `export` and `export/values`.
Run `tests/run-wasm.sh startup startup-command` to [check imported startup code](../../tests/wasm/startup/run.sh), opaque state and independent function labels in command and library builds.
Each new instance runs its initializer once before two calls to the entry point.
A trapping initializer must fail during instantiation.

The [import tests](../../tests/standalone/import.test.dx) run aliased operations, repeated imports, recursive arrays and early exits.
The [pipeline tests](../../compiler/pipeline.test.dx) inspect nested captures, direct and indirect tail calls and shared UTF-16 literal data.
The [diagnostic suite](../../compiler/diagnostic.test.dx) checks import failures, closure inference, array invariance, text operations, skipped operands and numeric widths.

The [diagnostic tests](../../compiler/diagnostic.test.dx) cover 31 generic enum, recursive function and trait errors with complete declarations.
The [pipeline tests](../../compiler/pipeline.test.dx) check that repeated uses share a specialization and that a public generic template adds no Wasm export.

The [diagnostic suite](../../compiler/diagnostic.test.dx) checks 37 cases for record identity, lexical scope, writes, sequences and enum coverage with their enclosing declarations.
The [program tests](../../compiler/program.test.dx) check unused generic implementations, method bounds and the distinction between continuation operands and handlers.
The [emission tests](../../tests/signatures.mjs) bind a generic continuation through an imported namespace and resume it after suspension.

The [program tests](../../compiler/program.test.dx) check imported alias arity, field binders, lambda annotations and Unicode columns.
The [editor checks](../../tests/editor.mjs) revisit constructor references when the defining module changes visibility.
The [callback tests](../../tests/standalone/callback.test.dx) exercise nested calls that infer an input from the innermost argument.

The [diagnostic suite](../../compiler/diagnostic.test.dx) checks exact columns and messages through the self-hosted pipeline.
The [checker session](../../tests/check-session.mjs) exercises cases that need the installed standard library as imports change.
Together with the [initializer tests](../../compiler/program.test.dx), these cover the first table of reference diagnostics.
Three historical rejections are valid boolean global declarations in dX.
