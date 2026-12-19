# Passing a callback through a result

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A helper can invoke the callback inside a standard `Ok` and use a data value from `Err` as a fallback.
Put the row name on the success callback in the helper type.
Use `(call task)` in the enclosing function to allow the effects of that parameter’s success callback.

```dx
(import std/result)

(type/alias Handler
  (-> (result/T (-> i32/T :effects [(row E)]) i32/T) i32/T :effects [(row E)]))

(fn/private invoke [(task (result/T (-> i32/T) i32/T))] i32/T
  (match task
    ((Ok run) (run))
    ((Err code) code)))

(fn/private dispatch [(handler Handler) (task (result/T (-> i32/T) i32/T))] i32/T
  :effects [(call task)]
  (handler task))

(fn example [] bool/T
  (and
    (= (dispatch invoke (variant _ Ok (lambda [] 42))) 42)
    (= (dispatch invoke (variant _ Err 7)) 7)))
```

The callback in slot zero of `invoke` contributes `(row 0)` to the inferred host effects.
For this signature a known `Err` contributes no callback calls.
When either case is possible, the bound must cover the callback and any imports needed to construct either case.
On a required function parameter, one case can bind a row while the other carries data or a callback with a fixed bound.
The caller must satisfy the fixed bound even when the function ignores that case.
Here only the success callback can contribute host calls because the fallback must be pure.

```dx
(import std/result)

(fn/private resolve [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [])))] i32/T
  :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err fallback) (fallback))))

(test "mixed result callbacks select the supplied case"
  (and
    (= (resolve (variant _ Ok (lambda [] 42))) 42)
    (= (resolve (variant _ Err (lambda [] 7))) 7)))
```

A parameter can wrap a result in one or more standard options.
With `:optional`, pass the inner value and the call supplies one outer `Some`.
With `:default (variant _ None)`, pass the complete option.
Omitting either argument supplies `None`.
A bare result with a named callback row still requires an argument.
One result case can bind a callback row when the other carries plain data.
`None` and the data case contribute no callback calls.
The caller still needs permission for any host calls used to construct the argument.

```dx
(import std/option)
(import std/result)

(fn/private run [(task (option/T (result/T (-> i32/T :effects [(row E)]) i32/T)) :optional)] i32/T
  :effects [(row E)]
  (match task
    ((Some (Ok f)) (f))
    ((Some (Err code)) code)
    ((None) 0)))

(test "only the present success case runs the callback"
  (and
    (= (run) 0)
    (= (run :task (variant _ Err 7)) 7)
    (= (run :task (variant _ Ok (lambda [] 42))) 42)))
```

A factory can place the row on its returned closure and keep construction host-independent.
For the unguarded match below, the compiler also infers both rows when you omit all three `:effects` clauses.
For a known `Some (Ok local)`, the checker follows the matching callback and excludes a host call confined to the wildcard fallback.
It keeps both possibilities when a guard or an unknown inner case prevents a decision.
Evaluating the supplied argument still happens immediately.
Discarding the closure skips its invocation effects.

```dx
(import std/option)
(import std/result)

(fn/private later [(task (option/T (result/T (-> i32/T :effects [(row E)]) i32/T)) :optional)]
  (-> i32/T :effects [(row E)]) :effects []
  (lambda []
    (match task
      ((Some (Ok f)) (f))
      (_ 0))))

(test "a returned closure runs its optional callback on demand"
  (and
    (= (apply (later)) 0)
    (= (apply (later :task (variant _ Ok (lambda [] 42)))) 42)
    (= (let _ (later :task (variant _ Ok (lambda [] (i32// 1 0)))) 7) 7)))
```

A fallback can instead live in `Err` when `Ok` carries data.

```dx
(import std/result)

(fn value-or-recover [(task (result/T i32/T (-> i32/T :effects [(row E)])))] i32/T
  :effects [(row E)]
  (match task
    ((Ok value) value)
    ((Err recover) (recover))))

(fn example [] bool/T
  (and
    (= (value-or-recover (variant _ Ok 7)) 7)
    (= (value-or-recover (variant _ Err (lambda [] 42))) 42)))
```

Here a known `Ok` contributes no invocation effects.
If computing its value calls a host function, the caller still needs permission for that call.
`dx type` displays `(row 0)` on the error callback and the enclosing function.
Aliases of the standard result work and a different enum with the same case names cannot supply this row.

A result can also carry a callback in both cases, including when a function or a helper receives the result inside standard options.
Bind the same row name on both arrows to grant both cases together.
The helper can call whichever callback it receives.

```dx
(import std/result)

(fn invoke [(task (result/T (-> i32/T :effects [(row E)]) (-> i32/T :effects [(row E)])))]
  i32/T :effects [(row E)]
  (match task
    ((Ok run) (run))
    ((Err recover) (recover))))

(fn example [] bool/T
  (and
    (= (invoke (variant _ Ok (lambda [] 7))) 7)
    (= (invoke (variant _ Err (lambda [] 42))) 42)))
```

Both arrows display `(row 0)` because they belong to one parameter.
A known case contributes only its own callback’s permissions.
If either case can reach the call, the bound must cover both possibilities.
You can mix closures and native function references, including callbacks with different signatures.
For positional permissions, omit both names and use `(call task)` on the function or `(row 0)` in a helper contract.
