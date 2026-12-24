# Trait views, globals and startup

[Documentation](../../../../../docs/index.md) · [Compiler inspection](../lookup.md) · [Glossary](../../../../../docs/glossary.md)

Start with `prepare` in `compiler/lookup.dx`.
The first index resolves the original trait declarations and their parents.
When `compiler/view.dx` expands a view, rebuild the index and pass the expanded program to every subsequent stage.
Keep item substitution local to the method’s declaring trait and its ancestors.
Give generated method labels a fresh identity and no selectable source range.
Compare a fresh CLI query on the original declaration with a resident query after checking an implementation.
Reusing the written token lets a generated call replace the abstract signature with its own receiver type.
Check both the closed type name and the view parameter named `E` in `tests/trait-views.test.dx`.
Run that file alongside `tests/lookup.test.dx` and `tests/lazy-defaults.test.dx` with the rebuilt compiler.

## Tracing globals and startup

Start in `compiler/global.dx` for name lookup, mutability and annotations in the defining namespace.
Follow `body/global-initializer` for type and constant checks and `program.dx` for validation of unused globals.
Use `node tests/signatures.mjs --globals` for the global declarations and `node tests/command-exports.mjs --compiler FILE.wasm boolean-globals` for standalone boolean cells.
Keep raw constant reads in `emit/read-global` separate from function reads that normalize booleans.
A constant copy can carry arbitrary bits from an imported cell into a local one, so exercise the local read with a host value such as -17.
When folding a global read, validate each link before replacing it with a literal.
Test a local copy of a host value as well as a copy of a literal and check that editor queries still find the original binding.
For [build-time constants](../../../../../docs/spec/compile.md#global-initializers), follow `program/retain-initializer` into `staging/plan`.
Resolve lazy initializers with the constants from `emit/materialize` while keeping the original checking index available for call predictions.
Compare an active element containing a boolean copy with the same element containing a literal because its checked tree can precede evaluation.
Use `staging/collect-expressions` for independent sites in the same declaration.
Their source order can differ from both the operand walk and normalized record field order.
Check both named and positional fields with `./dx test compiler/staging.test.dx`.
Run `node tests/compile-snapshot.mjs ADAPTER.wasm` after rebuilding the in-memory adapter.

Register host bindings in `program/Checked` and trace `emit/retain-import` before assigning local slots.
Keep function, memory, global, table and tag indices independent when writing a combined import section.
Run `tests/run-wasm.sh extern-refs` and the `extern` group of `tests/command-exports.mjs` against the same host reference tests.
Keep `extern/T` outside GC equality and casts.
Run the `constants` group to check reference globals and table initializers.
Check the origin and mutability of each global read through nullable wrappers and nested arithmetic.
Reject table reads before inferring an initializer so a table cannot recursively resolve itself.
Verify the resolved operations again before emitting the constant expression.

For aggregate constants, compare a concrete global with one whose declared type hides the layout.
A public initializer still needs a visible constructor name when its result is erased.
Run the standalone `gc-recovery` group and instantiate the rebuilt module twice to check that aliases share state only within an instance.
Check reordered fields and floating-point bits because ordinary function lowering can introduce local spills or runtime conversions that are invalid in constant expressions.

Trace active element segments from `program/check` through `body/active-elements` to `emit/active-elements`.
Retain them in declaration order across tables and lower offsets with the same code as active data.
Reserve exported function slots before lowering initializers so a stored callback and its export share identity.
Run `tests/run-wasm.sh active-elements active-command passive-elements elements-command` to cover aliasing and function identity.

Resolve passive entries with `body/resolve-elements` in the defining namespace and reuse the declaration token in `emit/element-slot`.
Emit passive segments before declarative and active segments so their indices stay fixed as functions and tables become reachable.
Run `node tests/signatures.mjs --tables` for typed entries, generic callbacks, immutable globals and control flow.
Use the `indirect` group of `tests/command-exports.mjs` to compare ordinary and native entry points.
Group calls by their emitted signature when testing type reuse so unrelated changes in type numbering do not invalidate the check.
Use the written type for a call-site diagnostic and its underlying type for comparison through aliases.
Use `node tests/command-exports.mjs --compiler FILE.wasm passive-elements` for table and array identity, alias resolution, multibyte indices and per-instance drops.
Check unused imports, active segments on imported tables and cross-instance tag identity with `tests/command-exports.mjs`.
Trace `emit/retain-externals` for the global, table and tag indices used by explicit exports.
Queue exported globals and tables before draining reachable functions because an initializer or segment can be the only reference to a function.
Test a table alias by setting an entry through one label and invoking it through another.
Check a thrown exception against both an alias and a distinct tag with an identical payload type.
Verify aliasing by writing through one label and reading through the other because JavaScript can wrap a cell in distinct objects.
Trace `emit/global-slot` for dependency order and `binary.dx` for the shared index space of scalars and text literals.
Resolve aliases with `signature/underlying` before choosing a Wasm storage type.
The `program/Checked` record carries the optional start target into the reachability queue.
In `binary.dx`, literal globals allocate non-null arrays in their constant expressions.
Mutable cells can copy the reference before the initializer fills the arrays and calls the dX start target.
Test suites and native evaluation streams defer literal loads in `emit/finish-literals`.
Only the native evaluator can request a pool with integer data alone.
Resolve repeated loads after all initializers have claimed their globals so every use shares the same reference.
Trace `binary/define-global` for promoted slots and small pools and `binary/define-literal` for cached loads.
Check the signed constants at 63, 64 and 8,192 and the loader index after function imports with `compiler/binary.test.dx`.
Retain direct reads for ordinary builds because a single load site can run in a hot loop.
Compare the data counts in `compiler/pipeline.test.dx` and run `tests/text.test.dx` for repeated loads, aliases and data drops.
Keep the data count and data section conditional on data because an initializer can run without text.
Run `node tests/command-exports.mjs --compiler FILE.wasm` to exercise both cases and a startup trap.
Run `node tests/signatures.mjs --items` to exercise aliased declarations, interleaved text literals and unreachable globals.
