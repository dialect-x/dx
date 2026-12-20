# Grant and row models

[Specification](../../spec.md) · [Testing and verification](index.md#testing-and-verification) · [Glossary](../glossary.md)

The [dX indexed grants](../../verify/contract.dx) check 48 programs with immediate and deferred calls.
Their [tests](../../verify/contract.test.dx) keep the middle index forbidden when positions zero and two appear in either order and check the full diagnostic for each rejected call.

The [dX index models](../../verify/index.dx) check 1,500 programs that select, forward or initialize callbacks in immutable arrays.
Their [tests](../../verify/index.test.dx) distinguish eager reads during initialization and indexing from calls through the selected callback.

The [dX grant models](../../verify/grant.dx) check 64 combinations of calls and permissions and 144 delegations with reversed argument labels.
Their [tests](../../verify/grant.test.dx) distinguish different shortest paths from repeated calls to the same denied import.
All nine models without ordinary execution now generate programs and mutation witnesses in dX.

The [dX bound models](../../verify/bound.dx) follow derived comparisons, hashing and default construction.
Their [tests](../../verify/bound.test.dx) distinguish omitted fields from written or optional fields and check all equally short diagnostic paths.

The [dX bound models](../../verify/bound.dx) choose an input that reaches a forbidden host call in each rejected conditional or guarded match.
The [tests](../../verify/bound.test.dx) include 56 cases that require a true flag and 19 matches with equally short diagnostic paths.

The [dX recursion models](../../verify/recursion.dx) predict callback and static method paths in 3,618 programs without running potentially infinite calls.
Their [tests](../../verify/recursion.test.dx) cover paths that first reach a host on the fourth helper visit and the inferred effects of forwarded parameters.

Three [dX callback models](../../verify/contract.dx) check argument contracts, aliases and higher-order calls in 160 generated programs.
The [tests](../../verify/contract.test.dx) include rejected callbacks that never call a host function.

The [callback permission models](../../verify/row.dx) generate 108 ordinary and 144 native cases with complete rejection diagnostics.
The [tests](../../verify/row.test.dx) cover forbidden arguments even when the helper never calls them and paths to distinct forbidden imports.

## Rows and arguments

The [dX pipeline models](../../verify/pipeline.dx) compare pipelines with nested calls in 624 programs over 1,312 executions.
Their [tests](../../verify/pipeline.test.dx) check discarded arguments, evaluation order in `apply` and distinct exits through `try/result` and `try/option`.

The [optional callback generator](../../verify/option-callback.dx) compares 480 programs with optional, defaulted or nullable arguments.
Another 24 [propagation cases](../../verify/optional-callbacks.md#propagated-absence) cover early exits in generic helpers that return options.
It also checks 36 programs that [pass a generic option result to a callback helper](../../verify/optional-callbacks.md#data-returned-by-generic-helpers).
Its [tests](../../verify/option-callback.test.dx) check reversed argument labels, inferred rows and the first denied import.

The [row generator](../../verify/row.dx) checks omitted arguments, delayed callbacks and fallbacks in 640 programs.
Its [tests](../../verify/row.test.dx) separate setup from invocation even when both call the same import.

The [row generator](../../verify/row.dx) supplies the imported option helpers and 72 caller programs.
The verifier snapshots generated libraries before checking any mutation.

The [optional event generator](../../verify/callback-helper.dx) checks 360 observer and transformation programs.
It compares type queries, reported host paths and results for two event payloads per program.

The [callback models](../../verify/result-delegation.dx) predict paired effect rows and the permissions required by a helper that has one fixed callback.
The [tests](../../verify/result-delegation.test.dx) distinguish two equally short diagnostic paths and a permitted call preceding a forbidden one.

The [row models](../../verify/row.dx) count calls to `read` and `tick` separately and compare the Wasm emitted for numeric rows, named rows and generic aliases.
They supply the type queries and the expected diagnostic text after the source location.
When a helper ignores its input, the checker can reject a missing `read` grant even if the helper executes only a permitted `tick`.
The forwarding cases compare inferred signatures with actual calls.
Passing the same callback twice can contribute a single row variable while making two calls at runtime.
The slot cases keep scalar arguments in the numbering and distinguish a missing grant from a call to the omitted import.
The mixed forwarding cases predict both payload types at an incompatible input and check the alias and its initializer after repair.

The [mixedForwardRows model](../../verify/forwarding.md#forwarding-through-relays) compares inline and named contracts at each level of a forwarding function.
The [position tests](../../compiler/position.test.dx) check a generic receiver alias at its declaration and specialization.

The [mixedHelperRows model](../../verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares named and positional helper signatures with one fixed callback and one open row.
The [compiler tests](../../compiler/program.test.dx) check indirect calls and preserve the fixed case even when the helper omits the named grant.
