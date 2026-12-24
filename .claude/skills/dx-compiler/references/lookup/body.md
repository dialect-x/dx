# Checking one function body and its traits

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Use `body` with the same inputs and options as `signature`.
This example prints `(-> i32/T i32/T)`.

```sh
printf '%s\n' '(fn abs [(x i32/T)] i32/T (if (< x 0) (- 0 x) x))' | ./dx run compiler/lookup.dx body abs
```

The dX checker accepts unit, booleans, text, integral i32 literals, parameter and local references, `let` and `let/*` bindings with nested pair and record patterns, `do`, `if`, boolean operators, i32 addition, subtraction, multiplication and comparisons.
It checks both branches, even for constant conditions.
Calls can be recursive because only the selected function’s body is checked.

Use `./dx run --read-dir . compiler/lookup.dx --std --entry compiler/module.dx body begin-scope bind collect` to exercise map and set constraints.
Inspect `declaration/Function` for the resolved bounds and `trait/check` for the check after argument inference.
A type parameter can use the bounds of its own binder.
A concrete key needs an implementation of each required trait, including parents.
The checker uses `ref/same` to compare declaration identities.
For methods, inspect `trait/method-signature` for the specialized inputs and result and `trait/resolve-method` for the concrete implementation.
For `method`, the first parameter is `Self`.
For `method/static`, a written type or an inferred `_` selects the implementation and all declared parameters are ordinary arguments.
Both forms store the receiver type separately in the typed call.
In `trait/method-signature`, check the dispatch form before `derive/check`.
Use an argument type without an implementation when testing a factory called with `method` so a misleading missing implementation error cannot pass unnoticed.
For `method/ref` with an inferred receiver, follow `trait/reference-shape` and `body.dx`’s `method-call`.
An instance method takes its receiver from the first input while a static factory takes it from the expected result.
For either static form, resolve the result constructor in the declaring trait’s namespace and collect the `Self` slot with `inference/collect`.
Test an imported alias alongside an unrelated constructor with the same spelling to catch accidental name matching.
Test zero arguments and an input whose type has its own implementation so accidentally consuming the input as a receiver is observable.
Run `tests/commands.sh --compiler FILE.wasm packed-view` to check executable references, diagnostics and imported source positions.
Use `pipeline/prepare` in [pipeline tests](../../../../../compiler/pipeline.test.dx) for view diagnostics and type queries because a direct call to `program/check` skips view expansion.
Validate written parameters before creating synthetic names and preserve the item token when expanding each binding.
Check the original trait method, the generated pack declaration and two differently specialized calls through an import.
Use `./dx run --read-dir . compiler/lookup.dx --std --entry std/json.dx body decode` to check a generic static call.
Parameters and the result can refer to associated types.
The typed call retains the declared parameter types so an argument that always exits cannot hide a mismatched implementation.
Follow `trait/receiver-template` for parameter order and `trait/structured` for matching a nested or repeated receiver pattern.
For unused trait declarations, follow `trait/check-trait` through `abstract-members` and `resolve-header`.
Test the declaration in an imported file without an implementation, default or call so no later check can mask the error.
In `signature/method-context`, keep direct items first and defer inherited conflicts until the annotation uses the name.
Check a shared ancestor, two independent parents and a local declaration with the same name.

For unused implementations, follow `trait/check-overlap` and `overlap/matches`.
Trace method labels through `check-labels` and target signatures through `check-required` and `check-target` in `compiler/trait.dx`.
Keep the receiver parameters before method variables and compare their binder identities even if their names coincide.
Inspect the target header alone when checking receiver bounds so private result inference cannot reenter the same method call.
Pass `body/resolve` to `trait/check-declaration` and `trait/resolve-method` when comparing the result itself.
Keep the body checker out of `trait.dx` so an edit to `body.dx` can reuse checked trait and signature declarations.
Exercise inferred private defaults and overrides through specialization, effect checking and emission with `./dx test compiler/program.test.dx tests/default-method.test.dx`.
Trace inherited requirements through `check-parents` and `derive/check`.
Map only target bounds in receiver slots back to the receiver binders.
A method variable with the same name cannot supply evidence for the whole receiver.
Exercise declaration diagnostics without a call and verify dispatch through a closed alias with `node tests/signatures.mjs --implementations`.
Use declaration tokens to distinguish variables and reject a binding when the proposed type contains the same variable through earlier bindings.
A visited mark for the occurs check lasts for one proposed binding.
A successfully unified pair of resolved nodes remains equal for the rest of that match because substitutions only grow.
Keep these two caches separate and local to the match.
Run `./dx test compiler/overlap-witness.test.dx compiler/overlap.test.dx` to compare against concrete substitutions and exercise repeated subterms at depth 40.
Keep the internal `[values]` result vector distinct from a single type parameter, including when it has zero slots.
Run `./dx test compiler/overlap.test.dx compiler/pipeline.test.dx tests/callback-impl.test.dx tests/native-impl.test.dx` for receiver overlap, queries and dispatch.
When comparing Wasm before and after a query, export the function containing the call so tree shaking keeps it in both command and module output.
Use a separate minimal entry point for unused implementation checks.
Keep a symbol token on synthetic definitions because `symbol/spelling` expects a symbol even when the receiver is a group.
Use the receiver form separately for type annotations and diagnostics.
Check `trait/method-bounds` when a method adds its own parameters after the receiver variables.
Exercise both paths with `tests/nested-impl.test.dx` and `tests/generic-methods.test.dx`.
Derived equality and hashing use the same work queue as named functions so recursive payloads can refer to a method being emitted.

Run `node tests/signatures.mjs --items` for associated type inference and method dispatch.
Inspect `signature/Bound.items` for a constraint like `(C (Cursor (Item A)))`.
For inherited items inspect the bound of the declaring trait in `signature/constrain`.
Follow `trait/learn` to see which known receiver supplies evidence and `trait/check` to verify the resulting specialization.
If an inferred callback input hides a missing trait obligation, check `trait/associated` before changing callback inference.
Test a concrete receiver and an unbounded parameter with both inferred and annotated callbacks.
Run `node tests/check-session.mjs --compiler FILE.wasm --items` for exact diagnostics through imported aliases.
Resolve an implementation’s member definitions in its own namespace and the method signature in the trait’s namespace.
Check `iter/of-cursor` for an associated result and `lookup/get` on a map for an associated parameter and result.

Pass `trait/resolve-item` to `symbol/collect` so the signature checker can resolve concrete projections without importing the trait checker.
Enable `:can-project true` only for function and method headers, including test wrappers.
A callback permission in a record or alias still needs the host import’s own header context for a type query.
Run `./dx test --filter "host permission queries" compiler/position.test.dx` after changing this boundary.
After changing imports, run `./dx check` on the affected files as entry points as well as on `compiler/lookup.dx`.
For `type/of` follow `signature/project`, `inference/substitute` and `trait/concrete-item`.
When forwarding a projection, look up equalities on the replacement binder before retaining a symbolic projection.
Use `tests/projections.test.dx` for delayed callbacks and source order and `tests/transfer.test.dx` for constraints across receivers.
Check the expected type in `pending-projection` before inspecting operand syntax.
Exercise the same expression directly and inside `if`, `let` and `do` in `tests/standalone/projection.test.dx`.
Include a receiver supplied by another deferred callback and check that a call without receiver evidence terminates with a diagnostic in `compiler/program.test.dx`.
When an item determines another bounded parameter, inspect `trait/learn-bounds` in reverse parameter order.
The `deep` call in `tests/item-inference.test.dx` needs two steps from one operand.
Check both positive and negative emission cases in `checkProjections` in `tests/signatures.mjs`.
