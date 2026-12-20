# Local inference and composition

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

For local inference, trace `delay`, `delayed-call` and `delayed-reference`.
The delayed binding retains its original scope and plain aliases share the inferred closure.
When a generic argument supplies a context, pass it through `infer-with-context` so `callback-hints` can distinguish an unresolved input from a concrete type.
Keep that distinction for delayed locals under partial arrow annotations and test both sibling orders with `./dx test --filter 'a delayed callback keeps' compiler/body.test.dx`.
Keep each annotation’s declaration token with its open type so missing slots point back to the right binding.
When an annotated alias needs a stored closure, use the slot returned by `specialize-local` even if the original call was a projection.
Test the actual Wasm result and reference identity after an earlier direct call.
Test shadowing with different types or values at the definition and call sites so a mistaken capture is observable.

When changing `body/target`, stop at the innermost local even if its value cannot be called.
A declaration-only reference such as `ref/func` skips locals entirely.
Run `./dx test --filter 'ordinary names see' compiler/body.test.dx` to compare the selected tokens and the invalid-call diagnostic.

Use `callback/template` and `pending-branch` for a lambda that can supply some of its own signature.
Follow `next-arm` for an earlier known callback and `resolve-branch` for a later one.
In `body/conditional`, the two arms inherit the same context and the test gets a fresh boolean context.
Keep `branch-result` on the return path from a nested choice so an unresolved callback can still learn its signature from an outer sibling.
In `if` and `match`, pass the sibling’s result hint to both the tail and explicit returns in `inferred-lambda`.
Keep it separate from the required output so `join-result` can compare independently inferred signatures in source order.
For `select`, a ready first operand can instead give the second lambda a required signature.
Only promote a partial result through `tail-value` when its origin matches the tail expression.
Keep open shapes in `inference/partial` separate from concrete argument slots until the remaining binders have evidence.
In `finish-inputs`, measure bound slots before checking an operand because a failed attempt can supply the evidence needed on retry.
Test both operand orders and keep the unresolved nested call check in `tests/signatures.mjs` fast.
Before rechecking a sibling lambda, use `gains-evidence` to verify that its own signature gains a binding or a type constructor.
The nested lambda test in `tests/self-host-suite.mjs` catches repeated work even when every level produces the correct diagnostic.

For local composition, trace `composition/infer` from `family` in `body.dx`.
Each parameter represents either a value or the result of calling that parameter.
Merge corresponding input positions of repeated calls before building the parameter types.
For `(f (f x))`, this gives `x` and the result of `f` the same type.
Keep the original calls in the checked body so each effect runs once per invocation.
Run `./dx test --compiler FILE.wasm tests/lambda-inputs.test.dx` to check argument order, aliases and returned closures.
When checking nested uses of one delayed callback, allow the inner argument to determine its signature and check the outer use against it.
Test circular references separately with `(apply f f)` in `tests/signatures.mjs`.

Use `callback/shape` to identify projections, field access, array operations, constructors and potential forwarding calls.
Trace `array-inputs` and `accessor-input` to see how local helpers connect a callback or empty array to a later operand.
For `array/copy`, keep two distinct element slots unless the same parameter supplies both operands.
Borrow the other element in a temporary inference context so a concrete source can still be narrower than the destination.
Check both directions with a forwarded copy and reject invalid pairs even in unused generic functions.
Run `node tests/editor.mjs ADAPTER.wasm COMMAND.wasm` for the copy matrix and compare the abstract signatures in `compiler/position.test.dx`.
For interrupted named calls check the declared result used for inference separately from the prefix evaluated at runtime.
Run `./dx test --compiler FILE.wasm tests/lambda-results.test.dx tests/partial-locals.test.dx tests/partial-arrays.test.dx` for these cases.
For field access, check the receiver binder and the value binder of a setter before permitting specialization.
Use the same spelling for the field and the value parameter in a diagnostic test.
Match the exact operand token before following its binder through a wrapper so an immutable field error stays on the label.
Test both setter argument orders and read a changed field through an earlier callback.
Resolve the forwarding target in the defining scope before allowing independent signatures.
Trace `specialize-local` for signature matching and `specialized-body` for the bindings emitted around all uses.
For type queries, count distinct written call sites independently of emitted specializations.
Use `note-use` to distinguish a retried call from another call with the same argument types.
Check `report-callback` for fixed signatures and `constructor-parts` for aliases, explicit holes and optional fields.
The synthetic parameters of `variant/fn` share a span with the case name and must leave its signature visible.
Keep direct projections allocation-free and exercise argument effects on both sides of the selected slot.
Check reference identity separately with aliases of one binding and distinct declarations at the same signature.
Run `./dx test --compiler FILE.wasm tests/immediate-apply.test.dx tests/partial-ascriptions.test.dx tests/namespace.test.dx tests/array-defaults.test.dx tests/optional-fields.test.dx` and `node tests/signatures.mjs --items`.
The comparison checks circular evidence, incompatible uses and discarded arguments.
