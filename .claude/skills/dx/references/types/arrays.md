# Declared arrays and callback requirements

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Use `array/type` to give a WasmGC array a distinct dX type.
Without options, `(array/type Values (array/T i32/T))` declares a final array without a parent.
Use `array/type/private` for a declaration local to its namespace.
Use ordinary array types and aliases when you want structural compatibility.
Two declarations with matching layouts can still share the same Wasm heap type across modules.

Use `(array/type Bytes immutable-byte-array/T :wasm/open :wasm/structural)` to test an external array's layout with `(ref/test Bytes value)`.
Place `:wasm/structural` after any `:wasm/open` and `:wasm/parent Base` options.
The elements must be immutable.
Use packed bytes, packed u16 values, `i32/T`, `i64/T`, `f32/T`, `f64/T`, `v128/T` or an [abstract GC reference](subtyping.md) with either nullability.
An array of `bool/T` cannot opt in because an arbitrary Wasm i32 is not necessarily a valid boolean.
A structural child needs a structural parent.
The declaration keeps its dX name for ordinary assignments.
The [cast tests](../../../../../tests/reference-cast.test.dx) check parent casts, reference types, storage width and signed reads.

```dx
(array/type Values (immutable-array/T (Nullable any/T)) :wasm/open :wasm/structural)
(array/type Comparable (immutable-array/T (Nullable eq/T)) :wasm/parent Values :wasm/structural)

; Widens an array without copying its elements.
(fn widen [(items Comparable)] Values (as Values items))

(test "a wider array view preserves the object and its null element"
  (let items (array/type/new-default Comparable 1)
    (and
      (ref/same items (ref/cast Comparable (widen items)))
      (ref/is-null (array/get (widen items) 0)))))
```

A declared array can refer to itself, as in `(array/type Node (array/T (Nullable Node)) :wasm/open)`.
A nullable slot can start empty and later point back to the array itself.
A required slot must receive an explicit value for every element, even though an empty literal needs no values.

An open intermediate array uses `:wasm/open :wasm/parent Values`.
A child can narrow an immutable element type.
A mutable child must preserve its parent's element type and every child must preserve mutability.
The compiler resolves the parent in the declaring namespace and rejects cycles, mixed record and array chains and chains longer than 63 links.

Use `array/length` for any declared array and `array/get` for unpacked elements.
Mutable unpacked arrays also support `array/set`, `array/fill` and `array/copy`.
Pass the declared type first to `array/type/new-default`, `array/type/repeat` or `array/type/literal`.
Default allocation requires a numeric, vector, boolean, unit or nullable element even for length zero.
Repeated initialization evaluates the value once before the length.
A literal evaluates its elements from left to right.
Structural constructors still allocate ordinary arrays.

Use `(array/type/from-data Numbers bytes offset count)` to read numeric or packed elements from a passive data segment.
The offset is in bytes and the count is in array elements.
Use `(array/type/from-elements Items refs offset count)` for compatible references with both arguments in elements.
Both constructors can initialize immutable arrays.
Only mutable destinations accept `array/init-data` and `array/init-elements`, including zero-length writes.

For packed storage, declare `(array/type Bytes byte-array/T :wasm/open)` or use `u16-array/T`, `immutable-byte-array/T` or `immutable-u16-array/T`.
Children must preserve the width and mutability.
Constructors accept `i32/T` values and store the low 8 or 16 bits.
Use `byte-array/get` or `u16-array/get` for unsigned reads and `get-signed` in the same namespace for sign extension.
Use the matching width's `set`, `fill`, `copy` and `init-data` operations on mutable destinations.
Copies can mix declared and structural arrays of the same width.

```dx
(array/type Numbers (array/T i32/T) :wasm/open)
(array/type Samples (array/T i32/T) :wasm/parent Numbers)

(test "declared constructors preserve the child through a parent view"
  (let/* [
    (zeros (array/type/new-default Samples 3))
    (copies (array/type/repeat Samples 7 2))
    (values (array/type/literal Samples 11 13))
    (parent (as Numbers values))]
    (do
      (array/set parent 1 17)
      (and (= (array/get zeros 2) 0)
        (= (array/get copies 1) 7)
        (= (array/get values 1) 17)))))
```

## Callback requirements

In a required parameter, `(-> i32/T :effects [])` promises a callback can run without host access.
In `(-> i32/T :effects [read])` the callback can use `read` or run without host access.
The same permission list works on a typed native callback such as `(FnRef i32/T :effects [read])`.
Wrap either callback in one `option/T` for a required option value, an `:optional` payload or a full option with `:default (variant _ None)`.
The bound belongs on the callback inside the option.
An explicit `(as non-null-funcref (ref/func read))` erases its signature.
A nullable annotation likewise requires the caller to establish presence before invocation.
As the result of a named function, `(-> i32/T :effects [read])` bounds invocation of the returned closure.
A native result uses `(FnRef i32/T :effects [read])` or a slot list such as `(FnRef [i32/T i32/T] :effects [fetch])`.
Either result may appear inside one standard option, as in `(option/T (FnRef i32/T :effects [read]))`.
An outer `:effects []` after the result means constructing it requires no host access.
In `(-> (-> i32/T :effects []) i32/T)` the promise applies to the argument supplied to the helper.
A helper that accepts `[read write]` callbacks can be used where the caller supplies only `[read]` callbacks.
A helper that requires `[read]` cannot accept the reverse assignment.
A helper that accepts any callback can fill this slot.
A helper requiring a checked callback cannot fill the unrestricted slot `(-> (-> i32/T) i32/T)`.
See the [language guide](../language.md) for direct calls and forwarding.

Use an explicit `->` or `FnRef` bound on an immutable or mutable field.
The field declaration determines the guarantee even when the surrounding record is generic.
A type parameter alone does not establish a checked field.
Supply the callback in `new` and check every replacement in `with` against the same permission list.
For an optional callback field, put the bound inside one `option/T` and choose the [field presence convention](../language/fields.md).
Only named construction of an `:optional` field accepts the bare payload.
Every positional initializer, copy replacement and `set` takes the stored option.
A mutable field keeps its declared bound across assignments through aliases.
Keep these records out of Wasm imports, exports, globals, tables, tags and concrete casts.
