# Element segments and known function calls

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Use `wasm/defined-tables` to read the reference type, limits and optional initializer of each locally defined table.
Count table imports before converting an exported table index to a local index.
An explicit initializer such as `ref.func` includes the terminating `End`.
An implicit default yields `None`.
Active element segments and the start function can overwrite initial slots.
The [function identity verifier](../../../../../verify/function-identity.dx) rules out both before comparing a slot with a returned function and its exported aliases.

Use `wasm/element-segments` to read the active, passive and declarative segments in binary order.
Match the `items` field on `(Functions indices)` for compact entries or `(Expressions sequences)` for instruction lists.
An `(Active table offset)` mode carries its offset instruction list.
Each expression includes its terminating `End`.
The reader reports unsupported opcodes at their byte offsets.

For `ref.func` followed by `ref.is_null`, recovery checks the function index against the imports and definitions, then checks for declaration evidence in function exports, element entries, global initializers or explicit table initializers.
The result is zero.
Function references can survive intervening calls, be dropped, or pass through `ref.as_non_null`.
In a global or explicit table initializer, the scanner records each decoded `ref.func` operand, including one used to construct a struct or array.
A matching signature alone leaves the function undeclared.

Match `(CallRef opcode-offset type-index)` and `(ReturnCallRef opcode-offset type-index)` for typed reference calls.
The immediate names a function type.
The top operand supplies the callee, with the arguments beneath it.
For a known `ref.func`, declaration recovery resolves the function and emits a direct ordinary or tail call with the original frequency hint.
For a typed null it preserves argument effects before the null trap.
A known function or typed null can use a declared subtype with wider reference parameters and narrower reference results.
Each argument must fit the parent’s declared parameter before recovery widens it for the child.
The reader checks each declared edge and keeps the parent’s result types on the operand stack after `call_ref`.
For `return_call_ref`, the caller must accept the parent’s declared results even when the child returns something more specific.
Compatible signatures alone do not establish a subtype relationship.

The child below accepts `anyref`, but the call through its parent requires `eqref`.
Changing the enclosing function’s input to `anyref` leaves the child able to accept it and makes the call through the parent invalid.

```dx
(import std/wasm)

(test "a wider child parameter does not relax the parent call"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 21 3 80 0 96 1 109 1 127 79 1 0 96 1 110 1 127 96 1 109 1 127
    3 3 2 1 2
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 16 2 5 0 32 0 209 11 8 0 32 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 28 110)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedOperandType 2))) true)
          (_ false))))))
```

Here the child returns `eqref` and the call uses its parent’s `anyref` result.
Changing only the enclosing function’s result to `eqref` makes the tail call invalid.

```dx
(import std/wasm)

(test "a known child cannot narrow the parent call result"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 18 3 80 0 96 0 1 110 79 1 0 96 0 1 109 96 0 1 110
    3 3 2 1 2
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 15 2 6 0 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 27 109)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

Calls to a known function can return multiple values in declaration order.
A tail call must supply the enclosing result count and each slot must fit its destination in order.
The same check applies when a table’s declared callback type guarantees a trap.

A `funcref` global can start at `(ref/null-func)`, a named function or an earlier immutable function global.
A `non-null-funcref` global rejects nullable seeds.
Recovery preserves the declared type even when the initial value has a more specific signature.
Multiple export labels for a mutable global share writes.
A new global initialized with `global.get` copies the value into its own storage.

Active and passive function element segments can read immutable local or imported globals.
When selecting a table alone, verify that its active segment brings in the seed and the function behind it.
Use `tests/run-wasm.sh gc-recovery global-recovery cli-recovery-input` for table entries, global exports and partial selection errors.

Selecting a typed or erased function global by export name retains its initializer, including earlier immutable globals and any function named by `ref.func`.
A re-exported import retains the host callback.
An imported or locally defined global can hold a callback whose signature references an earlier standalone record.
For example, selecting a cell of type `(Nullable (FnRef Point i32/T))` retains the declaration of `Point` even when the initializer is a typed null.
The [callback tests](../../../../../tests/wasm/callback-subtype-recovery/record-global.sh) link the selected cell to an independent client that replaces the function and calls it with a freshly constructed record.
Equivalent function indices can share the cell when they refer to the same record type.
A different field width makes the signatures incompatible.
Test selection separately from whole-module recovery.
Keeping every function can hide a missing dependency when only one global is selected.

The reader can inline a known function or typed null from an immutable global with a final root signature.
For an open or derived function type, recovery retains the global and reads its declared type with `global/get`.
A child function can initialize a parent global or replace the value of a mutable parent cell.
The reader emits `as` to widen the initializer or assignment and preserves the parent signature at the call site.
Calling the parent as a child is invalid even when the initializer happens to be that child.
An abstract `funcref` cannot satisfy a typed call.

Repeated reads of a named callback share the recovered function declaration.
For an imported immutable callback global, recovery emits `import/global` with the original nullability and calls its instance-specific value with `apply`.
Imported callbacks follow the signature rules above.
`ref.is_null` reads the runtime value, and `ref.as_non_null` on a nullable callback checks it at the original instruction.
For a mutable imported cell, recovery binds each read before subsequent host calls so a callback already on the stack retains its identity.
A recovered `global.set` can install a named callback, copy another cell’s current value or clear a nullable cell with a typed null.
The destination checks the source’s declared signature and nullability.
A write completed before a trap remains visible to the host.
A locally defined mutable cell initialized by `ref.func` or `ref.null` has independent storage in each rebuilt instance.
A cell can also copy an earlier immutable typed callback global at initialization.
Recovery emits the chain of initializers and the original host import in dependency order.
