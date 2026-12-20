# Fixed bounds on callback parameters

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Put `:effects []` inside a required callback parameter’s arrow when the helper must only accept callbacks that can run without host access.
The outer `:effects []` checks the helper’s own body.

```dx
(fn/private (twice A) [(f (-> A A :effects [])) (x A)] A :effects []
  (f (f x)))

(fn add-offset [(offset i32/T)] i32/T :effects []
  (twice (lambda [n] (+ n offset)) 40))
```

Here `add-offset` returns 42 when the offset is 1.
The lambda captures an integer and needs no host permission.
A function that reads a clock would fail at the call to `twice`, even if its caller could read the clock.
The checker also rejects an unrestricted callback parameter whose target is unknown.
An argument expression can read a value from the host before constructing a callback if the caller has that permission.

To let a callback use specific imports, list them on its arrow.

```dx
(import/fn read "env" "read" [] i32/T)

(fn/private invoke [(f (-> i32/T :effects [read]))] i32/T :effects [read]
  (f))

(fn from-host [] i32/T :effects [read]
  (invoke read))

(fn local [] i32/T :effects []
  (invoke (lambda [] 42)))
```

The inner `[read]` limits what `f` can call.
The outer `[read]` accounts for invoking `f` in `invoke`.
The concrete call in `local` needs no host access.
A callback using another import fails even when the caller can use that import or the helper ignores the callback.
Import the same declaration to share a permission across files.
Declaring the same host module and field again creates a separate permission.

Use `FnRef` for a typed native callback and `ref/func` to supply a named function.

```dx
(import/fn read "env" "read" [] i32/T)

(fn/private invoke [(f (FnRef i32/T :effects [read]))] i32/T :effects [read]
  (apply f))

(fn local [] i32/T 42)

(fn run [(flag bool/T)] i32/T :effects [read]
  (invoke (if flag (ref/func local) (ref/func read))))
```

Both choices have the expected signature and fit the permission list.
Changing the callback bound to `:effects []` rejects the `read` choice.
For multiple native results, write the result slots before the bound as in `(FnRef [i32/T i32/T] :effects [fetch])` and pass `(ref/values fetch)`.
Keep the precise reference type until the checked call.
A runtime cast can recover a signature but cannot establish a host permission.

For a [nullable callback](forwarding.md#passing-a-nullable-callback), write the bound on the closure or native reference inside `Nullable`.
The alias can name the callback or the whole nullable type.

```dx
(type/alias Pure (-> i32/T :effects []))

(fn/private run [(f (Nullable Pure) :default (ref/null _))] i32/T :effects []
  (match f
    ((non-null task) (task))
    (null 0)))

(fn/private answer [] i32/T 42)

(test "a nullable callback with a fixed bound accepts a local function or null"
  (and (= (run (ref/nullable answer)) 42)
    (= (run (ref/null _)) 0)
    (= (run) 0)))
```

Use `ref/nullable` to wrap a closure.
A matching native reference can also pass directly to a nullable `FnRef` parameter.
A null value contributes no callback effects.
A [null default](arguments.md#parameter-defaults) keeps the bound on every supplied callback.
An argument expression that constructs the value still needs its own permissions.

For a callback that can be absent, put the bound on the callback inside the standard option.

```dx
(import std/option)
(import/fn read "env" "read" [] i32/T)

(fn/private use [(callback (option/T (-> i32/T :effects [read])) :optional)] i32/T :effects [read]
  (match callback
    ((Some f) (f))
    ((None) 0)))

(fn skip [] i32/T :effects [] (use))
(fn run [] i32/T :effects [read] (use :callback read))
```

Here `(apply use (variant option/T Some read))` matches the labeled call.
With `:default (variant _ None)` in place of `:optional`, you can still write `(use)`.
Supply a full option when giving an argument, as in `(use :callback (variant option/T Some read))`.
With neither modifier, the full option is required.
An omitted callback or a known `None` cannot invoke a host function.
Constructing the option can still perform host calls.
The checker verifies every possible payload even when the helper ignores its argument.

You can put the callback inside several standard options.
Each layer can represent a separate decision.
For example, omitting a hook can inherit a default while supplying `None` disables it.
A direct call with `:optional` supplies the outermost wrapper, so the caller passes the inner option.
An `apply` call takes the full nested value.

```dx
(import std/option :as o)

(type/alias Hook (o/T (o/T (-> i32/T :effects []))))

(fn/private choose [(hook Hook :optional)] i32/T :effects []
  (match hook
    ((None) 10)
    ((Some (None)) 0)
    ((Some (Some f)) (f))))

(test "a nested option distinguishes inherited, disabled and supplied hooks"
  (and (= (choose) 10)
    (= (choose :hook (variant _ None)) 0)
    (= (choose :hook (variant _ Some (lambda [] 42))) 42)))
```

A required `result/T` parameter can carry a bounded closure or native reference in either `Ok` or `Err`.
The other case can carry [data](shared-rows.md#values-in-callback-rows) or another callback with a fixed bound or a named row.
The caller checks every possible callback even if the helper ignores the parameter.
Constructing the data case needs no callback proof, though its own host calls still count.

```dx
(import std/result :as r)

(type/alias (Task A) (r/T (-> A :effects []) i32/T))

(fn/private resolve [(task (Task i32/T))] i32/T :effects []
  (match task
    ((Ok run) (run))
    ((Err code) code)))

(test "a result carries a host-independent task or an error code"
  (and (= (resolve (variant _ Ok (lambda [] 42))) 42)
    (= (resolve (variant _ Err 5)) 5)))
```

You can wrap a result with fixed callback bounds in one or more standard options.
The same type can describe an argument, return value, record field or enum payload.
Each `Some` exposes one layer and only the selected result case supplies the callback.
The caller still checks every possible value before passing or storing it.

```dx
(import std/option :as o)
(import std/result :as r)

(type/alias Task (r/T (-> i32/T :effects []) (FnRef i32/T :effects [])))

(fn/private backup [] i32/T 7)

(fn/private choose [(task (o/T Task) :optional)] i32/T :effects []
  (match task
    ((None) 0)
    ((Some (Ok run)) (run))
    ((Some (Err recover)) (apply recover))))

(test "an optional result supplies the selected callback or no work"
  (and (= (choose) 0)
    (= (choose :task (variant _ Ok (lambda [] 42))) 42)
    (= (choose :task (variant _ Err (ref/func backup))) 7)))
```
