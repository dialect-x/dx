# Fixed imports and helper slots

[Documentation](../../../../../docs/index.md) · [Compiler testing](../migration.md) · [Glossary](../../../../../docs/glossary.md)

Keep fixed imports and callback slots together in the optional `signature/Effects` record.
Avoid allocating an empty array on every ordinary type.
When changing a frequently allocated compiler record, compare old and new commands rebuilding identical sources under the same runtime and check output bytes.

For a parameter with nonempty `signature/Effects.slots`, keep the two checks separate.
At the argument site prove the helper against its fixed imports with a trusted callback in each listed slot.
Leave unlisted callback inputs unknown, even if a concrete caller happens to pass a host-independent function.
In the receiver dispatch each `RowInput` using the original parameter position, including scalar inputs in the numbering.
Preserve the slot when deduplicating targets and treat a missing callback as unknown.
Use `signature/effect-labels` for diagnostics and type queries.
Use `function/check-inputs` for both arguments and aliases.
Compare each direct input with `signature/accepts-bound` and reverse the direction at every nested input.
A typed receiver alias enters the comparison one input deeper.
Check resolved input types in `signature/receiver` because a name can hide several arrows.
Keep imported permission identities and anchor cross-file alias errors at the local annotation.
Use `mixedForwardRows` to compare inline and named contracts.
For a mutation test, change the dispatch path for the argument shape under test and require a reachable host call.
Use `body/check-helper` to prevent a restricted reference from escaping.
Use `body/check-forwarder` at invocation to check every possible source of a forwarder, including ordinary functions without restrictions.
A joined type alone can hide an unsafe alternative.
Exercise both checks through `relayRows` and the nested diagnostics in `tests/check-session.mjs`.
Keep the bounded inputs in the same positions and check each alias against its immediate source.
Check imported diagnostic paths using the spelling visible from the root of the query.
Run the `slotRows` mutation to verify that confusing two input positions enables a forbidden host call.
A bound with no fixed imports can still depend on its callback.
Run the `helperRows` model with `--mutate` to check that skipping the argument proof lets a forbidden import execute.
Use a private receiver and a public scalar entry point for Wasm replays because a raw Wasm caller cannot supply proof of a helper contract.

Allow type variables in value positions when validating a written helper row in `function/row-slots`.
Use `signature/row-value` for the built-in types permitted in callback rows.
Use `function/row-data` with the declaring context to check concrete records, enums and declared arrays in written and inferred rows.
Use `record/layout-fields` to check every record field and the element slot of a declared array by type.
Keep the immutability check when projecting callback targets from field values.
Run `node verify/effect.mjs --model declaredArrayRows --mutate` for imported mutable, immutable and packed arrays.
Keep the visited set local to one data proof.
An exact back edge discharges only that child and the enclosing proof still has to check every sibling.
Exercise both case orders, including a callback after the recursive edge and a different specialization of the same declaration.
When inspecting fields or case payloads for this proof, pass `:data-only true` so an alias stored inside its own input type cannot re-enter contract validation.
Exercise recursive aliases with the aggregate contract tests and run `aggregateRows` with `--mutate` for calls through imported and inline helpers.
Check the resolved built-in identity because a name alone cannot prove that a value excludes callbacks.
When extending the list, test written contracts, specialized type queries, unused callbacks and returned closures.
Review `effect/row-calls` separately when adding a value type.
Only admit operations whose host effects come from their children or a recorded call.
For example, SIMD arithmetic qualifies but a vector load can access imported memory.
Run `packedRows` and `numericRows` with `--mutate` to compare substitution against traversal on imported transforms.
Run `genericHelperRows` to compare specializations and replay an indirect host call through a generic result.
