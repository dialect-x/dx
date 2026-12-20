# Fixed callbacks beside a named row

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use a [named row](helper-bounds.md#named-rows) when a helper delegates part of its host access to a callback supplied by the caller.
Another input can carry a fixed permission bound.

## A fixed result beside a named row

A helper can combine a [result](result-cases.md) with a separate callback whose permissions vary at each call.
In this example the cached computation must be host-independent.
The fallback can use the imports supplied by its caller.

```dx
(import std/result)

(type/alias Cached (result/T (-> i32/T :effects []) text/T))
(type/alias Load (-> Cached (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn/private resolve [(load Load) (hit bool/T) (fetch (-> i32/T :effects [(row F)]))] i32/T
  :effects [(row F)]
  (load (if hit (variant _ Ok (lambda [] 42)) (variant _ Err "miss")) fetch))

(fn/private choose [(cached (result/T (-> i32/T) text/T)) (fallback (-> i32/T))] i32/T
  (match cached
    ((Ok value) (value))
    ((Err _) (fallback))))

(test "a fixed cached computation and a separate fallback"
  (and
    (= (resolve choose true (lambda [] (trap))) 42)
    (= (resolve choose false (lambda [] 7)) 7)))
```

The positional spelling for the fallback is `(row 1)`.
A fixed callback in `Ok` or `Err` cannot supply a row.
If it permits a host import, a helper that invokes it must allow that import even on a call that supplies the opposite case.

## A nullable reference beside a named row

When the only distinction is a hit or a miss, a nullable function reference can represent the cached value.
The empty bound on the reference still applies when the cache is wrapped in one or more [standard options](optional-results.md).

```dx
(type/alias Cached (Nullable (FnRef i32/T :effects [])))
(type/alias Load (-> Cached (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn/private answer [] i32/T 42)

(fn/private resolve [(load Load) (hit bool/T) (fetch (-> i32/T))] i32/T :effects [(call fetch)]
  (load (if hit (ref/nullable (ref/func answer)) (ref/null _)) fetch))

(fn/private choose [(cached (Nullable (FnRef i32/T))) (fallback (-> i32/T))] i32/T
  (match cached
    ((non-null value) (apply value))
    (null (fallback))))

(test "a nullable cache hit skips the delegated fallback"
  (and
    (= (resolve choose true (lambda [] (trap))) 42)
    (= (resolve choose false (lambda [] 7)) 7)))
```

With an outer option, `None` and `Some` holding null are distinct inputs.
The helper can return immediately for the first and call the fallback for the second.
The checker can still require the fallback's permissions at a call where the reference is known to be present.
See [helper verification](../../../../../verify/helper-rows.md) for the cases covered by the model.
