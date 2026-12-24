# Host function imports

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Declare `import/fn` and `import/values` using a local name in the package that owns the binding.
If `devices/sensor` declares `read`, a client using `(import devices/sensor :as s)` can call `(s/read)`, take `(ref/func s/read)`, or re-export it with `(export "current" s/read)`.
The host supplies the module and field strings written in the original declaration.

Declare a Wasm function supplied by the host with `(import/fn observe "env" "sample" [i32/T] i32/T)`.
Calls use the local dX name, for example `(observe 42)`.
The bracketed list gives the parameter types in order.
Parameters and the single result can each be `bool/T`, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `v128/T` or `funcref`.
A funcref crosses the JavaScript boundary as a Wasm function or null.
Zero parameters are allowed.
Declare a callback such as `(import/fn send "env" "send" [i32/T] unit/T)` when the Wasm function has no results.
Calling `(send 42)` yields `()` in dX.
Re-exporting `send` preserves its zero-result Wasm signature.
A JavaScript host exchanges i64 values as BigInt.
A Wasm provider must match every parameter and the result type.
Module and field names are UTF-8 strings.
Each instantiation must supply a matching function.
Use `(export "sample" observe)` to expose an imported function to a module's clients.
An imported binding has no implicit export.

An ordinary dX function returning `unit/T` exports one tagged Wasm result.
To call it directly, give the import the same parameter and result types as the provider.
For example, `(import/fn run "patterns" "run" [i32/T] unit/T :wasm/type (FnRef i32/T unit/T))` preserves the single result.
Use `:wasm/type (FnRef i32/T [])` or omit the annotation for a provider with no results.
Both forms yield `()` in dX and keep the imported signature on re-export.
A bare `i32/T` result does not match the tagged function type.

Append `:wasm/type` to an import when the provider uses a [named callback](../types/native.md) in a WasmGC recursion group.
The provider must match the complete group in binary order.

```dx
(struct Box [(read Read)])
(fn/type Read (FnRef (Nullable extern/T)))
(wasm/rec [Box Read])
(import/fn read "lib" "read" [] (Nullable extern/T) :wasm/type Read)

; Calls the grouped host function.
(fn run [] (Nullable extern/T) :effects [read]
  (read))
```

Use `import/values` with a pair for multiple results.
The annotation preserves the host effect and the ordinary identity checks on each imported parameter and result.

Append `:wasm/exact` to `import/fn` or `import/values` to require the provider’s exact dynamic function type.
Place it after `:wasm/type Name` when specifying a named callback.
For example, `(import/fn step "host" "step" [i32/T] i32/T :wasm/type Step :wasm/exact)` rejects a subtype of `Step` even if the parameters and result match.
An ordinary import of `Step` accepts that subtype.
This marker affects linking and leaves the dX type of a reference to the import unchanged.
Execution requires an engine with Wasm custom descriptors.
When Wasmtime lacks the proposal, the launcher can validate these builds with `wasm-tools`.
Use `wasm-tools validate --features custom-descriptors FILE.wasm` to check the experimental encoding independently.
The launcher does not enable experimental runtime flags.
On V8 releases with the proposal behind a flag, run the embedding script with `node --experimental-wasm-custom-descriptors`.

Declare a host predicate as `(import/fn requested "search" "requested" [text/T] bool/T)`.
Use the result directly in a condition or pass the predicate to a higher-order function, as in [search](../../../../../tools/search.dx).
A boolean occupies one Wasm i32.
dX supplies boolean arguments as 0 or 1.
Every boolean result from this import is normalized to 0 for zero and 1 for any other i32.
The host is called once.
Direct calls, closures, function references, table entries and explicit re-exports all use the same adapter.

Wasm providers must match the dX signature marker for `bool/T` parameters and results, including functions with zero or multiple results.
A plain Wasm function with an `i32/T` in its place fails linking.
Use an integer declaration and explicit conversion for that provider.
A JavaScript host can return a boolean or an integer.
Void imports still use an empty result vector.
Run `tests/run-wasm.sh --abi --optimized` to check both host kinds and negative links.

Use `i31/T` or `(Nullable i31/T)` for an imported parameter or result carrying a WasmGC i31 reference.
For example, `(import/fn lookup "env" "lookup" [i31/T] (Nullable i31/T))` accepts a present key and can return null.
dX preserves the declared nullability in the Wasm function type.

Use `(export/values "notify" notify)` for a dX unit-returning function that must expose zero Wasm results.
Labels targeting the same function share one native entry.
Direct tail calls from that entry to unit-returning imports and local helpers preserve the empty result vector.
A unit-returning host import can be re-exported directly.

A function imported with `(import/fn make "provider" "make" [i32/T] (pair/T i32/T i64/T))` returns one WasmGC object.
Ordinary calls and `export` preserve its identity.
Use `(export/values "split" make)` or `(ref/values make)` to unpack the object into two Wasm results.
Both fields must be eligible Wasm ABI values.
For example, `(pair/T bool/T i32/T)` can cross as one object or as a boolean followed by an integer.

With `std/pair` loaded, use `(import/values split "numbers" "split" [i32/T] (pair/T i64/T f32/T))` for a Wasm function with two results.
Parameters and both results share the single-result value rules.
They accept bool, i32, i64, f32, f64, v128, erased and typed functions, abstract GC references, exception references, text, bytes, typed arrays and package records and enums with stable identity.
A direct slot also accepts a record or declared array with `:wasm/structural`.
A result field cannot be unit.
Calling `(split n)` evaluates the provider once.
Use `(let [a b] (split n) body)` to bind the two native results.
The compiler skips allocating the pair when an immediate positional pattern binds or ignores every slot of a named import call.
The standalone compiler keeps the ordinary pair representation when a caller retains the result or a nested pair.
A wildcard drops that result.
Even `[_ _]` preserves the call and any trap.
Boolean results are normalized before binding.
A client that keeps the pair can use `get` or pass it to a generic function.
Both `(export "alias" split)` and `(export/values "alias" split)` expose the two-result entry.
With boolean parameters or results they share the same normalizing entry as `ref/func` and `ref/values`.
For an `import/values` target, `ref/func` has the erased type `non-null-funcref`.
Use `ref/values` for a typed `FnRef` that you can call with `apply`.

For three or more native results, nest pairs on the right.
The same convention applies to `import/values`, `export/values`, `ref/values` and `table/call-values`.
A pair in a left field stays a single reference subject to the usual ABI checks.
An ordinary dX function still returns its pair object.

```dx
(import std/pair)
(type/alias Reply (pair/T i64/T (pair/T bool/T f64/T)))
(import/values read "host" "read" [] Reply)
(fn ready [] bool/T
  (let [_ [ok _]] (read) ok))
(export/values "poll" read)
```

A JavaScript provider returning `[41n, -7, 1.5]` makes `ready` return true and `poll` return `[41n, 1, 1.5]`.
A pattern like `[n tail]` binds `tail` to the pair of remaining values.
With `(type/alias Slots (array/T (Nullable (FnRef i32/T i32/T))))`, a result of `(pair/T Slots (Nullable (array/T bool/T)))` returns a mutable callback array followed by an optional flag array.
The caller observes the original objects.
Changing a callback parameter to bool, a flag element to i32 or the first result to a nullable array in the provider prevents linking.

A module can import a function taking or returning `exception` or `(Nullable exception)`.
Keep those values inside Wasm.
For example, store a caught exception with `(global/set saved (ref/nullable e))` in `(global (mut saved) (Nullable exception) (ref/null exception))`.
Use `rethrow` on the non-null value to propagate the original exception.

Use `bool/T` in any parameter or result field of `import/values`.
Each boolean must occupy the same position in both signatures.
For `(import/values lookup "db" "lookup" [] (pair/T bool/T i32/T))`, a host returning `[-7, 42]` produces the dX pair `(pair/make true 42)`.
Re-exporting the import returns `[1, 42]` to JavaScript.
For example, a consumer can receive a numeric pair from a predicate-controlled operation.

```dx
(import std/pair)
(import/values pick "numbers" "pick" [bool/T i32/T] (pair/T i32/T i64/T))
(fn first [(active bool/T)] i32/T
  (get (pick active 17) first))
```
