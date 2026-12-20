# Cost of checking host access

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Host-access bounds

Run `node bench/effect.mjs` with a self-hosted compiler that supports `:effects []`.
Set `DX_COMPILER` to compare compiler builds.
The benchmark checks one cycle of 500 functions with zero, one or all functions annotated.
The `choices` case passes a conditional callback through 500 immutable bindings.
Each step chooses between two references to the previous binding, so the checker should keep just two distinct targets.
The `ignored` case calls one local helper 500 times through a chain of 500 aliases.
Each call passes a fresh lambda that would read from the host.
The checker must reject a helper that invokes it and accept the edited helper that ignores it.
Reusing the proof for the same binding and parameter slot avoids walking the chain again at each call.

Run `node bench/effect.mjs --ignored` to isolate the cost of repeated calls.
The `shallow` case shortens the alias chain to one link and `short` keeps the full chain with just one call.
The `shared` case passes one closure to every call and `half` creates 250 distinct callbacks instead of 500.
If doubling the number of distinct callbacks nearly quadruples the check time, inspect the invocation lookup in `compiler/effect.dx`.
Compare the same workloads with `DX_COMPILER` set to each compiler under test.

The `indexed` case calls a captured helper 500 times through 500 conditional aliases.
It copies a literal index through the caller and helper, checks that slot zero exposes the import and times edits selecting slot one.
The `fields` case swaps two callbacks through 500 record constructions using reversed named fields.
The `nested` case repeats the same swaps with each callback inside its own immutable record.
Compare these medians to see how much the extra field traversal costs.
Each step reads both fields of the previous record.
The final record passes to a helper that calls the selected field.
The checker should reuse the targets stored with each binding.
Even the safe version stores a host import in the unselected field.

Before timing, the benchmark makes the import reachable through the cycle, a conditional branch or the selected field.
It checks the expected diagnostic for each bounded case and restores the safe program.
Each timed request changes an integer literal to avoid measuring an unchanged-file cache hit.
The report gives nine warm `check --stdio` samples per case and their medians in milliseconds.
The order rotates between rounds.
Outside the timed interval, the benchmark builds a text editing command with and without the bound and requires byte-identical output.

All annotated roots in the same cycle reach the same functions.
Checking every root should take time comparable to checking one root.
If the gap grows with graph size, check that `compiler/effect.dx` shares successful visits within one pass and clears them after an edit.
