# List, option and result laws

[Documentation](../docs/index.md) · [Verification](README.md) · [Glossary](../docs/glossary.md)

## List constructor laws

Run `./dx run verify/list-law.dx < std/list.dx` from the repository root.
The [symbolic checker](list-law.dx) uses the public dX reader to parse [std/list.dx](../std/list.dx).
It assumes the supplied module has already passed type checking against the standard library.
It requires the direct `std/option` import and the declaration `(enum (T Item) (Empty) (Link Item (T Item)))`.
It checks for a single public definition of each function at the following types before reducing that body.

| Function | Parameters | Result |
| --- | --- | --- |
| `prepend` | `Item` and `(T Item)` | `(T Item)` |
| `head` | `(T Item)` | `(option/T Item)` |
| `tail` | `(T Item)` | `(T Item)` |

The checker recognizes these types with the parameter spelled `Item`.
Value parameters and local bindings can be renamed.
It binds one free term to an arbitrary well-typed item and a distinct free term to an arbitrary finite list of that item type.
It reduces the actual body of `prepend`, then passes the resulting term to the bodies of `head` and `tail`.

| Expression | Reduced value |
| --- | --- |
| `(list/head (list/prepend item items))` | `Some item` |
| `(list/tail (list/prepend item items))` | The original `items` |

The proof assumes successful allocation, ordinary immutable enum construction with ordered fields and first-match selection with lexical bindings.
It substitutes symbols, constructs tagged values and selects matching arms.
It cannot inspect a free input.
Because the reductions need only the newly constructed outer node, the same steps apply to every item and list length.
An unsupported expression on the reduction path fails the check.

Run `tests/commands.sh --compiler lib/dx.wasm list-law` to exercise the [mutation checks](../tests/commands/list-law.sh).
They make `head` return `None`, make `tail` return the newly constructed list and replace the original tail with a call to `empty`.
The first two mutations must fail their respective laws and the third must fail because the reducer cannot evaluate arbitrary calls.
A fourth mutation restricts `tail` to lists of lists.
Its unchanged body still projects the second field, but the function no longer works for arbitrary element types.
The harness type-checks every mutation before asking the checker to reject it.
Run `./dx test verify/list-law.test.dx` for renamed bindings, a restricted signature and competing declarations.

The executable check runs the compiled functions at i32 boundaries and on WasmGC records with identical field values and distinct identities.
It observes both the selected record and the original tail by identity for empty and nonempty tails.
These cases exercise the compiler and runtime separately from the source-level reduction.
Run `tests/run-wasm.sh` for the executable checks.
[Runtime cases](../tests/runtime.mjs)

## Option laws

Run `./dx check std/option.dx` and then `./dx run verify/option-law.dx < std/option.dx`.
The [checker](option-law.dx) reads the actual [option definitions](../std/option.dx) and requires exactly the cases `None` and `Some Item`.
It checks each public generic signature before reducing its body.
The nine operations in the table take `(T Item)` as their first argument.
The functions `map`, `try-map` and `and-then` quantify an independent result type `U`.
The error type `E` of `try-map` is also independent.

| Function | Second parameter | Result type | On `None` | On `Some x` |
| --- | --- | --- | --- | --- |
| `is-some` | None | `bool/T` | `false` | `true` |
| `is-none` | None | `bool/T` | `true` | `false` |
| `value-or` | `(fallback Item)` | `Item` | `fallback` | `x` |
| `value-or-else` | `(fallback (-> Item))` | `Item` | `(fallback)` | `x` |
| `or-else` | `(fallback (-> (T Item)))` | `(T Item)` | `(fallback)` | Original option |
| `map` | `(transform (-> Item U))` | `(T U)` | `None` | `Some (transform x)` |
| `try-map` | `(transform (-> Item (result/T U E)))` | `(result/T (T U) E)` | `Ok None` | `Ok (Some y)` on `Ok y` or `Err e` on `Err e` |
| `and-then` | `(next (-> Item (T U)))` | `(T U)` | `None` | `(next x)` |
| `filter` | `(keep (-> Item bool/T))` | `(T Item)` | `None` | Original option if `(keep x)`, otherwise `None` |

Each callback runs exactly where shown, at most once.
The checker keeps the item, ready fallback and reply payloads opaque.
It explores both predicate results for `filter` and both reply constructors for `try-map`.
The [reducer](variant-law.dx) unwraps a known success at `try/result`.
A known error exits the function immediately, preserving the payload and all calls made so far.
An unknown result blocks the proof.
A rejected guard continues with the next arm and retains the call already made.
The checker distinguishes an original option from a fresh `Some` carrying the same item.
The two tag predicates leave the payload opaque, so `Some None` counts as present.

The checker also requires a direct `std/result` import and the unary signature of `of-result` with independent types `Item` and `E`.
Assuming the [result representation](#result-laws), `Ok x` becomes `Some x` and `Err e` becomes `None`.
The conversion preserves a successful payload even when that payload is itself an absent option.

The proof assumes a well-typed module, ordinary immutable enum construction, successful allocation, lexical bindings, first-match selection and left-to-right evaluation.
It covers calls that return normally.
The input and pattern bindings can be renamed.
The checker fixes the second parameter names because a special form such as `(trap)` can take precedence over a local call.
It rejects unsupported expressions on the evaluated path, including discarded expressions.

Run `./dx test verify/option-law.test.dx` for [generated examples and checker tests](option-law.test.dx).
The compiled examples check object identity and count calls after each operation independently of the source reduction.
Run `tests/commands.sh --compiler lib/dx.wasm list-law` for the [type-checked mutations](../tests/commands/list-law.sh) of all three modules.
The option mutations change predicate results, defaults, call counts, object identity, guard behavior and callback results.
They also discard a transformed value, repeat a fallible callback, drop the payload of an `Ok` value or add an ignored parameter to `of-result`.
One renames a supplier to `trap` and another restricts `and-then` to callbacks returning the original element type while preserving its body.

## Result laws

Run `./dx check std/result.dx` and then `./dx run verify/result-law.dx < std/result.dx`.
The [result checker](result-law.dx) requires the two constructors `Ok Item` and `Err E` and checks the public signatures of nine [operations](../std/result.dx).
The [shared reducer](variant-law.dx) checks the selected match arm, callback argument, number of calls and returned value.
The success type `Item`, error type `E` and new types `U` and `F` remain independent.

| Function | Second parameter | On `Ok x` | On `Err e` |
| --- | --- | --- | --- |
| `is-ok` | None | `true` | `false` |
| `is-err` | None | `false` | `true` |
| `value-or` | `(fallback Item)` | `x` | `fallback` |
| `value-or-else` | `(fallback (-> E Item))` | `x` | `(fallback e)` |
| `map` | `(transform (-> Item U))` | `Ok (transform x)` | `Err e` |
| `map-error` | `(transform (-> E F))` | `Ok x` | `Err (transform e)` |
| `and-then` | `(next (-> Item (T U E)))` | `(next x)` | `Err e` |
| `or-else` | `(recover (-> E (T Item F)))` | `Ok x` | `(recover e)` |

The ninth operation, `of-option`, takes an `(option/T Item)` and an error of type `E`.
The checker requires a direct `std/option` import and assumes the [option representation](#option-laws).
It reduces `Some x` to `Ok x` and `None` to `Err` with the original error.
Together the conversions preserve the tag and payload of any option on a round trip.
An error converted to an option loses its payload.

Each callback runs exactly once where shown and otherwise stays unused.
The reducer treats the payload and callback reply as opaque.
In particular, `and-then` and `or-else` must return the callback's own result whenever they invoke it.
These source laws assume a type-checked module, normal callback returns, successful allocation, lexical binding, immutable constructors and first-match evaluation.
They make no claim about emitted Wasm.

Run `./dx test verify/result-law.test.dx` for [compiled examples](result-law.test.dx) covering reference identity, both callback reply tags and call counts.
Run `tests/commands.sh --compiler lib/dx.wasm list-law` to check the source laws and reject well-typed mutations.
Each [unsaved revision](check-source.dx) keeps its standard module identity so that `try/result` in `std/result` recognizes the enclosing type.
