# Callback inference

[Benchmarks](README.md) · [Documentation](../docs/index.md) · [Glossary](../docs/glossary.md)

## Callback inputs in the resident checker

Run `node --liftoff-only bench/callback-inputs.mjs 15` on an idle machine.
An optional second argument names a saved in-memory compiler adapter for a paired comparison.
The runner alternates session order, discards five warmups and reports median milliseconds per changed source.
Each session sees only literal edits.
Source generation, type queries, command output comparisons and diagnostic checks run outside the timer.

The workloads vary the number of independent callback calls, the length of a flat `let/*` alias chain and the depth of nested initializers.
Each has a control with an explicit callback parameter type.
The `results` workload instead binds many lambdas with typed parameters in a single `let/*` and calls one directly.
Its control writes each result type explicitly.
Use this pair to detect a checker that repeatedly scans the rest of the chain for a possible result hint.
Compare columns within a row.
CPU frequency and compilation tier can move absolute times considerably between runs.

### Direct local calls with nested arguments

Use the `direct` workload to compare typed and inferred parameters at increasing depths.
Pass a sample count, adapter path and workload name to select a single shape.

### Many callbacks in one binding chain

The `local` workload calls a local receiver with each callback in a sequence.
Check scaling against the number of independent bindings.

### Fixed signatures on named functions

The `named` workload replaces the local receiver with a named function.
Both workloads check the first and last parameter types after narrowing the callback.

### Generic callback inputs

The `generic` workload alternates integer and boolean arguments to one generic receiver.
It checks type queries across literal edits, verifies identical command bytes for explicit and inferred forms and compares errors against a fresh compiler.
