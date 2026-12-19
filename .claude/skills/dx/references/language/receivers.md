# Receiver and forwarding types

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A receiver can take a helper as an argument.
Its callback type records both the helper’s fixed host access and the permissions delegated to its inputs.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [read (row 0)]))] i32/T
  (k local))
(fn/private pass [(run (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T))] i32/T
  (run (lambda [x] (x))))
(fn root [] i32/T :effects []
  (let (forward (-> (-> (-> (-> i32/T) i32/T :effects [read (row 0)]) i32/T) i32/T))
    pass
    (forward use)))
```

Here `pass` promises to supply a helper that can invoke its callback.
The receiver `use` accepts that helper because it allows both the callback and a direct read.
The helper supplied by `pass` only invokes `local`, so `root` needs no host access.
Changing `(k local)` to `(k read)` makes `root` require `read`.

The alias `forward` requires a receiver that also accepts helpers with direct access to `read`.
Removing `read` from the type of `k` would make `(forward use)` fail while `(pass use)` would still work.
Removing `(row 0)` from the alias would allow a receiver that rejects the helper supplied by `pass`.
The checker rejects that alias at its definition, even if no one calls it.

Use `type/alias` to name each level of a checked call chain.
Here the handler can call the success callback with its supplied effects, while the error callback must be pure.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects []))
    i32/T :effects [(row E)]))
(type/alias Receiver (-> Handler i32/T))
(type/alias Forward (-> Receiver i32/T))

(fn/private use [(handle Handler)] i32/T
  (handle (variant _ Err (lambda [] 7))))

(fn/private pass [(run Receiver)] i32/T
  (run (lambda [task]
    (match task
      ((Ok f) (f))
      ((Err fallback) (fallback))))))

(test "named receivers preserve a pure fallback through a forwarder"
  (let/* [
    ((run Receiver) use)
    ((forward Forward) pass)]
    (= (forward run) 7)))
```

These receiver types work on parameters and local aliases of declarations.
The checker rejects them as return values, record fields and enum payloads because those uses would lose the input checks.

A function can also take `pass` itself as an argument.
Here `relay` chooses the receiver and the caller chooses the forwarder.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [read (row 0)]))] i32/T
  (k local))
(fn/private pass [(run (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T))] i32/T
  (run (lambda [x] (x))))
(fn/private relay [(f (-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T))] i32/T
  (f use))
(fn root [] i32/T :effects []
  (relay pass))
(fn inline [] i32/T :effects []
  (relay (lambda [r] (r (lambda [x] (x))))))
```

If you add `read` to the helper bound inside `pass`, the declaration of `relay` can no longer guarantee that its receiver accepts every helper `pass` might supply.
The diagnostic reports `callback input 0.0`.
Follow the zero-based positions from the outside in, first to the receiver and then to the helper it accepts.

The named and inline versions both return `3` without host access.
Each time `relay` calls the lambda, the checker follows the receiver it supplies at that call.
If a second receiver invokes the helper with `read`, both versions need permission for `read`.
A host call made through a captured binding also counts when the lambda runs.
Creating a fresh forwarding lambda on a recursive call can still leave an unresolved indirect call.

You can choose a forwarder with `if`, `select` or `match`.
The first checked use can supply the missing lambda parameter types for a local choice.

```dx
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  (k local))
(fn/private relay [(f (-> (-> (-> (-> i32/T) i32/T :effects [(row 0)]) i32/T) i32/T))] i32/T
  (f use))
(fn root [(twice bool/T)] i32/T :effects []
  (let chosen
    (if twice
      (lambda [r] (r (lambda [x] (+ (x) (x)))))
      (lambda [r] (r (lambda [x] (x)))))
    (relay chosen)))
```

Here `(root true)` returns `6` and `(root false)` returns `3`.
Calling `relay` checks both possible forwarders.
If `relay` ignores its argument, the caller still needs permission for host calls made while choosing or constructing the forwarder.
For example, a call in a match guard counts even if the selected lambda never runs.

Write the rows only on the helper’s outer arrow.
The repeated row inside the callback in query output shows the inferred relationship.
Use `(call f)` for a named function’s own callback parameter and `dx effects` to inspect concrete callers.
