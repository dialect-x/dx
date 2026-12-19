# Returning callbacks in either result case

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A function can return a callback that depends on an input inside either case of a standard result.
Write `(call f)` or a named row on the returned callback.
The other case can hold [data](shared-rows.md#values-in-callback-rows) or a callback with its own bound.
The producer can return an error without calling `f`.
Forwarding the result with `try/result` preserves the dependency until invocation.

```dx
(import std/result :as r)

(fn/private defer [(f (-> i32/T)) (ready bool/T)] (r/T (-> i32/T :effects [(call f)]) i32/T)
  :effects []
  (if ready (variant _ Ok (lambda [] (f))) (variant _ Err 0)))

(fn/private forward [(g (-> i32/T)) (ready bool/T)] (r/T (-> i32/T :effects [(call g)]) i32/T)
  :effects []
  (variant _ Ok (try/result (defer g ready))))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (forward (lambda [] 42) ready)
    ((Ok task) (task))
    ((Err code) code)))

(test "a forwarded result keeps the callback on success"
  (and (= (run true) 42) (= (run false) 0)))
```

When both cases carry callbacks, each can depend on a different input.
Here `Ok` delegates to `run` and `Err` delegates to `recover`.
The checker verifies each case separately, including errors returned early by `try/result` or `try/option`.

```dx
(import std/result :as r)

(fn/private choose [(ready bool/T) (run (-> i32/T)) (recover (-> i32/T))]
  (r/T (-> i32/T :effects [(call run)]) (-> i32/T :effects [(call recover)]))
  :effects []
  (if ready (variant _ Ok run) (variant _ Err recover)))

(fn/private resolve [(ready bool/T)] i32/T :effects []
  (match (choose ready (lambda [] 42) (lambda [] 7))
    ((Ok task) (task))
    ((Err fallback) (fallback))))

(test "each case returns its own callback"
  (and (= (resolve true) 42) (= (resolve false) 7)))
```

You can enclose that result in consecutive standard options.
Each `try/option` unwraps one layer, leaving the two dependencies separate.
If an option is absent, there is no callback to invoke.
Setup still requires permission even when the caller discards the result.

```dx
(import std/option :as o)
(import std/result :as r)

(fn/private prepare [(ready bool/T) (run (-> i32/T)) (recover (-> i32/T))]
  (o/T (r/T (-> i32/T :effects [(call run)]) (-> i32/T :effects [(call recover)])))
  :effects []
  (if ready (return (variant _ Some (variant _ Ok run)))
    (variant _ Some (variant _ Err recover))))

(fn/private forward [(run (-> i32/T :effects [(row A)])) (recover (-> i32/T :effects [(row B)]))]
  (o/T (r/T (-> i32/T :effects [(row A)]) (-> i32/T :effects [(row B)])))
  :effects []
  (variant _ Some (try/option (prepare false run recover))))

(test "the error callback keeps its own permission through optional forwarding"
  (match (forward (lambda [] 42) (lambda [] 7))
    ((Some (Err fallback)) (= (fallback) 7))
    (_ false)))
```

Either result case can carry its callback inside one or more standard options.
Put the bound on the callback and match every option before invoking it.
A missing callback can select a different fallback from the other result case.

```dx
(import std/result :as r)
(import std/option :as o)

(fn/private schedule [(ready bool/T) (work (-> i32/T))]
  (r/T (o/T (-> i32/T :effects [(call work)])) i32/T)
  :effects []
  (if ready
    (variant _ Ok (variant _ Some work))
    (variant _ Ok (variant _ None))))

(fn/private run [(ready bool/T)] i32/T :effects []
  (match (schedule ready (lambda [] 42))
    ((Ok (Some work)) (work))
    ((Ok (None)) 0)
    ((Err code) code)))

(test "only a scheduled callback runs"
  (and (= (run true) 42) (= (run false) 0)))
```

A function can return a callback with fixed permissions in either or both cases of a standard result.
A fixed bound on one case can accompany an input dependency on the other.
For example, `(r/T (-> i32/T :effects [read]) (-> i32/T :effects [retry]))` allows only `read` through the success callback and only `retry` through the error callback.
The caller needs both permissions if it invokes whichever callback arrives.
A caller that invokes only the success callback needs just `read` in addition to any effects of constructing the result.
Put the permission list on the callback itself.
The producer checks explicit returns, the final value and any error callbacks supplied by `try/result`, `:map-error` or `try/option :error`.
A result can itself be optional and either case can hold an optional callback.
For example, storing `(o/T (r/T i32/T (o/T (-> i32/T :effects [read]))))` in a checked field does not call `read`.
Passing or forwarding the same value also checks the callback separately from any work done to construct it.
These checks apply even when nobody uses the result.
An inline error mapper runs during propagation.
If the mapper returns a callback, its body runs only when invoked.

```dx
(import std/result :as r)
(import std/option :as o)

(type/alias Lookup (r/T i32/T (-> i32/T :effects [])))

(fn/private lookup [(value (o/T i32/T))] Lookup :effects []
  (variant _ Ok (try/option value :error (lambda [] 42))))

(fn/private forward [(value (o/T i32/T))] Lookup :effects []
  (variant _ Ok (try/result (lookup value))))

(fn/private resolve [(value (o/T i32/T))] i32/T :effects []
  (match (forward value)
    ((Ok n) n)
    ((Err fallback) (fallback))))

(test "an early error preserves the fallback callback"
  (and (= (resolve (variant _ Some 5)) 5)
    (= (resolve (variant _ None)) 42)))
```
