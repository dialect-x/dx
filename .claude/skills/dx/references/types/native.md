# Named native callbacks and continuations

[Documentation](../../../../../docs/index.md) · [Types, patterns and polymorphism](../types.md) · [Glossary](../../../../../docs/glossary.md)

Use `fn/type` or `fn/type/private` when a native callback needs a specific position in a recursion group.
The declaration takes a name and a concrete `FnRef` signature.
A group can consist entirely of functions.
For example, two members of `(wasm/rec [First Second])` have distinct Wasm types even if both declare `(FnRef i32/T)`.

```dx
(fn/type Read (FnRef (Nullable extern/T)))
(struct Source [(read Read)])
(wasm/rec [Source Read])

; Provides a reader that always returns null.
(fn empty [] (Nullable extern/T) :wasm/type Read
  (ref/null extern/T))

; Creates a source with the local reader.
(fn make [] Source
  (new Source (ref/func empty)))

; Calls the reader stored in a source.
(fn read [(source Source)] (Nullable extern/T)
  (apply (get source read)))
```

The checker distinguishes `Read` from an ordinary `(FnRef (Nullable extern/T))` and from another named declaration with the same signature.
Use `type/alias` when the names should be interchangeable.
Use `:wasm/type Read` on a concrete function whose parameters and result convention match the declared signature.
[A local or imported tag](../wasm-interop/exceptions.md#named-tag-signatures) can also use `:wasm/type` to keep a function type’s position in a recursion group.
Place the annotation after the result and any `:effects` list and before `:priority`.
The exported function and `(ref/func empty)` both use the named type's position in the group.
An unannotated function with the same signature retains its own Wasm type.

Function types are final by default.
A named callback can take or return itself or another callback in the same cycle.
Use each callback's declaration name in its signature.
An alias can forward that name, but a cycle of ordinary aliases has no declaration to identify the Wasm type.
The compiler groups cyclic signatures automatically.
Write `wasm/rec` when the order must match another module.

```dx
(fn/type/private Repeat (FnRef i32/T Repeat i32/T))

(fn/private repeat [(n i32/T) (next Repeat)] i32/T :wasm/type Repeat
  (if (= n 0) 42 (apply next (- n 1) next)))

(test "a native callback can pass itself to the next call"
  (= (repeat 3 (ref/func repeat)) 42))
```

Append `:wasm/open` once after the signature of `fn/type` or `fn/type/private` when a Wasm client expects a non-final function type.
The option changes the Wasm type even when the parameter and result types stay the same.

```dx
(fn/type/private Step (FnRef i32/T i32/T) :wasm/open)

(fn/private increment [(x i32/T)] i32/T :wasm/type Step
  (+ x 1))

(test "an open callback retains its declared type"
  (let step (ref/func increment)
    (= (apply step 41) 42)))
```

Declare a subtype with `:wasm/parent Parent` or an extensible subtype with `:wasm/open :wasm/parent Parent`.
A child must accept every argument the parent accepts and return values that fit the parent’s results.
Parameter and result counts stay fixed, including for empty and multiple native results.
Use `as` to widen a child reference explicitly.
If both types appear in a `wasm/rec` group, put the parent first.

```dx
(fn/type/private Transform (FnRef (Nullable eq/T) (Nullable any/T)) :wasm/open)
(fn/type/private Clear (FnRef (Nullable any/T) (Nullable eq/T)) :wasm/parent Transform)

(fn/private clear [(input (Nullable any/T))] (Nullable eq/T) :wasm/type Clear
  (ref/null eq/T))

(test "a child callback accepts a call through its parent"
  (let transform (as Transform (ref/func clear))
    (ref/is-null (apply transform (ref/null eq/T)))))
```

Use `ref/values` when the named type ends with a result list.
An empty list drops the dX unit value and a list of two or more results unpacks a right-nested `pair/T`.
Use `ref/func` for a single result, including `unit/T` when the client expects an i32.
An export of a named function follows its declared result convention automatically.
Ordinary dX calls still return unit or a pair.

```dx
(import std/pair)
(fn/type Split (FnRef i32/T [i32/T i64/T]))
(struct Box [(split Split)])
(wasm/rec [Split Box])

; Returns a number and its successor at different widths.
(fn split [(n i32/T)] (pair/T i32/T i64/T) :wasm/type Split
  (pair/make n (i64/from-i32 (+ n 1))))

; Stores the native entry in its declared slot.
(fn make [] Box
  (new Box (ref/values split)))
```

## Named continuations

Use `cont/type` to declare a continuation with a specific Wasm type identity.
Write `cont/type/private` for a declaration local to its namespace.
The callback can be a concrete `FnRef` signature or a named function type.
A continuation is final by default.
Append `:wasm/open` when a Wasm client expects a non-final continuation.
The callback and its continuation have independent open flags.

```dx
; Accepts one input for an increment.
(cont/type Job (FnRef i32/T i32/T) :wasm/open)
; Produces an answer without further input.
(cont/type Ready (FnRef i32/T))

(fn/private increment [(n i32/T)] i32/T (+ n 1))

; Creates a job and supplies its input.
(fn prepare [] Ready
  (let job (as Job (cont/new (ref/func increment)))
    (cont/bind job 41)))

; Resumes the prepared job once.
(fn answer [] i32/T (cont/resume (prepare)))
```

The `as` annotation selects `Job` for `cont/new` and the return type selects `Ready` for `cont/bind`.
A [typed suspension binder](../wasm-interop/suspension.md#typing-a-captured-continuation) can also select a named continuation.
Each declaration has its own dX identity even when two Wasm signatures have the same shape.
Use `type/alias` to give the same type another name.

Use `:wasm/parent` to let a client resume a child through an open parent type.
The child must use the same callback as its parent or a declared subtype of that callback.
An unrelated named callback with compatible parameters and results does not satisfy this requirement.

```dx
(fn/type/private Operation (FnRef i32/T i32/T) :wasm/open)
(fn/type/private Increment (FnRef i32/T i32/T) :wasm/parent Operation)
(cont/type/private Task Operation :wasm/open)
(cont/type/private Next Increment :wasm/parent Task)

(fn/private increment [(n i32/T)] i32/T :wasm/type Increment (+ n 1))
(fn/private prepare [] Next (cont/new (ref/func increment)))

; Resumes a more specific continuation through its parent.
(fn answer [] i32/T
  (let task (as Task (prepare))
    (cont/resume task 41)))
```

Widen an existing continuation explicitly with `as`.
Widening keeps the same one-shot continuation and cannot remove nullability.
Use `:wasm/open :wasm/parent Task` in that order when the child can itself have children.
Inside a `wasm/rec` group, put every parent before its children.

A named callback lets you control the order of both declarations in a recursion group.
For example, a step can take an optional next continuation.

```dx
(fn/type/private Step (FnRef (Nullable Job) i32/T))
(cont/type/private Job Step)
(wasm/rec [Step Job])

(fn/private step [(next (Nullable Job))] i32/T :wasm/type Step
  (match next (null 40) ((non-null job) (+ 2 (cont/resume job (ref/null Job))))))

(fn/private make [] Job (cont/new (ref/func step)))

; Runs two linked steps.
(fn answer [] i32/T (cont/resume (make) (ref/nullable (make))))
```

Construction requires the declared callback type or one of its declared subtypes.
Here `:wasm/type Step` makes the function reference occupy the required position in the group.
Without an expected type, an empty bind retains `Job` and a nonempty bind infers a structural `cont/T`.
