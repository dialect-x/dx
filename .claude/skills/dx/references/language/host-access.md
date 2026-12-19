# Host-access bounds

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Run [`dx effects FILE NAME`](../commands/grants.md#querying-host-access) on an unannotated function to see reachable imports and calls that still need a concrete target.

In the self-hosted compiler, put `:effects []` between the result type and the body of a named `fn` or `fn/private` to require host-independent execution.
To allow specific host calls, list the names of their `import/fn` or `import/values` declarations.
An empty list disallows all host calls.
An unannotated function can call the host and is checked transitively when a bounded caller uses it.

```dx
(import std/cli)
(import std/text)

(fn edit [(input text/T)] text/T :effects []
  (text/replace input "a" "b"))

(fn main [] unit/T
  (cli/print (edit "abc")))
```

Here `main` can print the result while `edit` must stay independent of the host.
Moving a file read into a helper called by `edit` fails both `dx check` and `dx build`.
The diagnostic points to `:effects` and shows a path such as `edit -> helper -> cli/read-file-text -> cli/read-file-text-at -> cli/open-file -> cli/path-open -> wasi_snapshot_preview1.path_open`.

For example, this command allows the monotonic clock import reached through `timer/now`.

```dx
(import std/clock :as timer)

(fn main [] unit/T :effects [timer/read-nanoseconds]
  (do (timer/now) ()))
```

Save it as `timer.dx` and run `./dx run --allow-clock timer.dx`.
The launcher still requires the runtime grant.
The bound names the imported operation, so listing the ordinary helper `timer/now` is an error.
Qualify names through the same namespace aliases used in the body.
Two declarations with the same external module and field are distinct.
Each declaration can appear only once in a bound.
Unused entries do not keep imports alive in a command.

The checker follows resolved calls across namespaces, immutable aliases and recursive groups.
A caller must allow the imports its callees actually reach, even when a callee declares a wider bound.
When a helper calls a callback parameter, passing a known function lets the checker follow that function through the helper.
An `if` expression can choose between callbacks at runtime.
Here `array/map` can call either `clean` or `keep` because the checker can verify both functions.

```dx
(import std/array)
(import std/text)

(fn clean [(s text/T)] text/T
  (text/replace s "a" "b"))

(fn keep [(s text/T)] text/T s)

(fn edit [(items (array/T text/T)) (flag bool/T)] (array/T text/T) :effects []
  (let transform (if flag clean keep)
    (array/map items transform)))
```

Replacing either branch with a file-reading callback fails the check because `flag` can take either value.
When the condition has a known final boolean, only the selected callback contributes its invocation effects.
For example, `(let f (if true local read) (f))` requires only the effects of `local`.
The same rule applies when passing the selected callback to a parameter with an effect bound.
Passing `read` directly to a host-independent parameter still fails, even if its body ignores the argument.

For direct calls inside an `if`, the effect checker can exclude an arm when the condition has a known final boolean.
For example, `(if (do (tick) false) (read) 3)` needs permission for `tick` alone.
Both arms still have to satisfy their types and callback contracts.
In `(select (read) 3 false)` both values run, so `read` requires permission.

A `match` expression can also select a callback.
The checker follows each arm’s result through local bindings and the last expression in a `do` sequence.
It checks the input, guards and earlier expressions for host calls even if the selected callback is never invoked.

Use `(select left right flag)` when both expressions should run before testing the flag.
For example, `(apply (select (make-left) (make-right) flag))` calls both constructors in order and then invokes one callback.
Discarding the selection still calls both constructors.
For `(apply (select local read true))`, evaluation obtains both function values and invokes only `local`.
Use `(apply (if flag (make-left) (make-right)))` to run only the selected constructor.
Both forms check the possible host access of either callback when invoked.

Each call is checked with its own callback arguments, including calls that forward them through another helper or reorder them by label.
A helper can accept a function without invoking it.
