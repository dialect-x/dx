# Generic helper contracts

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

```dx
(fn/private (invoke A) [(f (-> A))] A (f))
(fn/private (use A) [(k (-> (-> A) A :effects [(row 0)])) (f (-> A))] A
  :effects [(call f)]
  (k f))
(fn yes [] bool/T true)
(fn three [] i32/T 3)
(fn run [] i32/T :effects []
  (if (use invoke yes) ((use i32/T) invoke three) 0))
```

Here `(row 0)` refers to the first input of `k`.
The bound `(call f)` lets `use` inherit the effects of its own second parameter.
Each call specializes the value type and the host row independently.
A bare type variable cannot be a row position.
If a generic result contains a callback, invoking it still requires proof of its effects.

The self-hosted compiler also accepts a name in the helper’s own signature.

```lisp
(fn (use A) [
  (k (-> (-> A :effects [(row E)]) A :effects [(row E)]))
  (f (-> A :effects [(row E)]))]
  A :effects [(row E)]
  (k f))
```

Inside `k`, the inner `E` refers to position zero of `k`.
Outside `k`, the outer `E` refers to position one of `use`, which is `f`.
Renaming the two inner occurrences together leaves the outer row unchanged.
A helper with local binders cannot draw permissions from an enclosing row by name.
A name can span several callback inputs within the same arrow.
Listing that name alongside a numeric row for one of those positions would grant the same permission twice and is rejected.

Use a generic type alias to share the contract between parameters in the self-hosted compiler.

```lisp
(type/alias (Helper A) (-> (-> A :effects [(row E)]) A :effects [(row E)]))

(fn (invoke A) [(f (-> A))] A (f))
(fn (use A) [(k (Helper A)) (f (-> A))] A :effects [(call f)]
  (k f))

(fn local [] i32/T 42)
(fn run [] i32/T :effects [] (use invoke local))
```

Here `Helper A` permits the supplied function to invoke its callback.
Any additional host import must appear in the alias body.
An import in the alias always refers to the declaration visible where the alias was defined.
Another namespace can forward the contract with `(type/alias (T A) (api/Helper A))`.
Use `dx type` on the alias name to inspect the expanded arrow and `dx definition` to find the declaration.

Use helper contracts with callback positions on checked parameters or direct results.
A typed local binding can use the same alias for a parameter or narrow the permissions of the original function.
An alias for a [result or standard option](callback-bounds.md) can declare fixed permissions.
Write a dependency on an enclosing parameter directly in the function’s return type.
Use fixed contracts on record fields and enum payloads as well.
The compiler rejects contract aliases inside arbitrary generic containers.

Pass a named function, an inline lambda or a locally bound lambda.
Only the lambda’s own parameter `f` receives the callback permission.
A call to a captured function still needs to fit the fixed imports on the helper.

In `extracted`, the same local helper receives a host-independent callback in `offline` and a reading callback in `online`.
Every use of `repeat` must pass the check at its own argument position.
Local aliases work too.
Any host call that initializes the binding still counts even if the receiver ignores the helper.

In `mixed`, the checker follows the direct call to `repeat` with `read` bound to `f`.
The call through `offline` still uses the declared row and needs no host imports.
The order of the two calls does not matter.

You can choose a helper with `if`, `select` or `match` before passing it to a checked parameter.
For example, `(offline (if flag repeat (lambda [(f (-> i32/T))] (f))))` checks both helpers against the same row.
The caller still accounts for host calls in the condition, guards and expressions that prepare either helper.
You can also call the chosen helper directly.
In `(let g (if flag repeat once) (g read))`, the checker follows both possible calls with `read` as the callback.
Passing `repeat` to `offline` elsewhere does not change the callback at this call site.
An unrelated escape can still produce an unresolved indirect call.

If every possible helper leaves a callback parameter unread, passing a lambda there does not require permission for its body.
The same rule applies to a nullable closure and to standard options around either form.
For an unread parameter `(f (Nullable (-> i32/T)))`, passing `(ref/nullable (lambda [] (read)))` does not call `read`.
Passing `(ref/nullable (do (read) (lambda [] 0)))` still calls `read` to prepare the argument.
For an unread parameter `(f (option/T (-> i32/T)) :optional)`, the call `(skip :f (lambda [] (read)))` needs no access to `read`.
An explicit `(variant _ Some (lambda [] (read)))` passed to a required option works the same way.
The checker follows named dX functions across imports, local lambdas and choices between them.
It needs a checked body for each target and applies this proof to [supported data types](shared-rows.md#values-in-callback-rows) and callbacks over those types.
For example, `(let skip (lambda [(f (-> i32/T))] 0) (skip (lambda [] (read))))` needs no access to `read`.
Passing `(do (read) (lambda [] 0))` still calls `read` while preparing the argument.
A reference to `f` inside a nested closure counts as a read.
The checker still enforces explicit callback contracts independently of this rule.

For example, the following call returns the original point without reading from the host.

```dx
(import/fn read "env" "read" [] i32/T)
(struct Point [(x i32/T)])
(fn/private skip [(p Point) (f (-> Point Point))] Point p)
(fn run [(n i32/T)] i32/T :effects []
  (get (skip (new Point n) (lambda [p] (new Point (read)))) x))
```

Changing the body of `skip` to `(f p)` requires `run` to allow `read`.

List each callback the helper may invoke on its outer arrow.
Count every input from zero, including scalars.

```dx
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)

(fn/private sample [(combine (-> (-> i32/T) i32/T (-> i32/T) i32/T :effects [(row 0) (row 2)]))] i32/T
  :effects [read tick]
  (combine read 3 tick))

(fn total [] i32/T
  :effects [read tick]
  (sample (lambda [left n right] (+ n (+ (left) (right))))))
```

Here `(row 0)` covers `left` and `(row 2)` covers `right`.
Position one is the integer `n`, so `(row 1)` would be an error.
Removing `(row 2)` would forbid invoking `right` even though `sample` allows `tick`.
Write each position once in any order.
Type queries list fixed imports first and sort positions numerically.

A typed local alias can restrict which callbacks a helper may invoke.

```dx
(import/fn read "env" "read" [] i32/T)
(fn local [] i32/T 3)
(fn/private use [(k (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0) (row 1)]))] i32/T
  (k local read))
(fn root [] i32/T :effects []
  (let (safe (-> (-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0)]) i32/T)) use
    (safe (lambda [x y] (x)))))
```

Here `safe` requires a helper that can invoke only its first callback.
The checker accepts `root` because that callback is `local`.
Changing `(x)` to `(y)` violates the alias contract.
The original `use` still accepts helpers that invoke either callback.
Each alias can remove permissions from the previous bound but cannot add a callback position or host import.

## Returning a helper

Use a helper as the direct result when the caller will supply a fresh callback at each use.
For example, a sampler can choose whether to add two measurements together.
Building the sampler needs no host access.
Each call inherits the host effects of the measurement passed to that call.

```dx
(type/alias Sampler (-> (-> i32/T :effects [(row E)]) i32/T :effects [(row E)]))

(fn sampler [(twice bool/T)] Sampler :effects []
  (lambda [measure]
    (if twice (+ (measure) (measure)) (measure))))

(test "a sampler accepts a different measurement on each call"
  (let sample (sampler true)
    (= (+ (sample (lambda [] 3)) (sample (lambda [] 7))) 20)))
```

Writing `(-> (-> i32/T) i32/T :effects [(row 0)])` directly as the result gives the same contract.
The zero counts from the first input of the returned helper.
The type query marks that input with its own `(row 0)`.
A local binder such as `E` also takes precedence over an enclosing row of the same name.
A returned arrow without local binders or numeric positions can still depend on the producer’s parameters.
To combine the two, name the producer’s parameter explicitly with `(call save)`.
Each invocation then includes the effects of both the saved callback and the new task.

```dx
(fn/private (observe A) [(save (-> A unit/T))]
  (-> (-> A) A :effects [(call save) (row 0)]) :effects []
  (lambda [task]
    (let value (task)
      (do (save value) value))))

(test "an observer saves the result of each task"
  (let/* [
    (latest (array/literal i32/T 0))
    (run (observe (lambda [(value i32/T)] (array/set latest 0 value))))]
    (and (= (run (lambda [] 3)) 3)
      (= (array/get latest 0) 3)
      (= (run (lambda [] 7)) 7)
      (= (array/get latest 0) 7))))
```

The [type query](../../../../../docs/spec/helper-positions.md#rows-on-returned-helpers) shows `(call 0) (row 0)` on the returned arrow.
The first zero counts from the parameters of `observe` and the second from the inputs of `run`.

A helper can also accept a fallback that its contract leaves outside the row.
With `choose` typed as `(-> (-> i32/T) (-> i32/T) i32/T :effects [(row 0)])`, the call `(choose local (lambda [] (read)))` needs only the effects of `local`.
Passing `(do (read) (lambda [] 0))` as the fallback still needs permission for `read` because setup runs before the call.
The same callback passed as the first argument contributes its effects even if the helper ignores it.
When a returned helper also depends on a captured callback, the checker can still defer a fallback that its lambda never reads.
If its producer chooses a lambda with `if`, `select` or `match`, every possible lambda must leave that same parameter unread.
Passing the fallback to a captured callback keeps the fallback’s effects in the check.

Even without an effect bound on the returned arrow, the checker can prove that an inline fallback stays unused.
For example, constructing `cached` and calling its result both leave the host untouched.

```dx
(import std/cli)

(fn/private cached [(value i32/T)] (-> (-> i32/T) i32/T) :effects []
  (lambda [fallback] value))

(fn/private lookup [] i32/T :effects []
  (let read-value (cached 42)
    (read-value (lambda [] (do (cli/println "miss") 0)))))

(test "a cached value leaves its fallback unused"
  (= (lookup) 42))
```

Moving the print before the lambda runs it while preparing the argument and requires permission to write.
A read of `fallback` inside a nested closure also prevents this proof.

A captured flag can also decide which callback a returned helper invokes.
With a known flag the checker follows the selected target.
With a flag supplied by the caller it keeps both targets unless it can prove the value.

```dx
(import std/cli)

(fn/private prefer [(first bool/T)] (-> (-> i32/T) (-> i32/T) i32/T) :effects []
  (lambda [x y] (if first (x) (y))))

(fn/private hit [] i32/T 42)
(fn/private miss [] i32/T (do (cli/println "miss") 0))

(fn/private fetch [] i32/T :effects []
  (let pick (prefer true)
    (pick hit (lambda [] (miss)))))

(test "a captured flag can rule out a host call"
  (= (fetch) 42))
```

Changing `true` to `false` makes `fetch` call `miss` and requires permission to write.
The checker can leave the inline callback unused because the captured parameter `first` is known to be true.
Any setup that runs before creating the callback still needs permission.

A producer can also choose the lambda before returning it.
For example, this version of `prefer` makes the same choice at construction time.

```dx
(fn/private prefer [(first bool/T)] (-> (-> i32/T) (-> i32/T) i32/T) :effects []
  (if first
    (lambda [x y] (x))
    (lambda [x y] (y))))

(test "choosing a lambda defers its callback until invocation"
  (let choose (prefer false)
    (= (choose (lambda [] 1) (lambda [] 42)) 42)))
```

Both versions have the same effect checks when the flag is a direct Boolean parameter.
An unknown flag keeps both callback targets.

With `select`, both operands and the flag run before the choice.
When both operands are lambdas, creating them leaves their bodies for the eventual call.

```dx
(import std/cli)

(fn/private choose [(first bool/T) (hit (-> i32/T)) (miss (-> i32/T))] (-> i32/T) :effects []
  (select (lambda [] (hit)) (lambda [] (miss)) first))

(fn/private fetch [] i32/T :effects []
  (apply (choose true (lambda [] 42) (lambda [] (do (cli/println "miss") 0)))))

(test "an eager choice calls only the selected closure"
  (= (fetch) 42))
```

Moving the print into the expression that constructs the second operand would require permission even with a true flag.
The checker can also follow the chosen callback through setup in `do`, `let` or `let/*`.
For example, replacing `first` in the `select` with `(do (cli/println "choosing") first)` requires permission for that print even when the caller discards the result.
When the caller passes a known flag to `choose`, invoking its result still uses only the chosen callback.

A generic identity such as `(fn (pass A) [(value A)] A value)` preserves this result.
If `(pass choose)` returns the helper unchanged, its unused fallback can still be an inline callback.
This also works when a local name refers to the factory or a wrapper returns the helper with an ordinary arrow type.
For example, `(fn pass [(h Pick)] Pick (let saved h (do (tick) saved)))` preserves the proof even if `Pick` omits the effect bound.
The checker follows immutable copies of `h` through `let` and `do`.
Calling `pass` still needs permission for `tick` and for any effects of evaluating its arguments.

A wrapper can choose a helper with `if`, `select` or `match`.
For example, `(fn (pick A) [(flag bool/T) (left A) (right A)] A (if flag left right))` lets you defer the fallback when both helpers ignore it.
Writing the body as `(do (if flag (return left) ()) right)` has the same requirement.
An early return in a condition, binding or match guard can also choose a helper.
If either helper might use the fallback, its effects count.
The checker also checks the condition, any guards and the setup of both arguments.
