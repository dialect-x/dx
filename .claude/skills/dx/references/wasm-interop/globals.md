# Module globals and startup

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use `(global/private limit i32/T 40)` or `(global/private (mut count) i32/T 0)` for [namespace-local state](../../../../../docs/spec/globals.md#private-globals).
Only the declaring namespace can read, write or explicitly export the cell.

Global initializers are constant expressions.
Use [`compile`](../../../../../docs/spec/compile.md#global-initializers) to compute an `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T` or `text/T` constant during the build.
Put required startup effects in a function named by `start`.
Commands retain global imports, exported globals, globals read or written by live code and globals used by active segment offsets.
An initializer keeps the immutable globals it still reads after constant folding.
Unused local globals disappear along with their text data and initialization instructions.
A retained callback global keeps its function and any required host adapter.
A cycle between a callback and a global disappears if nothing reachable uses either one.
Direct calls alone do not retain a callback adapter requested by an unreachable function.
Libraries retain all declared globals.

Use `global/get` to read an earlier immutable global in the same namespace or an immutable global from a direct import.
For example, after `(import config :as c)`, write `(global limit i32/T (+ (global/get c/base) 1))`.
The compiler emits the dependency first even if its definition appears later in an inline namespace.
Imports may be cyclic, but global initializers must have an acyclic dependency order.

A global can store a [concrete record or array](reference-tables.md#concrete-record-and-array-tables).
A record initializer may use `new` with constant fields, including nested records and reads of earlier immutable globals.
Boolean fields and array elements can read earlier immutable globals initialized with a boolean literal, a build-time boolean or a chain of copies of either.
The compiler folds these reads into the initializer.
A boolean from a host import can require normalization even after copying it into an immutable local global.
Read it in a function such as the [startup function](#module-startup) when filling a record or array.
Wasm allocates the record once per module instance.
Copying the reference into a second global preserves identity.

```dx
(struct Counter [(mut value i32/T) (step i32/T)])
(global root Counter (new Counter {step 2 value 40}))
(global alias Counter (global/get root))

(fn run [] i32/T
  (let counter (global/get root)
    (do
      (set counter value (+ (get counter value) (get counter step)))
      (get (global/get alias) value))))
```

Successive calls return 42 and 44.
A fresh instance starts again at 42.

An immutable global keeps the same reference even when the record has mutable fields.
Use `as` to expose a second view through a declared ancestor.
The ancestor can use different field names.

```dx
(struct Count [(mut value i32/T)] :wasm/open)
(struct Batch [(mut total i32/T) (size i32/T)] :wasm/parent Count)

(global batch Batch (new Batch 40 2))
(global count (Nullable Count) (as (Nullable Count) (global/get batch)))

(test "a parent global shares the child record"
  (let/* [
    (parent (ref/require-non-null (global/get count)))
    (child (global/get batch))]
    (do
      (set parent value (+ 40 (get child size)))
      (= (get child total) 42))))
```

Use `array/literal`, `array/repeat` or `array/new-default` to allocate an array in a global initializer.
The values and length must be constant expressions.
The same rules apply to immutable arrays and packed byte and 16-bit arrays where the operation exists.
A global literal accepts up to 10,000 elements, including zero.
Larger literals require runtime initialization.

```dx
(global values (array/T i32/T) (array/literal i32/T 40))
(global rows (array/T (array/T i32/T)) (array/repeat (global/get values) 2))

(fn run [] i32/T
  (let rows (global/get rows)
    (do
      (array/set (array/get rows 0) 0 42)
      (array/get (array/get rows 1) 0))))
```

The result is 42 because both rows refer to the same array.
Use distinct nested literals when each row needs its own storage.

Start a nullable global with a typed null or read an earlier immutable global.
An imported immutable global can also supply a table default.
Mutating a field changes the shared object, while replacing a global leaves other references intact.

```dx
(struct Cell [(mut value i32/T)])
(global (mut current) (Nullable Cell) (ref/null Cell))

(fn run [] i32/T
  (do
    (global/set current (ref/nullable (new Cell 7)))
    (let saved (ref/require-non-null (global/get current))
      (do
        (global/set current (ref/null Cell))
        (set saved value 42)
        (get saved value)))))
```

The function returns 42 and leaves the global empty.
Use `(as structref (global/get seed))` for a non-null record or `(as arrayref (global/get items))` for a non-null array.
These widenings need no runtime instruction.
A nullable input requires a nullable destination.

Widen a constant reference with `eq/of-ref` in a global initializer.
For example, `(global (mut state) eq/T (eq/of-ref (i31/from-i32 0)))` starts with zero and can later hold a struct or array.
Widening an absent value retains nullability, as in `(global absent (Nullable eq/T) (eq/of-ref (ref/null i31/T)))`.
An earlier immutable global can supply the operand through `global/get`.

An i31 global may use `i31/from-i32` on a literal, supported i32 constant arithmetic, or a read from an earlier immutable i32 global.
Use `(ref/null i31/T)` for absence and `ref/nullable` for a present value in a `(Nullable i31/T)` global.
A mutable global can subsequently switch between those values with `global/set`.

The standalone compiler accepts `bool/T` globals initialized from `true`, `false` or an immutable boolean global.
For example, this flag records whether a command has run in the current instance.

```dx
(global (mut started) bool/T false)

; Reports whether main has run in this instance.
(fn has-started [] bool/T (global/get started))

; Marks this instance as started.
(fn main [] unit/T (global/set started true))
```

At the Wasm boundary a boolean global is an i32 cell.
A host can supply any i32, including through a mutable import or export.
A function reading the cell interprets zero as false and every other value as true.
Reads leave the cell unchanged and dX writes store zero or one.
An initializer copying an immutable host cell preserves its raw bits, so the host can observe those bits in an exported copy.
Within dX, a boolean global and an integer global have distinct types.

An i32 initializer accepts nested binary `+`, `-` and `*`.
For example, `(global limit i32/T (+ (* (global/get pages) 16) 4))` computes a fresh value for each instance.
Use signed i32 literals or immutable i32 globals.
Each operation wraps to 32 bits.

An i64 global initializer accepts `i64/+`, `i64/-` and `i64/*` over exact `i64/literal` values and immutable i64 globals.
For example, `(global next i64/T (i64/+ (global/get seed) (i64/literal "1")))` wraps to the minimum signed i64 when the instance supplies the maximum signed seed.

Use `(global copy f64/T (global/get seed))` to initialize a distinct global from the current instance’s `seed`.
The source must be immutable and match the destination type or support implicit widening.
Imported sources are in scope before local definitions.
Local sources become visible after their own initializer.
This works for i32, i64, f32, f64 and funcref and for booleans in the standalone compiler.
A mutable source produces `MutableGlobalInitializer` with the source name.

A `funcref` global accepts `(ref/null-func)` or `(ref/func name)` as its initializer.
For a [null-only callback](../types/nullable.md#null-only-function-references), use `(global absent (Nullable nofunc/T) (ref/null nofunc/T))`.
The wider `(ref/null-func)` has static type `funcref` and cannot initialize that narrower slot.
For example, `(global (mut handler) funcref (ref/func handle))` stores the current instance’s function.
Export it with `(export "handler" (global handler))`, then import it in a client with `(import/global (mut callback) "env" "handler" funcref)`.
Writing `(global/set callback (ref/null-func))` clears the same cell in both instances.
Access its current function or null from JavaScript via `.value`.

An immutable global can hold an [exact record or array](references.md), including a nullable one.
Use the exact type on both an import and its local copy.

```dx
(struct Row [(n i32/T)] :wasm/open :wasm/structural)
(type/alias Strict (:wasm/exact Row))

(import/global shared "env" "shared" Strict)
(global copy Strict (global/get shared))
(global saved Strict (as Strict (new Row 42)))
(global absent (Nullable Strict) (ref/null Strict))

(fn read [] Strict (global/get copy))
```

Both `shared` and `copy` refer to the same object.
Reading either global preserves its exact type.
An ordinary provider or a provider of a proper subtype fails to link even if its current value has the expected fields.
After widening to an ordinary global, copying the value back into an exact global is invalid.
An exact global cannot be reassigned.
The referenced record or array still permits updates to mutable fields or elements.

Append `:wasm/exact` to an immutable non-null `FnRef` global to retain the exact dynamic function type across a module boundary.
For example, `(import/global shared "env" "shared" Step :wasm/exact)` requires a global with the exact named function type `Step`.
Copy it with `(global saved Step (global/get shared) :wasm/exact)` or use `(global saved Step (ref/func step) :wasm/exact)` with a local function or [exact function import](imports.md) of type `Step`.
For a native result list, use `ref/values` with the matching `FnRef` signature.
An ordinary import, an ordinary global and a function of a proper subtype cannot initialize this exact global, even through `as`.
A read with `global/get` has the ordinary dX callback type.
This marker does not narrow the type of other references.

Declare an immutable i32 global with `(global limit i32/T 42)` or a mutable one with `(global (mut count) i32/T 0)`.
Read either with `(global/get name)`.
A write such as `(global/set count (+ (global/get count) 1))` evaluates the right-hand side once, stores the i32 result and returns dX unit.
Each instance allocates its own locally defined globals and can write them during startup.
A trap during right-hand-side evaluation leaves that store unexecuted.

Use `(import/global limit "env" "limit" i32/T)` to read an external constant.
Use `(import/global (mut count) "state" "count" i32/T)` to read and write the provider's cell.
A client can re-export either binding with the usual global export form.
Module and field labels accept Unicode.
The compiler assigns global imports indices before local globals and retains unused imports.
A local initializer can read an immutable import even when the import appears later in the file.

For an i64 global, initialize it with the exact literal form, for example `(global (mut count) i64/T (i64/literal "9007199254740993"))`.
Increment it with `(global/set count (i64/+ (global/get count) (i64/literal "1")))`.
Use `i64/T` in the corresponding import.
A JavaScript host reads the exported cell’s value as a BigInt.

For floating-point globals, use a matching literal initializer.
For example, `(global (mut gain) f32/T (f32/literal "0.1"))` rounds the decimal text directly to f32.
A declaration such as `(global baseline f64/T (f64/literal -0))` preserves binary64 negative zero.
Use `(import/global (mut gain) "audio" "gain" f32/T)` to share the first cell.
For exact IEEE bits, a global initializer accepts `(f32/from-bits word)` or `(f64/from-bits high low)` with signed i32 literals.
These forms preserve signaling NaNs and their payloads.
A complete type ascription can wrap the initializer or a literal word.
For example, `(as f32/T (f32/from-bits (as i32/T 2139095041)))` preserves the same bits as `(f32/from-bits 2139095041)`.
The word must still be a literal.

A private alias can annotate a global initializer or an active segment offset in its own namespace.
For example, after `(type/alias/private Index i32/T)`, write `(data heap (as Index 4) [42])` for a Wasm32 memory.
The offset type must match the target even if the address fits both widths.

Function bodies can refer to globals declared later.
Each package declares globals under local names.
After `(import app/state :as s)`, read its counter with `(global/get s/count)`, write it with `(global/set s/count 1)` and expose it with `(export "count" (global s/count))`.
Immutable reads in initializers and active segment offsets use the same lookup.
The rule also covers globals introduced by `import/global`.
Use `(export "count" (global count))` to expose a `WebAssembly.Global` to the host.
Multiple labels can expose the same cell.
An export preserves its mutability and can satisfy a matching global import in another Wasm module.
Explicit global labels must be unique among all Wasm exports.
The compiler places user globals before its text-literal globals.

## Module startup

`(start initialize)` runs a monomorphic zero-argument dX function returning `unit/T` once per Wasm instance.
The target can be a public function or a private helper in the declaring file.
Reachable modules may collectively declare one start function.
Initialization materializes text literals first, then calls the target.
A zero-argument host import returning unit can also serve as the start function.
A startup trap prevents instantiation.
