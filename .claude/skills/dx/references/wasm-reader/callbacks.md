# References, callbacks and signature limits

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

The self-hosted reader preserves [`nullfuncref`](../types/nullable.md#null-only-function-references) as `(Nullable nofunc/T)` and `(ref nofunc)` as `nofunc/T`.
An immutable null-only global can initialize a typed nullable callback or an erased nullable function reference.
Calls through a null-only table or reference trap.

Wasm `funcref` and `(ref func)` correspond to dX `funcref` and `non-null-funcref`.
The reader preserves the declared type at assignment and selection.
For example, `(as funcref p0)` can erase the signature of a typed function.
The value keeps its identity when sent through a local, a table or a return value.
A nullable local starts at `(ref/null-func)`.
A non-null local requires definite initialization.
A branch that needs a mutable cell stores it in a `funcref` cell.

For an imported function with zero or multiple Wasm results, a recovered `ref.func` uses `ref/values`.
This keeps the function's identity and native signature in a typed table or after erasure.
A dX `ref/func` reference to a plain zero-result import uses an adapter with one `unit/T` slot.

An erased value supports `ref.is_null`, `ref.as_non_null` and null branches.
A non-null check retains the erased type.
Reject `call_ref` on such a value even if the last write stored a known function.
Use typed callbacks for a known signature.

For an erased function target, the reader writes `funcref` for `(ref null func)` and `non-null-funcref` for `(ref func)`.
The [cast tests](../../../../../tests/wasm/callback-entry-recovery/cast.wast) check that the operand runs once and a failing cast traps before the next host call.

For a runtime function reference and a supported indexed function target, recover `ref.test` as `ref/test` and `ref.cast` as `ref/cast`.
The checked result can be called with `call_ref` or `return_call_ref`.
A nullable cast preserves null.
A failed cast traps at its original position, even when its result is dropped.
A test returns zero for an incompatible signature.
Function and equality references cannot cross heap hierarchies.

For `br_on_cast` or `br_on_cast_fail` with an erased function as the declared source, the operand can be an erased reference, a typed callback, a null-only function reference or a `ref.func` instruction.
The reader evaluates it once.
The matching path receives the checked callback.
The other path uses the declared function type and excludes null when the target accepts null.
For example, a failed cast from `funcref` to a nullable callback leaves `non-null-funcref` even if the operand had a known signature.
Separate type indices can describe the same callback, so compare full signatures when checking the branch label.
Earlier label arguments take their declared types on both paths.
If the label widens a typed callback to `funcref`, a later `call_ref` on the fallthrough path needs an explicit cast.
In each entered scope, skipped cast branches still check the declared heaps and label type.
An incompatible fallthrough result at an immediate `return` or `end` reports the position of that instruction, skipping any intervening `nop` instructions.

A dynamic callback can mix i32, i64, f32, f64, v128, eq, i31, struct, array, exception, external reference and erased function parameters and return zero, one or multiple values from those types.
Each reference retains its own nullability.
A non-null struct argument can widen to a nullable eq parameter.
Signature matching still checks the exact heap type and nullability at each position.
Its type must be a final root in a singleton or supported callback group.
For example, a nullable callback with Wasm signature `(param i64 i32) (result i64)` becomes `(Nullable (FnRef i64/T i32/T i64/T))`.
A function returning only an i64 with no parameters has type `(FnRef i64/T)`.
A parameter or the result can also be a typed callback with zero or one result.

For local function signatures and `call_ref` or `return_call_ref`, callback parameters and results can reference an earlier concrete record or mutable array.
The aggregate can occupy a singleton group or belong to an earlier strongly connected group of records and arrays.
The entire group must precede the callback even if only one member appears in its signature.
A record can inherit from an earlier member of its group.
Records and arrays may be open.
A record grouped with its own visitor can also appear in a separate callback with a different signature.
For example, a record with a field of type `(FnRef Node i32/T)` can pass through a callback of type `(FnRef Node Node)`.
For example, a function taking a callback of type `(FnRef Point i32/T)` and a `Point` shares one record declaration between both parameters.
The reader also follows these references through nested callbacks.
Types used only by callback locals remain private.
Ordinary arrays can appear inside imported callback signatures, while records nested in those callbacks still require package identity.
See the [concrete callback tests](../../../../../tests/gc-recovery.mjs) for cross-module calls and nullable results.

The reader follows chains of up to 16 signatures, counting callbacks and continuations together.
For example, a function taking a nullable step and returning the same nullable step has this type.

```dx
(FnRef (Nullable (FnRef i64/T i32/T i64/T)) (Nullable (FnRef i64/T i32/T i64/T)))
```

An outer callback can take a relay that accepts and returns a nullable step.
The outer callback, relay and step use three levels.

```dx
(FnRef (FnRef (Nullable (FnRef i64/T i32/T i64/T)) i32/T (Nullable (FnRef i64/T i32/T i64/T))) i32/T)
```

Run `tests/run-wasm.sh callback-recovery` for [nested parameters, results and null traps](../../../../../tests/wasm/callback-entry-recovery/nested.sh).
Add `continuation-link-recovery` for [mixed signatures across modules](../../../../../tests/wasm/continuation-link-recovery/run.sh).

`SignatureScope` controls type lookup.
Direct declarations can introduce records and array aliases in the enclosing module.
Callbacks at module scope can use standalone function types with or without parents, [groups of function types](groups.md), [recursive function and continuation groups](recursive-callbacks.md) or [callbacks in recursive records](recursive-callbacks.md#records-with-recursive-callbacks).
Ordinary callback slots can refer to earlier singleton functions, continuations and supported groups of records or arrays.
Records and standalone continuation roots may be non-final among those dependencies.
A recursive callback can also refer directly to its own record.
A function underlying a singleton continuation must precede the continuation.
Within a recursive pair either member can come first.
A continuation and its underlying function occupy one level together.
Each standalone continuation parent adds one level of nesting.
Repeated uses of a named continuation still count against the enclosing signature’s expansion limit.
At level 16, scalar and supported abstract reference slots still work.

To bound the size of the inline types it emits, the reader allows 4,096 units of expansion per enclosing signature.
Each nested function costs one unit plus one per parameter and result.
A [record or array grouped with functions](groups.md#functions-with-records-and-arrays) costs one unit plus one per field or element slot.
An earlier callback used as a field or array element also counts its signature expansion at the nested depth.
A parameter or result that refers to another signature also incurs the cost of expanding that signature.
Repeated uses count separately even when the binary shares one type index.
For example, eight callbacks with 511 parameters and no results use exactly 4,096 units.
The enclosing function's own slots do not count toward this limit.
A recursive callback field starts at level one and pays for its signature and each slot.
A reference back to the record ends that branch of the expansion.
Exceeding the depth limit in an exported function signature produces `CallbackDepthLimit 16`.
Exhausting the shared size allowance produces `CallbackSizeLimit 4096`.
Both errors identify the limit in the output of `dx recover`.
These limits apply only to binary recovery.
Handwritten dX can use deeper types.

When checking an inner signature, vary just one parameter width, result type or nullability.
Also test structurally equivalent signatures at different indices.
Use an independent provider and check the returned function by identity before invoking it.
