# Exact types, opaque host values and packed references

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Write `(:wasm/exact Row)` to accept only the dynamic type `Row`.
The inner type must be a non-null record, array or [native function](#exact-function-references).
Use `(Nullable (:wasm/exact Row))` to allow null.
Exact references can occur in parameters, results, locals and nested signatures.

```dx
(struct Row [(n i32/T)] :wasm/open :wasm/structural)
(struct Child [(n i32/T)] :wasm/parent Row :wasm/structural)
(type/alias Strict (:wasm/exact Row))

(fn make [(n i32/T)] Strict
  (as Strict (new Row n)))

(fn take [(x any/T)] Strict
  (ref/cast Strict x))

(fn read [(x Strict)] i32/T
  (get x n))

(fn rank [(x any/T)] i32/T
  (match x
    ((:is Strict _) 1)
    ((:is Row _) 2)
    (_ 0)))
```

A `Child` passes the ordinary `Row` check and fails the exact check even when both declarations have the same fields.
A successful `(ref/cast :wasm/exact Row x)` preserves identity and returns the same type as `(ref/cast Strict x)`.
The target still needs a [runtime identity](../types/casts.md).
An exact reference widens to its ordinary type.
Use `as` to widen a child to a declared parent.
Once widened, an ordinary reference needs a fresh check to supply an exact slot.
A different sibling in a recursion group cannot supply that slot.
The GC bottom type `none/T` fits an exact record or array slot and `nofunc/T` fits an exact native function slot.

A direct allocation can supply its own exact type without a runtime cast.
Write an explicit `as` as in `make` above or annotate the binding as in `(let (r Strict) (new Row 1) r)`.
This works for `new`, record copies with `with` and array constructors including literals, repeats and segment loads.
The allocation must create the declared heap itself.
An ordinary binding, call result or read of an ordinary global still needs a check.
A function result annotation alone leaves ordinary constructors unchanged.

An exact array qualifies the array itself.
For example, `(:wasm/exact (array/T Row))` still stores ordinary rows and `(array/T Strict)` stores only exact rows.
Element mutability and packed widths stay unchanged.
An [immutable global](globals.md), a [table or a segment](reference-tables.md#exact-table-elements) can keep an exact record or array reference.
Execution requires [custom descriptors support](imports.md).

## Exact function references

Write `(:wasm/exact Step)` to require the exact dynamic function type `Step` as a parameter, result, local, record field or array element.
Use a named `fn/type` or a structural `FnRef` as the non-null inner type.
Wrap the entire reference in `Nullable` when null is permitted.
The same type can appear inside a callback signature or among multiple native results.
An array of `(Nullable (:wasm/exact Step))` preserves the exact callback type on each read.
Use `(ref/null (:wasm/exact Step))` to clear a slot.

```dx
(fn/type Step (FnRef i32/T i32/T) :wasm/open)
(type/alias Strict (:wasm/exact Step))

(fn check [(value funcref)] Strict
  (ref/cast Strict value))

(fn use [(step Strict)] i32/T :effects [(call step)]
  (apply step 41))

(fn widen [(step Strict)] Step
  step)
```

An exact type or its alias can be the target of `ref/test`, `ref/cast` and a checked pattern such as `(:is Strict f)`.
Here `(ref/cast Strict value)` has the same effect as `(ref/cast :wasm/exact Step value)`.
The cast checks the value once and preserves the function's identity.
In a match, put `(:is Strict f)` before `(:is Step f)` to handle exact matches separately from proper subtypes.
An exact reference widens to its ordinary type and can be passed to an ordinary callback parameter.
An ordinary `Step`, a proper subtype and a different sibling of the same recursion group cannot supply `Strict` without a successful dynamic check.
This also applies to a `ref/func`, a `ref/values` or a global read, even when the declaration has a trailing `:wasm/exact` linking requirement.
Keep the existing trailing marker on [exact globals](globals.md).
Direct exact function table and segment element annotations are unsupported.
Execution requires the same experimental runtime support as exact function imports.

## Internal references

Use [`any/T`](../types/nullable.md#general-internal-references) for a non-null Wasm internal reference and `(Nullable any/T)` for `anyref`.
A host can pass an object through an `anyref` import or export without giving it an equality type.
The compiler keeps `extern/T` in a separate hierarchy and rejects direct casts between them.
The [recovery tests](../../../../../tests/wasm/cli-null-recovery/any.wast) pass values through an imported function, a record and a table.

## Converting host references

The self-hosted compiler maps `any/of-extern` to `any.convert_extern` and `extern/of-any` to `extern.convert_any`.
Each preserves the input’s nullability.
For example, `(any/of-extern (ref/null extern/T))` has type `(Nullable any/T)`.
A non-null input yields a non-null result.
`extern/of-any` also accepts values that widen to `any/T`, including arrays and records.

Use `(import std/extern :as host)` to write `host/T` and `host/of-any`.
A round trip preserves the identity of a Wasm array or host object.
To recover an array from a handle, convert the handle with `any/of-extern` and check the resulting reference with `ref/test` before casting.
An external handle can denote an object outside the equality hierarchy.
See the [round-trip tests](../../../../../tests/standalone/any.test.dx).

## Opaque host references

Use `extern/T` for a non-null host value, such as a handle supplied by JavaScript.
It lowers to `(ref extern)`.
Use `(Nullable extern/T)` for `externref`, also spelled `(ref null extern)` in Wasm.
Use [`(Nullable noextern/T)`](../types/nullable.md#null-only-external-references) for a host slot that accepts only null.
JavaScript `undefined` fails this check.
Supply an imported `nullexternref` table from a Wasm provider with the matching element type.

```dx
(import/fn echo "host" "echo" [extern/T] extern/T)
(fn relay [(handle extern/T)] extern/T
  (echo handle))
```

If the host implements `echo` as `value => value`, calling `relay(object)` returns the same object.
Passing null to `relay` or returning null from `echo` raises a JavaScript `TypeError`.

A nullable global can start with `(global (mut saved) (Nullable extern/T) (ref/null extern/T))`.
Use `ref/nullable` to widen a handle, `ref/is-null` to test for null and `ref/require-non-null` to unwrap it.
Unwrapping null traps.
Arrays can store either type.

A handle grants no built-in operations on the underlying object.
Import a host function to inspect or compare handles.
The compiler rejects `ref/same`, `eq/of-ref` and GC casts on them.
Run `tests/run-wasm.sh extern-refs arrays` to check the host boundary and array type identity.

## Packed references across modules

dX emits `text/T` as a reference to `(array (mut i16))` and `byte-array/T` as a reference to `(array (mut i8))`.
The self-hosted compiler uses the same heap type for `u16-array/T` and `text/T`.
A Wasm cast or linked function can treat one as the other without copying.
Never write through an alias of a text value because equal literals can share storage.
Use `immutable-byte-array/T` for `(array i8)` and `immutable-u16-array/T` for `(array i16)`.
Width and mutability both affect matching, even for empty arrays.
A host can mutate shared bytes.
It must preserve shared text.

Both types work in function imports, two-result entries, indirect calls, globals and exception tags.
Use `(Nullable byte-array/T)` to distinguish an absent payload from an empty buffer.
For example, `(import/values split "p" "split" [byte-array/T] (pair/T (Nullable text/T) byte-array/T))` preserves the two references in order.
A mutable array of text references, `(array/T text/T)`, has a different layout from a single packed string.
Run `tests/run-wasm.sh packed-refs` to check linking, identity, mutation and casts.

A Wasm function import can take and return dX text.
For example, `(import/fn echo "provider" "echo" [text/T] text/T)` shares a non-null reference to a packed UTF-16 array across modules.
Both fields of a two-result function can be text.
Use `(import/values split "provider" "split" [text/T i32/T] (pair/T text/T text/T))` to receive two slices in order.
A slice that splits a surrogate pair traps.
Host producers must supply well-formed UTF-16 and preserve the contents of shared text.
A tag declared with `(tag problem [text/T])` can carry the same reference across modules.
Import the shared tag with the same payload signature and bind the text in a catch arm.
