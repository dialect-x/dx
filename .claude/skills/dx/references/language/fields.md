# Callback fields and payloads

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

A helper can invoke a callback stored in an immutable field of a record parameter.
Use `(call (get h run))` to name an immutable field without a declared bound.
For a field with its own bound, list its permitted imports instead.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (-> i32/T)) (other (-> i32/T))])

(fn invoke [(h Hooks)] i32/T :effects [(call (get h run))]
  (apply (get h run)))

(fn answer [] i32/T 42)
(fn local [] i32/T :effects [] (invoke (new Hooks answer read)))
(fn host [] i32/T :effects [read] (invoke (new Hooks read answer)))
```

Here `local` stores `read` in `other` and never calls it.
Changing the body of `invoke` to call `other` would require its own `(call (get h other))` entry.
List both entries if the helper may call either field.

Put the same permission on a returned callback when the field is read later.
Creating the closure below is pure.
Invoking it charges the caller for `run` alone, even if `other` holds a host import.

```dx
(struct Hooks [(run (-> i32/T)) (other (-> i32/T))])

(fn delay [(h Hooks)] (-> i32/T :effects [(call (get h run))]) :effects []
  (lambda [] (apply (get h run))))

(test "a delayed read selects the granted callback"
  (= (apply (delay (new Hooks (lambda [] 42) (lambda [] (trap))))) 42))
```

In `dx type`, the returned bound reads `(row (get 0 run))` because `h` is parameter zero.
Use the parameter name and `call` when writing this permission explicitly.
You can omit the bound on the returned arrow when the helper returns an immutable field or forwards its arguments to that field.
For example, both functions below infer the same dependency on `run`.

```dx
(struct Hooks [(run (-> i32/T))])

(fn extract [(h Hooks)] (-> i32/T) :effects []
  (get h run))

(fn delay [(h Hooks)] (-> i32/T) :effects []
  (lambda [] (apply (get h run))))

(test "both forms defer the selected callback"
  (let h (new Hooks (lambda [] 42))
    (and (= (apply (extract h)) 42) (= (apply (delay h)) 42))))
```

Every field along the path must be immutable.
If any branch returns an unknown callback, the checker leaves the returned arrow unannotated.

Each field can hold a function, a native function reference or either wrapped in consecutive `option/T` layers.
A field can also hold a standard result with a callback in either or both cases, directly or inside consecutive standard options.
An unqualified `(call (get box task))` covers both callbacks in that field.
A known data case or absent option contributes no callback calls.

```dx
(import std/result)

(struct Task [(action (result/T i32/T (-> i32/T)))])
(struct Request [(task Task)])

(fn/private run [(request Request)] i32/T
  :effects [(call (get (get request task) action))]
  (match (get (get request task) action)
    ((Ok value) value)
    ((Err recover) (recover))))

(test "a nested field can supply a recovery callback"
  (= (run (new Request (new Task (variant _ Err (lambda [] 7))))) 7))
```

Append `Ok` or `Err` to grant only the callback in that case.
The helper below can invoke the recovery callback.
Omitting the optional field in a named initializer supplies `None`.
Calling the success callback would fail the check even if every caller supplied a pure function.

```dx
(import std/option)
(import std/result)

(struct Box [(task (option/T (result/T (-> i32/T) (-> i32/T))) :optional)])

(fn/private recover [(box Box)] i32/T
  :effects [(call (get box task) Err)]
  (match (get box task)
    ((Some (Err retry)) (retry))
    (_ 0)))

(test "a case grant permits only recovery"
  (and
    (= (recover (new Box {})) 0)
    (= (recover (new Box {task (variant _ Ok (lambda [] (trap)))})) 0)
    (= (recover (new Box {task (variant _ Err (lambda [] 7))})) 7)))
```

The selected case must carry a callback.
Listing both cases individually is equivalent to granting the entire field.
The checker rejects repeated cases and overlaps with a whole-field grant.

For a nested callback, write a `get` for each field from the parameter to the callback.
Every field on the path must be immutable and visible in the declaring namespace.
The caller must still cover any host calls made by the supplied callback.

## Optional callback parameters

A caller can pass a known callback through an [optional parameter](arguments.md#optional-parameters).
The checker follows the payload of `option/T` into a direct `Some` binding, including when another helper forwards the option.

```dx
(import std/option)

(fn run [(ready (option/T (-> i32/T)) :optional)] i32/T :effects [(call ready)]
  (match ready
    ((Some notify) (notify))
    ((None) 0)))

(fn local [] i32/T 42)

(fn example [] i32/T :effects []
  (+ (run) (run :ready local)))
```

Write `(call ready)` using the parameter name, even though the pattern binds the callback as `notify`.
The report for `run` lists a dependency on `ready`.
The report for `example` is `(effects)` because the first call omits the callback and the second invokes a local function.
An explicit `None` and `Some` on an ordinary option parameter work the same way.
Passing a host import requires covering it in the caller’s bound.
An unknown payload still leaves an unresolved call.
The checker visits guards and other operations in every potentially reachable arm even when the callback is absent.

In the self-hosted compiler, a required callback and an optional callback can share a named row.

```lisp
(import std/option :as o)
(import/fn read "env" "read" [] i32/T)

(fn run [
  (first (-> i32/T :effects [(row E)]))
  (hook (o/T (-> i32/T :effects [(row E)])) :optional)]
  i32/T :effects [(row E)]
  (+ (first) (match hook ((Some f) (f)) ((None) 0))))

(fn local [] i32/T 42)
(fn offline [] i32/T :effects [] (run local))
(fn online [] i32/T :effects [read] (run local :hook read))
```

Omitting `hook` leaves only the effects of `first`.
Using `:default (variant _ None)` also permits omission but requires the full option when supplied.
A local function value takes the full option positionally, as in `(let h run (h local (variant o/T Some read)))`.
A host call in the `None` arm still needs its own entry in the helper’s bound.
A returned closure can refer to the same row without granting permission to call either input during construction.
