# Finding dependencies through patterns

[Specification](../../spec.md) · [Typed effects](index.md#typed-effects) · [Glossary](../glossary.md)

[Host-access checks](../../.claude/skills/dx/references/language/helper-bounds.md#named-rows) now support `:effects [(call f)]` on higher-order helpers.
The [effect model](../../verify/bounds.md#allowed-imports-and-delegation) checks concrete calls after checking the helper’s own declaration.

[`dx effects FILE NAME`](../../.claude/skills/dx/references/commands/grants.md#querying-host-access) and the checker session’s `effects NAME` return a sorted S-expression of reachable imports, callback dependencies and unresolved calls.
The report follows the same paths as explicit bounds before tree shaking.
Run `tests/commands.sh script-effects` to [compare effect paths and check that a pure bound leaves the emitted bytes unchanged](../../tests/commands/script-effects.sh).
Run `tests/commands.sh library-effects` to [check iterator imports, trait dispatch and delegated callback paths](../../tests/commands/library-effects.sh).
Use `dx inspect FILE.wasm` for the compiled module’s runtime requirements.

The checker follows the optional `ready` callback from `examples/serve.dx` through `tcp/serve-loopback` into `tcp/run`.
The default renderer in `argument/describe` and the conversion functions in `argument/record` have checked empty host bounds.
Run `dx effects examples/serve.dx main respond` to compare the host imports of the server with its request handler.

The checker follows immutable callbacks through record arguments and chains of named factories.
It resolves `iter/scan` through `iter/map` and CLI parser constructors through `field`.
The self-host suite checks that summing a range and folding its running totals produce the same import-free Wasm with and without host bounds.
The two examples return 45 and 20 respectively.
`iter/chain` pulls directly from its two inputs and never revisits an exhausted cursor.

The checker follows nested immutable records through generic factories and aliases.
The session test checks two independent trees of 40 levels with shared children.
It also checks `tests/fixtures/cli/read-integers.dx`, where a line cursor holds the input iterator.
The report resolves the pull callback and lists the same three imports as the compiled command.

The [language guide](../../.claude/skills/dx/references/language/patterns.md) shows how a nested `(Use {run f})` pattern selects a callback.
The [session test](../../tests/check-session.mjs) edits just the field in a pattern and verifies that the report follows local, imported and omitted optional callbacks.
Dynamically selected argument specifications still lack a known constructor.

The self-hosted compiler checks and emits 4,096 nested generic enum constructors on the default stack.
The [self-host test](../../tests/commands/constructor-depth.sh) supplies `(Chain i32/T)` once and mixes inferred `_` heads with immediate `variant/fn` applications under `:effects []`.
It checks the innermost case’s type and definition, executes a length calculation and observes payload order before and after an early return.

The same test checks 4,096 alternating pairs of enum and record constructors with inferred generic types.
It observes named fields in written order, reads them back in declaration order and uses each omitted default to compute the result.
The checker resolves the deepest field and case in one editor session.

For `(:or (First {left f}) (Second {right f}))`, the checker follows the field selected by a known case.
The [alternatives model](../../verify/patterns.md#record-patterns-and-alternatives) checks guard and body calls against actual Wasm executions.

For `if` and guarded `match`, a helper that invokes `f` in `(Use {run f})` now sees all possible targets of `run` when each branch constructs `Use`.
The [session test](../../tests/check-session.mjs) edits one branch of a 40-level shared record tree to check that the checker reuses repeated pairs within a query and invalidates them across edits.

For `(if flag (variant Action Use (new Hook local read)) (variant Action Skip))`, invoking `run` in the `Use` arm now has an empty host effect report.
The [tags model](../../verify/patterns.md#case-tags-and-partial-arguments) checks both ordinary and native callbacks across distinct cases.

The checker now resolves `(apply (get hook run))` after `(:or (First hook) (Second hook))` as well as `(f)` after `(:or (First {run f}) (Second {run f}))`.
The [whole record model](../../verify/patterns.md#case-tags-and-partial-arguments) checks both spellings in guards and bodies.

Run `./dx effects std/iter.dx fold` to see the dependency on `items` and its `pull` field through `next` alongside the direct callback `step`.
The [projections model](../../verify/records.md#fields-and-projections) checks that a helper’s field bound cannot hide a host call from a concrete caller.

Nested callback paths now work in reports and bounds.
The [session test](../../tests/check-session.mjs) joins a 40-level record tree with a parameter and reports only the path selected by the program.
It also verifies that making an imported child opaque invalidates an enclosing field permission.

The checker now follows a callback through 4,000 nested calls to a generic identity function on the default Wasm stack.
The [returns model](../../verify/producers.md#invoking-returned-callbacks) verifies that forwarding a host import this way still requires permission to call it.
