# One-shot continuations and argument inference

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use `(cont/new callback)` with a typed Wasm function reference.
For a callback of type `(FnRef P ... R)`, the inferred type is `(cont/T P ... R)`.
An expected [named continuation](../types/native.md#named-continuations) selects that declared type when its callback matches.
The final slot describes the result.
A zero-argument continuation has type `(cont/T R)`.
A [null-only continuation](../types/nullable.md#null-only-continuation-references) carries no signature.
Supply one by widening the value, for example with `(as (Nullable (cont/T i32/T)) x)`.
Binding or resuming that null traps.
An [erased continuation](../types/nullable.md#erased-continuation-references) can cross an import boundary without exposing its signature.
For example, `(table saved (Nullable contref/T) 2)` stores continuations of different signatures and starts with two null entries.
Reading an entry never grants permission to resume it.
An expected continuation type supplies the corresponding function signature to `cont/new`, so it can specialize a generic `ref/func` or `ref/values` callback.
A partial signature works too.
For example, a parameter of type `(cont/T [(option/T i32/T) B])` can accept `(cont/new (ref/values empty-two))` from the [two-result example](../types/callback-choice.md#partially-known-callback-results).
The first slot determines the callback’s element type and the second determines `B`.
This inference also works through `ref/nullable` around the callback.

Use `[]` in the final slot of `FnRef` or `cont/T` for a native signature with zero results.
For example, `(FnRef i32/T [])` takes an integer and leaves no value on the Wasm stack.
Taking `ref/values` of a function returning `unit/T` selects that entry.
Taking `ref/func` of the same local function selects the ordinary entry with one dX unit value.
These signatures are distinct.

```dx
(global (mut count) i32/T 0)
(fn store [(n i32/T)] unit/T (global/set count n))

(fn answer [] i32/T
  (let/* [
    ((save (FnRef i32/T [])) (ref/values store))
    ((job (cont/T [])) (cont/bind (cont/new save) 42))]
    (do (cont/resume job) (global/get count))))
```

Applying a zero-result callback or resuming its continuation produces `unit/T` in dX.
A suspension handler also returns `unit/T` or exits.
The captured continuation keeps its native result count.

For two or more native results, list the types in brackets in the last slot.
Write a single result as a bare type.
Import `std/pair` to use multiple results in dX.
Applying the callback or resuming a matching continuation produces a right-nested pair in declaration order.
A pattern such as `[first _]` on a direct suspension, switch or resume without handlers can drop all remaining native slots without allocating pairs.
A binding such as `[first rest]` packs the remaining slots into `rest` when there are several.
If the second and final slot is already a pair, `rest` refers to that same pair.
A handler can return the same pair type.
Immediate destructuring consumes the fields directly when each handler exits, resumes directly or constructs a fresh pair.
If any handler returns an existing pair, the compiler preserves that reference.

```dx
(import std/pair)
(fn split [(n i32/T)] (pair/T i32/T i64/T)
  (pair/make n (i64/literal "2")))
(fn sum [(f (FnRef i32/T [i32/T i64/T]))] i32/T
  (let [x y] (apply f 40)
    (+ x (i64/low-bits y))))
(fn run [] i32/T (sum (ref/values split)))
```

Here `(ref/func split)` returns one pair reference.
Only `(ref/values split)` has the two-result signature required by `sum`.

For a callback returning an ordinary integer, pass its typed function reference directly.

```dx
(fn step [(n i32/T)] i32/T (+ n 1))
(fn answer [] i32/T
  (let k (cont/new (ref/func step))
    (cont/resume k 41)))
```

`cont/resume` evaluates the continuation once, then each argument from left to right.
It consumes the continuation and returns the callback result.
All references to that continuation share its one-shot state.
A second resume traps.
Construction from a null typed function reference and resumption of a null continuation also trap.
Use Wasmtime with `-W stack-switching=y` when running a compiled module directly.
Plain `./dx run` enables this feature on Linux amd64.
Wasmtime 48 cannot run continuations on ARM64, including Apple Silicon, but `./dx build` still compiles them there.
Wasmtime 48.0.11 can run the scalar example above.
It rejects some valid modules that keep GC references across a stack switch.
Examples include a record parameter and a handler that stores its captured continuation in a record for later use.
The pinned C SDK lacks runtime support, so native packaging and `--read-dir` execution require a module that validates with stack switching disabled.

## Typed continuation tables

Use a typed table to keep the parameter and result types available after a read.
A nullable table starts with empty slots.
For example, this function stores a continuation and resumes it with one integer argument.

```dx
(type/alias Job (cont/T i32/T i32/T))
(table jobs (Nullable Job) 2)
(fn step [(n i32/T)] i32/T (+ n 1))
(fn run [] i32/T
  (do
    (table/set jobs 0 (cont/new (ref/func step)))
    (table/copy jobs jobs 1 0 1)
    (cont/resume (table/get jobs 1) 41)))
```

The result is 42.
Resuming the value in slot 0 afterward traps because both slots refer to the same consumed continuation.
A copy into a compatible `contref/T` table erases the signature.
Copying back into a typed table fails static checking.
Use `cont/resume` on a typed read because `table/call` requires a function table.

## Continuation argument inference

When `cont/resume` immediately consumes `cont/new`, a generic `ref/func` or `ref/values` callback can use the positional arguments and expected result for inference.
Trailing `:on` clauses are checked separately.
Here `21` fixes `A` to `i32/T`, so the continuation returns two i32 values.

```dx
(import std/pair)
(fn (duplicate A) [(x A)] (pair/T A A)
  (pair/make x x))
(fn answer [] i32/T
  (let [a b] (cont/resume (cont/new (ref/values duplicate)) 21)
    (+ a b)))
```

Wasm modules can exchange continuations through function imports and exports.
For example, `(import/fn pass "host" "pass" [(cont/T i32/T i32/T)] (Nullable (cont/T i32/T i32/T)))` accepts a non-null continuation and returns a possibly null one.
Passing a continuation between instances does not reset it.
A global can hold a continuation, for example `(global (mut slot) (Nullable (cont/T i32/T)) (ref/null (cont/T i32/T)))`.
Create the continuation at runtime before storing it with `global/set`.

Use `(cont/bind k arg ...)` to supply a prefix of the arguments.
For example, if `k` has type `(cont/T bool/T i64/T text/T)`, then `(cont/bind k true)` has type `(cont/T i64/T text/T)`.
Binding evaluates `k` first, then each argument in order.
The callback runs when the resulting continuation is resumed.
Binding consumes the input even when the prefix is empty.
With no expected type, an empty bind keeps the original continuation type, including a [named callback](../types/native.md).
Binding one or more arguments infers an ordinary `cont/T` with the remaining parameters and the original results.
Binding or resuming a consumed continuation traps.

A result annotation or `as` can select a different compatible signature for the new continuation.
Each remaining parameter must accept every value allowed by the new parameter type.
Each original result must fit the corresponding new result type.
The parameter and result counts must match.

```dx
(fn bind-count [(k (cont/T i32/T non-null-funcref (FnRef i32/T)))]
  (cont/T (FnRef i32/T) non-null-funcref)
  (cont/bind k 41))
```

The caller of `bind-count` gets a continuation that requires a specific callback and returns a function reference with an erased signature.
The same conversion works with an empty prefix when the original continuation has only the callback parameter.
Assigning the original continuation directly still requires a matching continuation type.

When binding a fresh continuation, the supplied prefix and the expected type of the remaining continuation can specialize a generic callback together.
Here `40` determines `A`, and the remaining input type determines `B`.
The callback still receives both values when resumed.

```dx
(import std/pair)
(fn (both A B) [(x A) (y B)] (pair/T A B)
  (pair/make x y))
(fn begin-job [] (cont/T i64/T [i32/T i64/T])
  (cont/bind (cont/new (ref/values both)) 40))
(fn answer [] i32/T
  (let [x y] (cont/resume (begin-job) (i64/literal "2"))
    (+ x (i64/low-bits y))))
```

An empty prefix can use the entire expected signature.
A full prefix can determine every parameter from the supplied values.
If a type parameter remains unknown, add a continuation annotation.
