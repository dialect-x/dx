# Calling and updating table entries

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Invoke a table entry with `(table/call callbacks slot [i32/T i64/T] i64/T x y)`.
Use `[]` for zero parameters.
Boolean, numeric, vector, text and funcref types each denote one Wasm value.
For example, `(table/call callbacks slot [i32/T bool/T] bool/T n active)` calls a predicate.
The compiler checks the written signature against a typed table, including a nullable `FnRef`.
For a table of [named callbacks](../types/native.md), the table supplies the default type used by `call_indirect`.
For example, `(table/call readers 0 [] (Nullable extern/T))` uses the grouped type `Read` if the table was declared as `(table readers Read 1 :init (ref/func read))`.
The self-hosted checker locates an incorrect parameter count at the parameter list.
For equal counts it reports the first mismatched parameter or result at the call site, even when a type comes from an alias.
For `funcref` or `non-null-funcref`, each call supplies its own signature.
Place `:wasm/type Name` after the written result and before the arguments to specify the exact type for `table/call` or `table/call-values`.
For example, `(table/call slots i [i32/T] i32/T :wasm/type Step 40)` checks that `Step` has one i32 parameter and one i32 result.
On a typed table the annotation can name the element type, an ancestor or a descendant.
The written parameter and result types must match that annotation.
A call requesting a child type traps if the slot only holds a parent function.
On an erased table the ordinary parameter and result restrictions still apply.
A call traps if the chosen slot holds an ordinary function with the same signature but a different Wasm type identity.
See the [mixed table example](../../../../../tests/native-results.test.dx) for a scalar and a three-result call through the same table.
dX normalizes boolean results used in expressions.
Tail calls forward results directly, so hand-written Wasm entries must return 0 or 1 for booleans.
On an erased table a `unit/T` result denotes a Wasm function with zero results unless an explicit signature declares a single unit slot.
For example, `(table/call callbacks slot [] unit/T)` runs a host callback and produces dX unit.
The slot evaluates before the arguments.
A runtime signature mismatch, null entry or out-of-range slot traps after the arguments run.
Single-result tail calls through tables use bounded Wasm call-stack space.
In an ordinary dX function, a zero-result call supplies the dX unit value on return.
In the native zero-result entry, a tail call uses `return_call_indirect`.

Use a literal `FnRef` in the `:wasm/type` position to request the anonymous Wasm signature explicitly.
This works with `table/call` and `table/call-values` on both erased and typed function tables.
A generator can use the same dispatch expression with either table declaration.

```dx
(fn/private next [(n i32/T)] i32/T (+ n 1))

(table typed (Nullable (FnRef i32/T i32/T)) 1)
(table erased funcref 1)
(elements typed 0 [next])
(elements erased 0 [next])

(test "a literal callback selects the same native signature on typed and erased tables"
  (and
    (= (table/call typed 0 [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41) 42)
    (= (table/call erased 0 [i32/T] i32/T :wasm/type (FnRef i32/T i32/T) 41) 42)))
```

The written parameters and result must agree with the literal, including the distinction between `(FnRef [])` and `(FnRef unit/T)`.
The requested callback and any typed table element need stable runtime identities and must exclude storage that requires a checked constructor.
An alias of an anonymous callback cannot request this form of dispatch.
The call still has unknown effects and still checks the actual slot at runtime.
For example, a named open callback and an anonymous final callback have distinct Wasm identities even when the displayed parameters and results agree.

A `funcref` table can dispatch a function that receives or returns typed callbacks.
For example, a nullable callback can pass through a table entry without losing its signature.

```dx
(type/alias Step (FnRef i32/T i32/T))
(type/alias Maybe (Nullable Step))
(import/table slots "host" "slots" funcref 2)

(fn run [] i32/T
  (apply (table/call slots 0 [] Step) 41))

(fn echo [(cb Maybe)] Maybe
  (table/call slots 1 [Maybe] Maybe cb))
```

Slot 0 must return a non-null `Step`.
Slot 1 accepts and returns a nullable `Step`.
A mismatched signature traps before entering the target.
A zero-result entry may also take a callback.
The annotation `unit/T` on an erased table selects zero results, while a typed `(FnRef Step unit/T)` table uses the ordinary dX unit result.
Exception references can also pass through `table/call`, with or without `Nullable`.

A `funcref` table accepts `(table/call callbacks slot [bool/T] unit/T active)` for a zero-result entry and `(table/call-values callbacks slot [bool/T i32/T] (pair/T i32/T i64/T) active 17)` for a two-result entry.
A mismatch between `bool/T` and `i32/T` in either signature traps at the indirect call.
dX normalizes each boolean result before binding it or constructing a pair.
A native tail call through a table forwards all results directly, so a Wasm function installed directly into that table must return 0 or 1 for each boolean field.

Use `(table/call-values callbacks slot [i32/T] (pair/T i32/T i64/T) n)` with `std/pair` to call a table entry that returns two native Wasm values.
Additional results use the same right-nested layout as `import/values`.
The standalone compiler binds the native results without allocating a pair when the pattern covers every slot, as in `[first second]` or `[first [_ last]]`.
A pattern such as `[first rest]` on three results keeps the last two as a pair.
Ignoring every slot still executes the call and propagates traps.
dX evaluates the table index before the arguments and reads the entry after them.
An argument that replaces the entry therefore changes which function runs.
A tail call in the corresponding native `export/values` entry forwards all results directly with `return_call_indirect`.
The order and types in the pair annotation must match the Wasm results.

Use `(table/copy dst src dst-offset src-offset count)` to copy entries between tables or within one table.
The three i32 values are unsigned, and overlapping ranges preserve the original source entries.
A range past either table’s end traps before any write.
A zero count permits an offset at the end.

Declare a signature-specific table with `(table callbacks (FnRef i32/T i32/T) 2 :init (ref/func handler))`.
A type alias works in the same position.
`(apply (table/get callbacks slot) x)` calls the selected function using the table’s signature.
An explicit `(table/call callbacks slot [i32/T] i32/T x)` must match that signature, including the distinction between `bool/T` and `i32/T`.
Imports can declare the same element type.

With `F` defined as `(FnRef i32/T i32/T)`, `(table slots (Nullable F) 3)` creates three null slots.
Install a callback with `(table/set slots 0 (ref/func inc))` and clear it with `(table/set slots 0 (ref/null F))`.
Match the result of `table/get` to handle an empty slot.
A direct `table/call` checks the declared signature and traps on a null entry.
Active and typed passive element segments accept function names and `(ref/null F)`.
Copying from a matching non-null table to a nullable one is valid.
A mutable table import must match both signature and nullability.

Active element segments default to the target table’s element type.
To preserve a more specific type, put it between the offset and the list of entries.
Each entry must fit the segment type and that type must fit the table even when the segment is empty.

```dx
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(fn/type Increment (FnRef i32/T i32/T) :wasm/parent Step)

(fn/private inc [(x i32/T)] i32/T :wasm/type Increment
  (+ x 1))

(table steps (Nullable Step) 2)
(elements steps 0 Increment [inc])

(test "an active child segment populates a parent table"
  (= (table/call steps 0 [i32/T] i32/T :wasm/type Step 41) 42))
```

Declare a typed passive segment with `(passive-elements initial (FnRef i32/T i32/T) [handler])` and load it with `table/init`.
Each named function must match.
A typed segment or table can supply entries to a table of the same type, a declared ancestor or a general function reference type.
A general source cannot supply entries to a signature-specific destination, even for a zero-length transfer.
For example, a source of type `funcref` might contain a function with a different signature.
The compiler points to the source table or segment and reports the destination’s required element type alongside the source type.
The same check applies when creating or initializing an array from an element segment.

Use `(table slots non-null-funcref 2 :init (ref/func handler))` for a table whose entries always hold functions.
A local table requires a non-null initializer even at size zero.
An immutable imported `non-null-funcref` global can supply the initializer.
A module can also import or export the table itself.

Reading a non-null table yields `non-null-funcref`.
Set, fill and grow require non-null values.
Use `(ref/require-non-null value)` to check a nullable `funcref` at runtime.
Copying into a non-null table requires a non-null source table.
An active or passive element segment used to initialize a non-null table must supply non-null references.
Copying from a non-null table into a nullable table is allowed.
