# Stored callbacks and array indices

[Specification](../../spec.md) · [Higher-order effects](index.md#higher-order-effects) · [Glossary](../glossary.md)

The [effect checker](../../compiler/demand.dx) distinguishes building a record or enum payload from calling its closure when `select` discards the value.
The [conditional models](../../verify/pattern.dx) check captured inputs and both setup prefixes across direct calls, bindings, records and enum payloads.

The [effect checker](../../compiler/demand.dx) counts eager setup on both sides of `select` and skips the body of a closure that cannot be chosen.
[Editor tests](../../tests/check-session.mjs) still reject type and contract errors in that closure.

The [effect checker](../../compiler/effect.dx) follows the callback selected by a known boolean, including through immutable records and enum payloads.
[Execution checks](../../verify/pattern.dx) distinguish invoking a selected callback from evaluating both operands of `select`.

The [effect checker](../../compiler/demand.dx) tracks direct calls in the selected arm of an `if` with a known test result.
The [condition model](../../verify/pattern.dx) compares 320 programs with early returns, setup and eager `select` values.

The [effect checker](../../compiler/effect.dx) follows immutable callback fields through early record returns.
The [record tests](../../compiler/program.test.dx) distinguish construction from invocation and keep recursive or mutable targets unresolved.

The [effect checker](../../compiler/effect.dx) follows a returned callback past an unconditional exit in a binding or sequence.
Its [exit tests](../../verify/factory.test.dx) distinguish earlier setup, the selected callback and unreachable code.

The [effect checker](../../compiler/effect.dx) tracks callbacks delivered to each local exception tag, including equally named tags from different modules.
[Execution checks](../../tests/wasm/exceptions/ordered/ordered-check.dx) exercise two imported tags with distinct and shared identities.

Inherited read-only callbacks may narrow their allowed host imports.
Writable callbacks require the same effect bound in both views, including when a declaration uses a type alias.
The [checker tests](../../tests/check-session.mjs) revalidate the child after edits to its imported parent.

## Cursors that release their source

A [pull iterator](../../.claude/skills/dx/references/standard-library/iterators.md) keeps its source until the first empty result.
The checker can follow a known callback through this cursor even though the cursor releases the source by assigning `None`.

```dx
(import std/grapheme)
(import std/iter)

(fn cluster-count [(input text/T)] i32/T :effects []
  (let items (grapheme/clusters input)
    (iter/fold (iter/of-pull items (lambda [it] (iter/next it))) 0 (lambda [count _] (+ count 1)))))

(test "a pull adapter preserves the empty host effect bound"
  (= (cluster-count "a\u0301b") 2))
```

The [proof](../../compiler/effect.dx) starts at a function’s outer `let` with one fresh record whose only field is a mutable standard option initialized to `Some` of a local value.
Every use of that record in the original function must read the field directly or set it to `None`.
This includes uses in nested closures.
The checker follows both the original payload and the empty branch on every read.
An alias, a replacement payload or an escape to another function prevents this proof.

The [compiler tests](../../compiler/program.test.dx) check effects in both branches and writes through an alias.
The [callback tests](../../tests/callback-results.test.dx) check that sibling closures share the cursor while separate calls keep independent state.

## Indexed and nullable inputs

The [effect checker](../../compiler/signature.dx) treats the four built-in recursive array types as data in callback rows.
The [recursive array model](../../verify/callback-helper.dx) compares 192 programs that mutate arrays, preserve cycles or return new immutable parents.

The [effect checker](../../compiler/function.dx) follows the element type of a declared WasmGC array in a callback row.
The [declared array model](../../verify/callback-helper.dx) checks in-place updates, returned arrays of records and packed stores through a subtype.

The [effect checker](../../compiler/function.dx) accepts nullable data in helper signatures whose callback effects depend on an argument.
The [nullable data model](../../verify/callback-helper.dx) checks null and present values in 144 programs and compares type queries with host calls.

The effect checker uses callback source locations to narrow the search for a previous invocation of a local helper.
It still compares the defining scope, callback slots and literal indices before reusing a result.

The checker follows literal indices passed alongside immutable callback arrays to named helpers and local lambdas.
A local lambda can capture the array and take the index as its only argument.
Each call selects its own slot while setup calls and escaping reads still contribute their effects.
When `if`, `select` or `match` chooses between such lambdas, the checker combines the selected slots of all possible targets.
It still accounts for calls in the condition, guards and setup expressions.
Forwarding an unchanged parameter preserves the index, including through calls with reordered named arguments.
Immutable local copies preserve literal indices in named helpers, local lambdas and the bodies of returned closures.
A new binding with the same name selects its own slot.
A computed index still includes all possible callbacks and any effects of computing the index itself.

A helper can declare `(call (immutable-array/get xs 1))` on its own body or on a returned callback.
The receiver can be a named parameter or a path through immutable record fields.
Only the named slot is permitted and the caller remains responsible for its actual host imports.

Type queries show callback dependencies through immutable record fields and literal immutable array indices on both immediate and returned arrows.
For example, `(row (immutable-array/get 0 1))` selects the second callback of the first argument.
The corresponding `dx effects` report includes `(index 1)` after the parameter name and any field names.
Computed indices on unknown arrays remain unresolved.

Host effect checks follow callback targets through generic immutable array lookups such as `immutable-array/maybe-get`.
A literal index forwarded unchanged selects one slot while a computed index includes all possible targets.
A missing slot supplies no callback, though the checker still includes calls written in fallback arms.

Host effect checks now follow callbacks through immutable array literals, repeated values, local copies and helper calls.
A repeated value takes one range in the checker regardless of the requested length.
A literal index selects one position while a computed index includes every possible callback.
Element initialization and index evaluation still contribute their own host calls.
