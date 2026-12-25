# Recursive functions, callbacks and continuations

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

A recursion group can contain functions and continuations.
Each continuation names a function in the same group.
That function can take or return the continuation but does not have to mention it.
Several continuations can share a callback.
A member can extend an earlier open sibling of the same kind.
A child continuation’s callback must be the parent’s callback or one of its declared subtypes.
Function parameters vary contravariantly and results vary covariantly.
The reader checks the full parent chain against the nesting limit.
The [reader](../../../../../std/wasm.dx) retains every position in `wasm/rec` and preserves each member’s `:wasm/open` flag independently.
Even a function that no instruction uses contributes to the group’s identity at a module boundary.
For example, a continuation can precede its callback.

```dx
(cont/type/private Job Step :wasm/open)
(fn/type/private Step (FnRef (Nullable Job) i32/T))
(wasm/rec [Job Step])

(fn/private step [(next (Nullable Job))] i32/T :wasm/type Step
  (match next (null 42) ((non-null job) (cont/resume job (ref/null Job)))))

; Runs the recovered callback through its declared continuation.
(fn answer [] i32/T
  (let job (as Job (cont/new (ref/func step)))
    (cont/resume job (ref/null Job))))
```

A function implementing the grouped callback uses `:wasm/type Step`.
An otherwise identical function outside the group has a different Wasm type.
The [continuation tests](../../../../../tests/wasm/continuation-bind-recovery/recursive.wat) call both signatures through one table and check that the mismatched call traps.
Equivalent copies of a complete group reuse the same declarations in order.
Each use of the group charges a shared callback signature once against the expansion limit.
A continuation costs an additional unit when no parameter or result in the group names it.
A slot that names the continuation already covers that cost.
The [declaration tests](../../../../../tests/standalone/wasm.test.dx) distinguish two callbacks that return the same continuation when only one has the required parent.
A reference back to a member on the current path ends that branch of the expansion.

## Records with recursive callbacks

A record and its callback can appear in either order in a two-member Wasm recursion group.
For a leading callback or one whose signature does not refer back to the record, the reader emits a [named native callback](../types/native.md) and preserves binary order with `wasm/rec`.
The record may have no field referencing the named callback.
Both members still contribute to the group’s identity, including the callback signature and position.
A callback global can use the corresponding slot of an equivalent group.
Swapping the members or omitting the record produces a distinct type at link time and at an indirect call.
An ordinary signature outside the group stays separate even when its parameters and results match.
Local definitions and [host imports](../wasm-interop/imports.md) using that signature get a `:wasm/type` annotation.
The reader checks each imported parameter and result for package identity before retaining the callback group.
Selecting only the function still retains the entire group.
The [linking tests](../../../../../tests/wasm/cli-callback-recovery/order.sh) invoke a recovered function through a record field and check that a client requiring the grouped type rejects the ordinary function.
For zero or multiple results, recovery emits `ref/values` for the named function and `export/values` for its exports.
The tests check the exact i64 result and count side effects across direct and indirect calls.

In a two-member group the callback can be open or extend an earlier open callback if its signature uses neither member of the group.
Its slots can refer to earlier declared functions.
The [group checks](../../../../../tests/wasm/callback-group-recovery/record.sh) link duplicate parent groups and distinguish callbacks whose companion records differ by one field.
An immutable field can narrow to the child callback while a mutable field keeps its inherited type.
A dynamic cast can target the callback when its parameters, results and ancestors preserve identity across modules.

A trailing callback can also follow a chain of records where each record extends its immediate predecessor.
When a parameter or result refers to the last record and a field refers back to the callback, the reader emits the trailing callback inline.
Without that field, the function can use a [named declaration for an earlier record](groups.md#functions-with-records-and-arrays).
That reference can appear in any position.
Other parameters and results may refer to ancestors of the last record.
Other slots can mix numbers, vectors, supported abstract references, further references to the same record and earlier types.
These include standalone functions, continuations and members of earlier groups of records and arrays.
The reader preserves the parameter types, results and nullability of nested function and continuation references.
For example, `(FnRef Node (cont/T Point i32/T) (cont/T Point i32/T))` can pass a continuation through a visitor on `Node`.
Selecting an export that exposes only `Node` also exposes `Point` through the continuation signature.
The [continuation tests](../../../../../tests/wasm/continuation-recovery/point.wat) resume the returned continuation with a record and check its field value.
The callback can return zero, one or multiple values.
The same types work as results subject to the [identity rules for records and declared arrays in native result lists](functions.md).
A callback whose signature refers back to the record must be final and have no parent.
The first record can extend an earlier open record outside the group.
At least one field must refer to the callback.
The field can be nullable or mutable, and the record can have other supported fields.
Here is the corresponding dX shape.

```dx
(struct Node [(visit (FnRef Node Node))])
(fn identity [(item Node)] Node item)

(test "a recursive callback returns the same record"
  (let item (new Node (ref/func identity))
    (ref/same item (apply (get item visit) item))))
```

A parent can store a visitor that takes the child as its argument.
Writing the visitor through the parent updates the same slot that the child calls.

```dx
(struct Base [(mut visit (Nullable (FnRef Leaf i32/T)))] :wasm/open)
(struct Leaf [(mut visit (Nullable (FnRef Leaf i32/T))) (n i32/T)] :wasm/parent Base)

(fn read-leaf [(leaf Leaf)] i32/T (get leaf n))

(test "an inherited visitor reads the child"
  (let/* [
    (leaf (new Leaf (ref/null (FnRef Leaf i32/T)) 42))
    (base (as Base leaf))]
    (do
      (set base visit (ref/nullable (ref/func read-leaf)))
      (= (apply (ref/require-non-null (get leaf visit)) leaf) 42))))
```

A visitor can accept a typed function that operates on a single value.

```dx
(struct Node [(visit (FnRef Node (FnRef i32/T i32/T) i32/T))])
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn call [(node Node) (f (FnRef i32/T i32/T))] i32/T (apply f 41))

(test "a recursive callback invokes another typed function"
  (let node (new Node (ref/func call))
    (= (apply (get node visit) node (ref/func inc)) 42)))
```

A callback with no parameters can construct another record with the same callback.
The result closes the cycle in the type graph.

```dx
(struct Node [(next (FnRef Node))])
(fn make [] Node (new Node (ref/func make)))

(test "a callback can refer to its record only through its result"
  (let node (make)
    (! (ref/same node (apply (get node next))))))
```

The callback can receive a separate record before its own record argument.
Here the reader must resolve `Point` before the recursive group and make it public whenever `Node` is public.
If only a private local mentions `Node`, both types can stay private.

```dx
(struct Point [(x i32/T)])
(struct Node [(visit (FnRef Point Node i32/T))])
(fn read [(point Point) (node Node)] i32/T (get point x))

(test "a recursive callback reads an earlier record"
  (let node (new Node (ref/func read))
    (= (apply (get node visit) (new Point 42) node) 42)))
```

A callback can read a field and return its value.
The result type is part of the record’s identity.
A consumer expecting this record cannot use one whose callback returns `i64/T`, even if both records store the same `i32/T` value.

```dx
(struct Node [(value i32/T) (read (FnRef Node i32/T))])
(fn read-value [(node Node)] i32/T (get node value))

(test "a callback reads a number from its own record"
  (let node (new Node 42 (ref/func read-value))
    (= (apply (get node read) node) 42)))
```

Additional arguments follow the record in both the function type and the call.
Their order and widths are part of the record’s identity.
For example, changing the offset to `i64/T` changes which consumers can link to the record.

```dx
(struct Node [(value i32/T) (add (FnRef Node i32/T i32/T))])
(fn add-offset [(node Node) (offset i32/T)] i32/T
  (i32/+ (get node value) offset))

(test "a recursive callback accepts an offset"
  (let node (new Node 40 (ref/func add-offset))
    (= (apply (get node add) node 2) 42)))
```

The field, first argument and record result each have their own nullability.
In this example the field always holds a callable function and the argument must be a record.
The function may return null to signal the end of a traversal.

```dx
(struct Node [(next (FnRef Node (Nullable Node)))])
(fn stop [(node Node)] (Nullable Node) (ref/null Node))

(test "a present callback can return null"
  (let node (new Node (ref/func stop))
    (ref/is-null (apply (get node next) node))))
```

An external reference retains its identity across a call through the field.
Here the argument and result can both be null.

```dx
(struct Node [(visit (FnRef Node (Nullable extern/T) (Nullable extern/T)))])
(fn keep [(node Node) (value (Nullable extern/T))] (Nullable extern/T) value)

(test "a recursive callback can return a null external reference"
  (let node (new Node (ref/func keep))
    (ref/is-null (apply (get node visit) node (ref/null extern/T)))))
```

The callback signature refers back to the record by name.
Recovery compares every parameter and result position, including reference nullability, before sharing a declaration.
An empty result list stays distinct from a single i32 result.
The reader checks both directions of the cycle and compares the ordered field types before sharing a declaration across equivalent groups.
A function declared outside the group with the same parameters and result has a different Wasm identity.
For inline visitors, recovery rejects that declaration because dX would assign it the group’s function type.
This check also applies to a callback nested in another signature.
A visitor may take records from earlier visitor groups, so compare the signature with the visitor of each distinct record it mentions.

A local function can take or return the visitor itself, including a nullable visitor.
For example, a dispatcher can take `(FnRef Node i32/T)` and `Node` as separate parameters.
It can also take a factory of type `(FnRef (FnRef Node i32/T))`.
Each inline visitor shares the enclosing expansion budget and counts toward the depth limit.
An imported function still needs package identity for the visitor’s record.

Both `call_ref` and `return_call_ref` can invoke a visitor supplied directly or read from a field.
A null callback traps before the callee runs.
A local or block result holding the callback uses the same type index as the field after equivalent groups have been merged.
The [linking tests](../../../../../tests/gc-recovery.mjs) pass records between independently assembled and rebuilt modules and check the number of calls, the returned reference and null traps.
