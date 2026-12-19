# Inferring rows for success and failure

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

For a standard `result/T`, the checker can infer the row of a closure or native reference in either case when the opposite payload is a [supported built-in value](shared-rows.md#values-in-callback-rows) or a combination of immutable records, enums and typed arrays of those values.
For example, given `(enum Error (Missing) (Status i32/T))`, a factory can use either `Error` or `(struct Failure [(cause Error)])` as its error type.
Adding `(Retry (-> i32/T))` prevents this inference even if the factory only constructs `Missing`.
Recursive enums can qualify when all payloads are visible to the factory and carry only data.
For a generic factory returning `(result/T (-> i32/T) (Error A))`, query the factory at a call site to see the specialized row.
If `Error` stores an `A`, an `i32/T` argument can permit inference while a function argument keeps the conservative construction check.
The declaration alone leaves `A` unresolved.
For example, `(if flag (variant _ Ok (lambda [] (f))) (variant _ Err (tick)))` requires permission for `tick` during construction.
The caller needs the permissions of `f` when invoking the extracted callback.
A type alias for the standard result works too.
If any branch supplies an unknown callback, the checker leaves the invocation row unspecified.

For example, `(variant _ Err (lambda [] (f)))` returns a callback that requires the permissions of `f` when invoked.
Discarding the result leaves `f` uncalled.
Writing `(raise (lambda [] (f)))` returns the same callback immediately from the current function or lambda.
In `(raise (do (tick) (lambda [] (f))))`, the function needs permission for `tick` even when its caller discards the result.
The error row includes callbacks supplied by `try/option` through `:error` as well as those returned directly.
In `(try/option v :error (do (tick) (lambda [] (f))))`, absence calls `tick` before returning the error.
The factory needs permission for `tick` even if the caller discards the result.
The caller needs permission for `f` when invoking the fallback.
A present value skips both calls.
The same rule applies when you bind the closure to a local before passing it as `:error`.
An explicit call to that local before the option check runs on both paths.
When `try/result` forwards an error unchanged, matching the returned error can recover the original callback from any propagation site.
For example, `(try/result (variant (result/T i32/T (-> i32/T)) Err (lambda [] (f))))` passes the call to `f` on to whoever invokes the returned callback.
Setup inside the operand still runs before propagation.
Only the error escapes early.
An intermediate success carries no obligation for the caller unless the function returns it.
A named `:map-error` function can return the original callback or replace it.
Calling the input during conversion requires permission even when the caller discards the result.
For example, if `convert` returns `read` without calling it, the caller needs permission for `read` when invoking the error callback.
An inline mapper can also return its input, a captured callback or a choice between them.
For example, `:map-error (lambda [f] (do (f) saved))` invokes `f` during conversion and leaves `saved` for the caller.
If the mapper returns an unknown target, the checker still reports an indirect call.

In `(let h (try/result (make flag f)) (variant _ Ok h))`, the returned callback keeps its invocation row.
The same rule applies to `try/option` when forwarding a callback in `Some` or converting absence to an eligible error with `:error`.
Calls in `:map-error` and `:error` need permission in the enclosing function even if its caller discards the result.
On failure the program skips later setup and never invokes the missing callback.

The self-hosted compiler also accepts a named row on the returned callback.

```lisp
(import/fn read "env" "read" [] i32/T)

(fn (defer A) [(f (-> A :effects [(row E)]))] (-> A :effects [(row E)])
  :effects []
  (lambda [] (f)))

(fn discard [] i32/T :effects []
  (let _ (defer read) 0))

(fn use [] i32/T :effects [read]
  (apply (defer read)))
```

The row on the result grants permission to the returned closure.
Moving `(f)` into the body of `defer` outside the lambda would violate its empty construction bound.
A result may depend on several inputs sharing a name and include fixed imports such as `:effects [log (row E)]`.
An optional callback result or a native `FnRef` can use the same rule.
Listing `(row E)` and `(call f)` together when `f` binds `E` would count the same parameter twice and is rejected.

For the individual `(call f)` form, name a callback parameter without a fixed bound.
A callback dependency can pass through consecutive standard options.
Multiple dependencies and fixed imports can share a list such as `:effects [log (call f) (call g)]`.
The caller must allow every listed effect when invoking the result, even if a particular branch skips a callback.
The bound describes host access only.
If the result itself returns another function, its identity can remain unknown.

For a native callback result use `FnRef`.
Here the first list describes the two Wasm results and the second names the permitted host import.

```dx
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))

(fn make [] (FnRef [i32/T i32/T] :effects [fetch]) :effects []
  (ref/values fetch))

(fn first [] i32/T :effects [fetch]
  (get (apply (make)) first))
```

An explicit type hint on the returned reference preserves the permission check.
After erasure, a cast or null check cannot establish a host permission.

A producer can return a callback inside one or more standard options.
Write the permission list on the callback inside the option.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(fn lookup [(enabled bool/T)] (option/T (-> i32/T :effects [read])) :effects []
  (if enabled
    (return (variant _ Some (lambda [] (read))))
    (variant _ None)))

(fn run [(enabled bool/T)] i32/T :effects [read]
  (match (lookup enabled)
    ((Some f) (f))
    ((None) 0)))
```

The checker verifies each possible `Some` even if the caller discards the option.
The `None` branch can still perform work that needs permission from the producer.
Forward the entire option to a required option parameter with the same or a broader allowance.
Matching and invoking a possible payload requires its declared permissions.
