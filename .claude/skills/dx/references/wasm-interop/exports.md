# Exporting functions and multiple results

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use [`export/fn`](../language/namespaces.md#source-exports) to publish a dX function by its source name.
Use `(export "名前" answer)` at module level to add a Wasm name for a monomorphic function.
Targets may be declared later.
A file can export its own private helper, or re-export a reachable public function.
A private helper exposed to the host must have a public signature.
Multiple names may refer to the same Wasm function index.
An explicit label must be unique among the exports of the linked module.
Only library builds add implicit function exports.
Labels are exact UTF-8 strings and can be empty or contain NUL.
Within dX, calls still use the original function name.
A quoted label alone leaves the dX declaration private.

```lisp
(export "倍" twice)
(fn twice [(n i32/T)] i32/T (+ n n))
```

After instantiation, `instance.exports["倍"](21)` returns 42.

## Boolean and unit arguments

When the host calls `(fn identity [(x bool/T)] bool/T x)`, Wasm supplies an i32.
The entry converts zero to false and every other i32 to true.
For example, `identity(-1)` returns 1.
A `unit/T` parameter always receives `()`, represented by zero, regardless of the supplied i32.
Other parameters retain their bits and position.

Implicit exports, explicit aliases and `ref/func` references to a function share one entry, including references in globals and tables.
The entry tail-calls the original body.
Ordinary direct calls inside dX bypass this conversion.
Re-exporting a host import with boolean parameters also normalizes the arguments before forwarding the call.
This rule covers scalar parameters.
Hosts writing shared fields or array elements must still store valid representations.

## Native results

Use `(export/values "label" target)` to expose a monomorphic pair-producing function with multiple native Wasm results.
Import `std/pair` and give the target a `(pair/T A B)` result whose fields are [supported import values](imports.md) or local enum references.
A same-module `fn` can be the target.
The native entry returns each `first` followed by the final `second`.
It applies the same scalar argument conversions.
All `export/values` labels and `ref/values` references for the target share that entry.
A direct tail call can forward all native results.
JavaScript receives an array in declaration order.
An i64 element is a BigInt, and a funcref element is a Wasm function or null.
Inside dX the target still returns its pair object.

A native entry follows the right side of each pair.
For a pair of pairs, JavaScript receives `[leftPair, c, d]`.
Inside dX, a block feeding `[[a b] [c d]]` can pass four separate values when both pairs are fresh.
Binding `[[a b] keep]` preserves the identity of the right pair.

A native entry can return the fields of fresh right-nested pairs directly.
Use positional `new pair/T` or `pair/make` for each level.
The standalone compiler can carry the separate results through `let`, `let/*`, `do`, explicit returns and final conditionals.
Nested conditions keep their branch hints and only the selected arm executes.
Initializers run once in source order.
An early return or trap skips the remaining initializers.
An existing pair is evaluated once and its fields are read in order.
A direct or indirect tail call can forward the full result list without unpacking it.

When a positional pattern immediately binds or ignores every slot, the standalone compiler can call the native entry of a nongeneric dX function directly.
A private helper can use this convention without adding a public export.
A pattern such as `[n bytes]` can also bind the results of an `if` directly.
The binding body can return a different number of results in a different order.
Guards still run after their pattern matches and a failed guard continues to the next arm.
Keeping the whole pair or a nested pair as a value preserves the ordinary pair representation.

A two-result `export/values` function can return an enum reference in either component of `pair/T`.
For example, a function returning `(pair/T i32/T (queue/T i32/T))` hands the host an integer and the remaining queue.
The host can pass that queue to another dX export.
A `Nullable` enum component carries either its reference or Wasm null.
