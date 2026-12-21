# Combining callback permissions and sharing rows

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A helper can accept separate callbacks with different permissions.
Here the first callback must be host-independent.
The second supplies the row for each invocation.

```dx
(type/alias Base (-> i32/T :effects []))
(type/alias Combine
  (-> Base (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn/private sample [(combine Combine) (next (-> i32/T))] i32/T :effects [(call next)]
  (combine (lambda [] 40) next))

(test "a helper combines a fixed base with a delegated callback"
  (= (sample (lambda [base next] (+ (base) (next))) (lambda [] 2)) 42))
```

The positional spelling of `Combine` is `(-> Base (-> i32/T) i32/T :effects [(row 1)])`.
Only the second input can supply a row.
A fixed input can also use `FnRef` or permit named host imports.
If the helper invokes that input, its own bound must cover those imports.
The checker verifies the helper against the full fixed bound even when a particular caller supplies a host-independent function.

A fixed input can sit inside one or more standard options.
Each `Some` preserves the bound on the callback it contains.
The helper must satisfy its own bound for every input it accepts, including an absent callback.

```dx
(import std/option)

(type/alias MaybeBase (option/T (-> i32/T :effects [])))
(type/alias Combine (-> MaybeBase (-> i32/T) i32/T :effects [(row 1)]))

(fn/private sample [(combine Combine) (next (-> i32/T))] i32/T :effects [(call next)]
  (combine (variant _ Some (lambda [] 40)) next))

(test "only the second input supplies the row when the first is optional"
  (= (sample (lambda [base next]
    (+ (match base ((Some f) (f)) ((None) 0)) (next))) (lambda [] 2)) 42))
```

## Sharing a host row with a result parameter

A required result parameter can share its callback’s row with other callbacks.
Put the row on the returned arrow to delay permission until the caller invokes the closure.

```dx
(import std/result :as r)

(fn/private schedule [
  (task (r/T (-> i32/T :effects [(row E)]) i32/T))
  (first (-> i32/T :effects [(row E)]))]
  (-> i32/T :effects [(row E)]) :effects []
  (lambda []
    (+ (first)
      (match task
        ((Ok run) (run))
        ((Err code) code)))))

(fn example [] bool/T
  (let/* [
    (start (lambda [] 2))
    (success (schedule (variant _ Ok (lambda [] 40)) start))
    (failure (schedule :first start :task (variant _ Err 5)))]
    (and (= (success) 42) (= (failure) 7))))
```

Constructing the closure needs no host access.
Invoking it allows the effects of `first` and any callback in `Ok`.
The equivalent individual permissions are `[(call task) (call first)]`.
Listing both `(call task)` and `(row E)` in the same bound repeats a permission and is rejected.

## Native callbacks in helper rows

A helper can receive a typed native reference directly, inside consecutive standard options or in either case of a standard result.
Use `apply` to invoke it.
For a single result pass `(ref/func name)`.
For zero or multiple results pass `(ref/values name)` and write the result slots in brackets.

```dx
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))

(fn/private second [(f (FnRef [i32/T i32/T]))] i32/T
  (get (apply f) second))

(fn/private use [
  (k (-> (FnRef [i32/T i32/T] :effects [(row E)]) i32/T :effects [(row E)]))
  (f (FnRef [i32/T i32/T]))] i32/T :effects [(call f)]
  (k f))

(fn run [] i32/T :effects [fetch]
  (use second (ref/values fetch)))
```

Here `E` covers the native function at position zero, so `use` can delegate the host call to `fetch`.
Writing `(row 0)` on the outer arrow and removing the inner binder gives the same contract.
For a callback returning no Wasm values, write `(FnRef [])`.
The checker validates every result slot separately.

## Values in callback rows

A required helper parameter can take closures, native references and values in any order.
The value inputs, helper result and each callback’s inputs and results can use type variables or the following built-in types.

- Scalars include `unit/T`, `bool/T`, `i32/T`, `i64/T`, `f32/T` and `f64/T`.
- Numeric helpers can also use `v128/T` vectors and `i31/T` tagged integers.
- Text and buffers include `text/T`, `byte-array/T`, `immutable-byte-array/T`, `u16-array/T` and `immutable-u16-array/T`.

Value positions can also contain records, enums and typed arrays built from these types.
A mutable record field qualifies whenever its declared type qualifies.
An array declared with `array/type` qualifies if every element is data.
This includes packed arrays and mutable arrays of data, such as `(array/type Points (array/T Point))`.
All four [recursive array types](../standard-library/arrays.md) qualify because their elements can only refer to arrays of the same type or, for nullable slots, hold null.
A nullable reference qualifies when its non-null type qualifies as data.
For example, a helper can transform `(Nullable Point)` when every field of `Point` contains data.
A nullable callback remains a callback input.
The checker follows all type arguments, fields and case payloads in the namespace declaring the contract.
A hidden representation, erased reference, expanding specialization or nested function prevents this proof.

```dx
(struct Point [(mut x i32/T)])
(fn/private use [(k (-> Point (-> Point Point) Point :effects [(row 1)]))
  (p Point) (f (-> Point Point))] Point
  :effects [(call f)]
  (k p f))
(fn run [(n i32/T)] i32/T :effects []
  (let point (new Point n)
    (do
      (use (lambda [p g] (g p)) point
        (lambda [p] (do (set p x (+ (get p x) 1)) p)))
      (get point x))))

(test "the caller observes the update" (= (run 41) 42))
```

The helper `k` can invoke its second argument, so `use` accounts for calling `f`.
The empty host bound on `run` allows writes to the point.

Mutable and immutable arrays can nest.
For example, `(array/T (immutable-array/T i32/T))` qualifies even through an imported type alias.
An array of functions, erased references or unresolved type variables does not qualify.
Writing an element is a local operation, but a host call that computes its new value still counts toward the bound.

A vector or tagged integer carries numeric data without carrying a callback.
Widening a tagged integer to `eq/T` or `any/T` loses that guarantee.

```dx
(fn/private transform [(x v128/T) (f (-> v128/T v128/T))] v128/T (f x))
(fn/private use [(k (-> v128/T (-> v128/T v128/T) v128/T :effects [(row 1)]))
  (x v128/T) (f (-> v128/T v128/T))] v128/T
  :effects [(call f)]
  (k x f))
(fn twice [(n i32/T)] i32/T :effects []
  (i32x4/extract-lane (use transform (i32x4/splat n) (lambda [x] (i32x4/+ x x))) 2))
```

Here `(twice 3)` returns `6`.
Only the scalar input and result cross the host boundary.
A vector load from imported memory still requires permission to access that memory.

## Passing text and buffers

Both mutable and immutable packed arrays of bytes or 16-bit words qualify because their elements cannot hold callbacks.
A host effect bound does not prohibit mutation of a buffer.

```dx
(fn/private transform [(x text/T) (f (-> text/T text/T))] text/T (f x))
(fn/private render [(k (-> text/T (-> text/T text/T) text/T :effects [(row 1)]))
  (f (-> text/T text/T))] text/T
  :effects [(call f)]
  (k "hello" f))
(fn greeting [] text/T :effects [] (render transform (lambda [s] s)))
```

Here the text occupies slot zero and the transformation occupies slot one.
The same contract works with `byte-array/T` in place of `text/T` and a packed literal such as `(byte-array/literal 104 105)` in place of `"hello"`.
