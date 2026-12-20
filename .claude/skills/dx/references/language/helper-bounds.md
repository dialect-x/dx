# Helper contracts and named rows

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Put a [callback bound](callback-bounds.md) on a parameter of `fn` or `fn/private` to restrict what the caller can supply.
For a callback the caller may omit, see [optional callback parameters](fields.md#optional-callback-parameters).
Call the helper directly by name or with `apply`.
You can import it from another dX file and give it a local name with `let` or `let/*`.
An inferred alias keeps the callback requirements and any generic parameters.

A local alias of a nongeneric helper can add a requirement to a callback slot.
Here `checked` accepts only host-independent callbacks while `invoke` can still call `read`.

```dx
(import/fn read "env" "read" [] i32/T)
(fn invoke [(f (-> i32/T))] i32/T (f))
(fn local [] i32/T 42)

(fn run [] i32/T :effects [read]
  (let/* [
    ((checked (-> (-> i32/T :effects []) i32/T)) invoke)
    (again checked)]
    (+ (apply again local) (invoke read))))
```

Changing `(apply again local)` to `(apply again read)` fails at `read`.
An explicit alias must keep every existing requirement and match the parameter and result types.
For generic helpers use an unannotated alias.
To pass the helper itself, repeat its callback requirements in the receiving parameter.

```dx
(fn local [] i32/T 42)

(fn/private invoke [(f (-> i32/T :effects []))] i32/T :effects []
  (f))

(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T :effects [(call k)]
  (apply k local))

(fn run [] i32/T :effects []
  (pass invoke))
```

Here `pass` promises to supply a host-independent callback to `k`.
It still declares `(call k)` because the helper can access the host independently of its callback.
An ordinary helper accepting any callback also fits.
Pass a helper by name or choose it inside the checked argument.

```dx
(fn local [] i32/T 42)

(fn/private checked [(f (-> i32/T :effects []))] i32/T
  (f))

(fn/private twice [(f (-> i32/T))] i32/T
  (+ (f) (f)))

(fn/private pass [(k (-> (-> i32/T :effects []) i32/T))] i32/T :effects [(call k)]
  (k local))

(fn run [(flag bool/T)] i32/T :effects []
  (pass (if flag checked twice)))
```

Here `run` returns 42 or 84.
Writing `(pass (match flag (true checked) (_ twice)))` gives the same result.
Each arm must fit the receiving slot even if the condition is constant.
The final expression in `do`, `let` or `let/*` can also supply the helper.
For example, `(pass (let alias checked (do 0 alias)))` passes the same helper as `(pass checked)`.
An earlier call such as `(log)` in `(pass (do (log) checked))` still counts toward the caller’s host access.
Keep constrained declarations out of Wasm exports.
An unrestricted function type would let an unchecked caller bypass the promise.

For a helper that can run callbacks with arbitrary host access, leave the callback arrow unrestricted.
Use `:effects [(call f)]` to declare that the helper can invoke its parameter `f` and depends on the effects of that callback.

```dx
(import std/array)
(import std/clock)

(fn (transform A B) [(items (array/T A)) (f (-> A B))] (array/T B) :effects [(call f)]
  (array/map items f))

(fn double [(n i32/T)] i32/T (+ n n))
(fn now [(_ i32/T)] i64/T (clock/read-nanoseconds))

(fn local [(items (array/T i32/T))] (array/T i32/T) :effects []
  (transform items double))

(fn times [(items (array/T i32/T))] (array/T i64/T) :effects [clock/read-nanoseconds]
  (transform items now))
```

Here `local` can promise host independence because `double` only adds integers.
Changing `times` to `:effects []` fails because `now` reads the clock.
Calling the clock directly inside `transform` would require its own entry, as in `:effects [clock/read-nanoseconds (call f)]`.

For example, `:effects [log (call f)]` allows the helper to log and invoke `f`.
A caller supplying a host-independent callback only needs to allow `log`.
A caller supplying `read` must also allow `read`.
The checker verifies the declared bound against the body.

## Named rows

Use a named row to group callback permissions in a signature.

```lisp
(fn combine [(left (-> i32/T :effects [(row E)])) (right (-> i32/T :effects [(row E)]))] i32/T
  :effects [(row E)]
  (+ (left) (right)))
```

Here `E` stands for the union of the host imports needed by the two callbacks.
Each call supplies a fresh set of imports.
Passing two local arithmetic functions needs no host access.
Passing a clock reader as either argument adds the clock import.
Calling the clock directly in `combine` would still need a separate permission.

Bind each name on a callback arrow with the row as its only effect entry.
The arrow can be a required parameter or the innermost payload of one or more standard options.
Write an explicit effect bound on the enclosing function.
A row name belongs to that signature and can be reused independently in another function.
Use different names to distinguish groups of callbacks.
Type queries show the underlying parameter positions so the same helper has the same inferred display with or without names.

For a helper that calls `log` and invokes its first parameter of type `(-> i32/T)`, `dx type` can infer the following relationship even without a written bound.

```text
(-> (-> i32/T :effects [(row 0)]) i32/T :effects [log (row 0)])
```

dX supports a limited form of row polymorphism for host access.
Each call substitutes the effects of its own callbacks.
You cannot declare independent effect variables or handle user-defined effects.

Both occurrences of `(row 0)` stand for the host imports needed by the callback at parameter position zero.
The number counts all parameters from the left and is local to this helper.
The outer list combines the callback’s imports with `log`.
When a helper passes one callback to another helper twice, the inferred row contains that dependency once.
Forwarding the second parameter into the first slot of another helper keeps `(row 1)` in the caller’s type.
A separate host import still needs its own permission.

If a helper invokes `(if flag f read)`, its bound needs both `(call f)` and `read`.
Passing that choice to a helper that ignores it requires neither permission for invocation.
The effects of computing `flag` still count.
With `select`, both callback expressions are evaluated before selection, so effects from constructing either callback also count.

When a parameter is itself a helper, write `(row 0)` on its outer arrow to allow the host effects of the callback it receives.
The helper can invoke that callback any number of times, including zero.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 7)
(fn twice [(f (-> i32/T))] i32/T :effects [(call f)]
  (+ (f) (f)))

(fn/private offline [(helper (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  :effects []
  (helper local))

(fn/private online [(helper (-> (-> i32/T) i32/T :effects [(row 0)]))] i32/T
  :effects [read]
  (helper read))

(fn run [] i32/T :effects [read]
  (+ (offline twice) (online twice)))

(fn inline [] i32/T :effects []
  (offline (lambda [f] (+ (f) (f)))))

(fn extracted [] i32/T :effects [read]
  (let repeat (lambda [(f (-> i32/T))] (+ (f) (f)))
    (+ (offline repeat) (online repeat))))

(fn mixed [] i32/T :effects [read]
  (let repeat (lambda [(f (-> i32/T))] (+ (f) (f)))
    (+ (offline repeat) (repeat read))))
```

The checker verifies `offline` and `online` using only the helper’s type.
It checks `twice` against that promise at both calls in `run`.
Adding a direct `(read)` to `twice` would break the promise even in `online`.
To allow that extra call, write `:effects [read (row 0)]` on the helper and include `read` in the calling function’s bound.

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
