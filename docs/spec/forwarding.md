# Forwarding results through helpers

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

A callback can now pass through another lambda on its way into a lazy factory.
The checker follows the receiving argument slot to the immutable field and keeps setup calls visible.
The [nestedPulls model](../../verify/traversals.md#lazy-and-saved-iterator-pulls) compares named, inline and saved callbacks for `iter/scan` and `iter/zip-with` across 240 programs.
Two scans starting at 5 and adding each item plus one produced `6 6 8 None 8 None` when pulled in order `a b a a b b`.
The host received `(5 0) (5 0) (6 1) (6 1)`.

A locally saved transform can flow through immutable copies and named wrappers into a lazy iterator.
The checker follows the defining binder through shadowing and leaves setup calls visible.
The [savedPulls model](../../verify/traversals.md#lazy-and-saved-iterator-pulls) compares 160 programs with host traces, including wrappers that reorder arguments and recursively invoked transforms.

A named factory can defer a lambda in an immutable field of its final record constructor.
The checker keeps setup effects at construction and resolves the captured environment when a caller invokes the field.
Both named and inline transforms in `iter/map` can build a stream under `:effects []` and report host access through `iter/next`.
The [lazyPulls model](../../verify/traversals.md#lazy-and-saved-iterator-pulls) checks 80 programs with independent cursors, repeated pulls and exhaustion.
Recursive field calls that keep creating fresh captures can yield an unresolved call.

[Inline mappers](../../.claude/skills/dx/references/language/forwarding.md) retain their effects through generic helpers and recursive forwarding.
The verifier compares skipped and active cases with repeated calls, reordered arguments and captured locals.

[Known cases](../../.claude/skills/dx/references/language/forwarding.md) refine callback effects through ordinary enum matches.
The [caseMappers model](../../verify/error-handling.md#callbacks-mapped-by-case) compares 216 programs against the standard library.

[Deferred matches](../../.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) distinguish a captured value from a same-named argument through local copies.
The [effect verifier](../../verify/returned-callbacks.md#captured-results-and-enum-parameters) checks both paths and accepts repeated `--model` selections.

[Emitter tests](../../compiler/pipeline.test.dx) compare callback aliases with direct calls and verify that nested captures share storage.
A standalone `(fn forward [(f (-> i32/T))] i32/T (let run f (run)))` now matches the direct version at 65 bytes, down from 76.

[Deferred callbacks](../../.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) retain their inferred result case through local copies of the callback and its arguments.
The verifier checks 96 additional pairs with local copies and a runtime choice of case.

[Type queries](../../compiler/position.test.dx) infer independent result cases through aliases, deferred calls and higher-order helpers.
The [effect verifier](../../verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares the inferred and written forms at declarations and uses.

[Higher-order helper contracts](../../.claude/skills/dx/references/language/result-cases.md#checking-a-helper-against-one-result-case) support independent permissions for result callbacks.
The [caseHelperRows verifier](../../verify/helper-rows.md#fixed-bounds-and-case-dependencies) compares named and positional contracts across 768 programs.

[Returned callback contracts](../../.claude/skills/dx/references/language/forwarding.md#forwarding-a-captured-callback) retain the selected result case across imports and edits.
The [returnedCases verifier](../../verify/result-rows.md#calls-and-dependencies-by-case) checks both declaration and call-site types and replays both inputs for 56 programs.

[Effect analysis](../../compiler/effect.dx) follows chains of forwarding helpers and caches the invoked parameter slot and whether the chain preserves data order.
For a [permuted call](row-polymorphism.md), the actual helper body determines which argument reaches a captured callback at invocation.
The [deferredHelpers model](../../verify/returned-callbacks.md#deferred-helpers) compares direct and chained forwarding across 768 pairs of programs and replays both paths.
The `forwardingSlots` model moves the callback between generic helpers in 384 more programs.
The `permutedHelpers` model checks both argument orders and a second swap across 128 programs.

[Type queries](../../compiler/position.test.dx) track independently bound result callbacks through matches, local aliases and returned closures.
The [effect verifier](../../verify/result-rows.md#calls-and-dependencies-by-case) compares declarations with call sites and replays both paths.

Direct functions can grant [separate callback rows](../../.claude/skills/dx/references/language/result-cases.md) for `Ok` and `Err`.
The [distinctRows verifier](../../verify/result-rows.md#calls-and-dependencies-by-case) checks 56 programs and replays both outcomes of each.
Granting both cases on a single permission produces an executable counterexample.
