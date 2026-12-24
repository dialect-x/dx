# Patterns, casts and recursion

[Documentation](../../../../../docs/index.md) · [Type checker regression cases](../typing.md) · [Glossary](../../../../../docs/glossary.md)

For [checked type patterns](../../../dx/references/types/casts.md), track uncovered values of the tested type separately from all other types of its heap kind.
Run `./dx test tests/checked-patterns.test.dx` for same-layout records and `node tests/check-session.mjs --patterns` for imported field visibility and locations.

For [nullable matches](../../../dx/references/types/nullable.md), reuse a presence check only for the saved subject.
Run `./dx test tests/nullable-patterns.test.dx` with a null element inside a present array.
Check both arm orders and the emitted null tests.

For changes to [coverage](../../../../../compiler/coverage.dx), run `./dx test compiler/coverage.test.dx compiler/diagnostic.test.dx`.
Compare overlapping rows with finite input enumeration and check diagnostic positions on guarded matches.
Keep an empty choice distinct from an absent row during specialization.

For [array patterns](../../../dx/references/types/patterns.md), test shorter and longer subjects, including an empty nested array.
Establish the length before projecting elements.
Compare coverage with independent enumeration in `node tests/check-session.mjs --patterns`.
For prefixes up to length N, include length N + 1 to distinguish an exact arm from an open one.
Inspect the emitted Wasm for unnecessary reads or a copy of the ignored remainder.
On guard failure keep the length fact and forget mutable contents.
Test a stable alternative beside a mutable one and check both reachability and the missing case after mutation.
Check both a guard that replaces a reference and one that falls through after mutation with `./dx test tests/array-patterns.test.dx`.

For [packed record fields](../../../dx/references/types/fields.md#packed-fields), use [`record/limit`](../../../../../compiler/record.dx) for both the truncation mask and pattern bounds.
Reapply the bounds after a failed guard clears a mutable field’s value constraints.
Test a width-only edit on an imported generic record with `node tests/check-session.mjs --patterns` and run `tests/run-wasm.sh bytes` for every stored value.

For [byte patterns](../../../dx/references/types/patterns.md#byte-patterns), check the storage range separately from the type of a binding.
Switch a warm match between `byte-array/T` and `(array/T i32/T)` with identical bounds.
Use `tests/run-wasm.sh bytes wasm-sections websocket` to check all 256 values, truncated headers and error precedence.
When replacing a binary parser’s length checks, mutate each byte of each truncated prefix and compare both the error kind and offset.

## Reference casts

When widening concrete cast eligibility, check `reference/concrete` for casts and `function/abi-value` for function imports and indirect calls.
Use `signature/ordinary-reference` for layout and callable checks and retain the full type when storing a checked reference.
For an exact array pattern, check the type and emitted local of a copied suffix with `tests/commands.sh descriptors`.
For changes to array element identity, run `tests/run-wasm.sh arrays` alongside the element-specific tests.
Test both result positions with independent modules.
Change only one result in negative link tests so a parameter mismatch cannot mask a missing check.
Run `tests/run-wasm.sh packed-refs` for the packed types.
In a dX provider, use `export/values` for a zero-result host import.
An ordinary `unit/T` function returns an i32.

For callback casts and patterns, keep `ref/test`, `ref/cast` and `:is` on the same eligibility rule in `compiler/reference.dx`.
Verify the match across independently compiled modules with different type declaration orders.
Include a mismatch confined to an inner argument or its nullability.
For a recursive signature, also test a direct export and import without a local typed reference.
Taking a reference can hide an incorrect implicit Wasm signature.
See [checked casts](../../../dx/references/types/casts.md).

When changing native reference inference, check both `ref/func` and `ref/values` through an imported alias and `cont/new`.
For partial signatures, put the only known slot between two unknowns and check a callback choice whose condition mutates a later argument’s input.
Compare function identity across the factory, global, table initializer and element segment.
Use boolean and integer specializations to detect accidental sharing of a Wasm signature.

## Recursive types

[Growth checking](../../../../../compiler/growth.dx) connects the defining parameter of a record or enum to each parameter that receives it.
Use the resolved declaration and binder position so import aliases and repeated names cannot change parameter identity.
A wrapping edge requires a return path to the same parameter before it can imply infinite specialization.
Wait until every declaration has contributed its edges before testing for leaves.
When all wrapping edges point to nodes of out-degree zero, none can start a return path.
Otherwise keep the original edge order.
For one wrapping edge, search from its destination.
For several, test both endpoints against one strongly connected component index.
Visit wrapping edges in declaration order to keep the first diagnostic independent of graph traversal order.
Test a parameter swap, a constant replacement and an array on either side of a recursive type application.
Run `./dx test compiler/program.test.dx` and `node tests/check-session.mjs --compiler FILE.wasm --growth` to cover declaration checks and edits across files.
