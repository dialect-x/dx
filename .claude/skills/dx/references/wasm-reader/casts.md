# Reference conversions, tests and casts

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The reader preserves [explicit reference conversions](../wasm-interop/references.md#converting-host-references) in function bodies and constant expressions.
Check the input heap before applying each conversion and the destination type after the last one.
When a constructor has conversions in its fields, only conversions after the final constructor change the result heap.
For example, an array can store `any.convert_extern` of a host object and then cross the host boundary itself through `extern.convert_any`.
The [initializer checks](../../../../../tests/gc-recovery.mjs) use an independent Wasm consumer to cast the returned objects and inspect their contents.
Copying the same passive segment twice must preserve the identity of its converted entries.
Global initializers can read earlier immutable globals.
Table defaults can only read immutable imports while element segments can also read immutable local globals.
For active segments, check conversions against the segment’s declared type before widening to the table slot.

The reader maps Wasm `(ref extern)` to `extern/T` and `externref` to `(Nullable extern/T)`.
It preserves nullability in function imports and exports, locals, globals, struct fields and array elements.
The self-hosted reader preserves `nullexternref` as `(Nullable noextern/T)` and `(ref noextern)` as `noextern/T`, including in tables.
A nullable external global initialized with `ref.null noextern` can widen that null to `(Nullable extern/T)`.
The `none` heap belongs to a different hierarchy and cannot initialize this global.
See [opaque host references](../wasm-interop/references.md#opaque-host-references) for the host contract.

The self-hosted reader preserves [`nullexnref`](../types/nullable.md#null-only-exception-references) as `(Nullable noexn/T)` and `(ref noexn)` as `noexn/T`.
A null-only table can supply entries to a nullable exception table.
The reverse transfer fails static checking.

To test exception references, keep them inside Wasm.
Catch a tagged payload with `catch_all_ref`, pass the exception through the recovered function, rethrow it and check the original tag and payload.
See the `wasm-interface` tests.

A `return_call_ref` can send a reference result to a wider caller.
Recovery widens the reference without adding a runtime cast after the call.
A known function can become a direct `return_call` and a dynamic callback keeps `return_call_ref`.
A known null still has to satisfy the caller’s result type even though execution will trap.

With multiple results, each slot must fit the corresponding slot in the caller.
The reader expresses a widening as a destructuring binding and an ordered pair construction.
The native emitter forwards the original results when the bindings stay in order and all conversions are static.
This also works for `return_call` and `return_call_indirect`.

The following module widens the second result from `eqref` to `anyref`.
Changing the caller’s first result from i32 to i64 makes the call invalid.

```dx
(import std/wasm)

(test "multi-value tail calls check every result slot"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 11 2 96 0 2 127 109 96 0 2 127 110
    3 3 2 0 1
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 17 2 8 0 65 1 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 19 126)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

The following module calls a function returning `eqref` from a function returning `anyref`.
Changing `ref.func` to `ref.null` preserves the static result check.
Changing the caller to return `externref` then makes the call invalid.

```dx
(import std/wasm)

(test "tail callback widening checks the result even for a known null"
  (let data (byte-array/literal
    0 97 115 109 1 0 0 0
    1 9 2 96 0 1 109 96 0 1 110
    3 3 2 0 1
    7 7 1 3 114 117 110 0 1
    9 5 1 3 0 1 0
    10 15 2 6 0 65 12 251 28 11 6 0 210 0 21 0 11)
    (and
      (match (wasm/declaration data "run") ((Ok _) true) (_ false))
      (do
        (byte-array/set data 52 208)
        (match (wasm/declaration data "run") ((Ok _) true) (_ false)))
      (do
        (byte-array/set data 18 111)
        (match (wasm/declaration data "run")
          ((Err (Expression (UnsupportedSignature))) true)
          (_ false))))))
```

When extending recovery, check each parameter and result position against a separate provider.
Include a mismatch with equal arity, a typed null and an invalid subtype with the same result but a different parameter width.
Confirm the original fails validation and recovery rejects the signature even when the callee would trap.

The decoded instruction `(RefNull heap)` carries a `wasm/HeapType`.
Match `(TypeIndex i)` for an indexed heap, or a case such as `(Eq)` for an abstract heap.
`(RefFunc i)` carries the original unsigned function index as i32.
The operand-free instructions are `(RefIsNull)`, `(RefEq)` and `(RefAsNonNull)`.

In a `wasm/body-instructions` result, match `(RefTest target)`, `(RefCast target)` or `(RefCastDescEq target)` and read `(get target nullable)` and `(get target heap)`.
The heap can be abstract, `(TypeIndex index)`, or `(Exact index)`.
Index resolution belongs to module validation.
The body reader decodes the immediate within the supplied body span.

Select an exported reference global by name just as you would a function.
The reader supports abstract `eq`, `i31`, `struct`, `array`, `extern` and `exn` globals.
It keeps the declared heap type, nullability and mutability even when the initializer is more specific.
For example, a nullable equality reference initialized with a non-null i31 still exports as `(Nullable eq/T)`.
A re-exported mutable import shares its cell with the provider.
A locally declared mutable global gets a fresh cell in each instance.

A global of Wasm type `(ref eq)` initialized with `ref.i31` recovers as an `eq/T` global whose initializer widens the packed value with `eq/of-ref`.
The reader also handles an i31 global and either nullable declaration.
It decodes the i32 initializer up to the packing instruction and retains immutable import dependencies.
Reading a mutable global captures its value at that instruction, so a later write cannot change the saved reference.
[Executable reference-global tests](../../../../../tests/gc-recovery.mjs)

A reference global can also read an earlier immutable global in its initializer.
Declaration recovery emits the dependencies in order, including the original import, and preserves each global’s declared type and nullability.
For example, an immutable imported struct can initialize a mutable nullable equality reference.
Both initially refer to the same object.
A later write replaces only the mutable global’s value.
Nullable globals can also start with `ref.null` of a concrete struct or array type in the declared hierarchy.

For runtime `any/T`, `none/T`, `eq/T`, `i31/T`, `structref` and `arrayref`, the reader reconstructs standalone reference tests and casts with either nullability.
Tests produce Wasm’s integer 0 or 1.
Casts preserve identity and execute at their original instruction even if the result is dropped.
A recovered `ref.eq` widens the operands to a common equality-reference type before comparing them.

For `ref.test`, `ref.cast`, `br_on_cast` and `br_on_cast_fail`, a concrete record or array operand can already prove membership in a nominal target.
Check the canonical parent chain before testing just the abstract heap and widening the original operand.
A branch can name equivalent declarations with different indices on either side, including the heap of a typed null.
Resolve both record or array indices and compare their canonical positions within the recursion group.
Preserve non-null assertions on the successful path.
The failed path of either branch has the declared source heap even when the operand is narrower.
It excludes null if the target accepts null.

When membership is unknown, a group of records and declared arrays with [checked immutable storage](aggregates.md) can use `:wasm/structural`.
The reader checks every member and every group that supplies a parent before marking the complete set of declarations.
Preserve member order, packed widths, finality and each parent even when consecutive members have identical layouts.
A record field can reference `immutable-byte-array/T` or `immutable-u16-array/T`.
Any other reference slot, mutable slot or function type in these groups rules out this layout.
A layout check alone does not make a declaration eligible for an imported function or a multiple result signature.
The [upcast](../../../../../tests/wasm/cli-null-recovery/upcast.wast) and [downcast](../../../../../tests/wasm/cli-null-recovery/downcast.wast) checks cover single evaluation, identity and both null paths.
The [branch fixtures](../../../../../tests/wasm/cli-null-recovery/branches.sh) also exercise unsupported downcasts.
[Packed record and array tests](../../../../../tests/gc-recovery.mjs) exchange values between original, rebuilt and twice recovered modules.

The decoded `ArrayLen` instruction recovers as `array/length`, checking a nullable operand for null before reading its length.
[Executable cases](../../../../../tests/gc-recovery.mjs)

On a known null, `ref.is_null` recovers as `1`.
On a known non-null reference it recovers as `0` after evaluating the expression that produced the reference.
For example, a preceding `ref.as_non_null` can still trap.
A `drop` above a live reference retains its type and any traps from evaluating the discarded operand.
For `ref.test`, source and target must resolve within the same supported heap hierarchy.
The result is `1` for a nullable target and `0` for a non-null target.
A nullable `ref.cast` retypes a known null.
A non-null cast recovers a trapping cast expression.
A comparison of two known null equality references also recovers as `1`.
Indexed and exact heap types must resolve to an array or struct.
The stack tracks each null’s heap type across intervening integer computations and calls.
Applying `ref.as_non_null` to that value recovers an explicit null assertion, preserving the Wasm trap and earlier effects.
Reference values cannot supply an i32 result, local, branch argument or arithmetic operand.
