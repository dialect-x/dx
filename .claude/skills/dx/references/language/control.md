# Bindings, conditionals and unused values

[Documentation](../../../../../docs/index.md) · [Language and host effects](../language.md) · [Glossary](../../../../../docs/glossary.md)

Use `(if/let pattern value then else)` in the self-hosted compiler when one pattern selects the successful branch.
The compiler evaluates `value` once and runs only the selected branch.
Names introduced by the pattern are visible only in `then`.

```dx
(fn first-or [(values (array/T i32/T)) (fallback i32/T)] i32/T
  (if/let (:array first :rest) values
    first
    fallback))
```

This works like `(match value (pattern then) (_ else))`, including type inference between branches.

Add `:when` after the value to test the new bindings before choosing a branch.

```dx
(fn first-positive-or [(values (array/T i32/T)) (fallback i32/T)] i32/T
  (if/let (:array first :rest) values :when (> first 0)
    first
    fallback))
```

The guard runs only if the pattern matches and must produce `bool/T` or terminate control flow.
An empty array skips the guard and a nonpositive first element fails it.
Both cases select the fallback in the outer scope.
A guarded wildcard leaves the fallback reachable.
Use `_` for a catch-all arm or `(:as _ value)` to bind the whole matched value.
A bare variable name in the arm's pattern position produces `unsupported match pattern`.

Without a guard, a pattern that always matches makes the fallback unreachable and the compiler reports the error at the fallback expression.
Use `let` for unconditional destructuring.

Commands type-check both branches of an `if` before selecting the arm of a literal `true` or `false` condition.
A comparison of two known `i32/T` values also gives a constant condition.
This includes signed and unsigned comparisons and values from folded literal text operations.
For example, `(if (= (text/code-unit-length "A🙂") 3) 42 (unused))` returns 42 without calling `unused`.
Binding the length to a local first gives the same result.
Comparisons and literal text indices can use known integers through immutable aliases and closure captures.
Dynamic uses still share the stored value, and an out-of-range index still traps.
An import used only in the other arm is unnecessary at runtime.
In `(apply (select local read true))`, a command can omit the import for `read` if no other code needs it.
Setup still runs in order, so `(apply (select local (do (tick) read) true))` calls `tick` before invoking `local`.
In commands, `and` stops at a known `false` and `or` stops at a known `true`.
For example, `(and (observe) false (missing))` still calls `observe` once and needs no host import for `missing` if that is its only use.
An unconditional exit also removes the remaining operands.
A `while` with a known false condition needs no code for its body.
If the test ends in a known `false`, the effect checker counts calls in the test and skips calls in the body.
For example, `(while (and flag (do (tick) false)) (send))` needs permission for `tick` alone.
The command still evaluates the test once and preserves any trap, return or jump to an enclosing loop.
The checker still validates all operands and the loop body.
The compiler also removes local slots and closure fields needed only by the discarded arm, including captures forwarded through nested lambdas.

Use `(if/likely condition consequent alternative)` or `if/unlikely` when the condition is expected to be true or false, respectively.
Both have the typing and evaluation rules of `if`.
The self-hosted compiler accepts an optional [frequency byte](../wasm-interop/hints.md#conditional-frequency) before the condition on all three forms.
The portable Wasm binary carries a `metadata.code.branch_hint` entry at each surviving hinted `if` opcode.
Runtimes may ignore this metadata.

In commands an unread local can disappear along with a literal, alias, function reference or closure stored in it.
The compiler still checks the initializer.
A command can also omit scalar operations whose results are discarded and which cannot trap or cause effects.
This includes wrapping integer arithmetic, bit operations, comparisons, floating-point arithmetic and saturating conversions.
For example, `(do (+ (observe 1) (* 2 (global/get n))) ())` compiles like `(do (observe 1) ())`.
The call still runs once.
The addition and multiplication disappear along with the local global `n` if nothing else needs it.

The same rule applies to the final expression of a discarded `do`, `let` or `let/*`.
In `(do (do (observe 1) (+ 2 (global/get n))) ())`, only the call needs to run.
Earlier statements keep their order, including writes and any initializers needed by the remaining code.

For an ignored runtime `if`, the compiler can discard unused arithmetic in each arm independently.
In `(do (if flag (+ 2 (global/get n)) (* 3 (observe 1))) ())`, only a false flag invokes `observe`.
The addition, multiplication and read of `n` disappear.
If both arms contain only skippable scalar calculations, the branch and its hint disappear too.
This applies recursively to nested conditionals.
Observable calls and possible traps in the condition still execute once when control reaches that conditional.
For example, ignoring the value of `(if flag (if (ready) 1 2) 3)` keeps the call to `ready` guarded by `flag`.

A command that immediately unwraps a fresh `Some` with `try/option` or a fresh `Ok` with `try/result` can use the payload directly.
The compiler still checks the fallback or mapper.
Imports used only by that skipped branch need no host binding.
The payload still runs once, including any side effects and traps.

The same optimization applies to [lazy defaults](../standard-library/results.md) on a fresh `Some` or `Ok`.
A computed callback still runs its construction effects after the payload.
For a fresh `None` or `Err`, the compiler can call a literal fallback lambda directly and pass captures as ordinary arguments.
The error payload is evaluated first.
When the outcome is known only at runtime, the command saves the input once and branches on its tag.
A literal fallback still needs no closure allocation.

When the input is a fresh `None` or `Err`, a command can also omit the rest of a binding sequence or strict call after propagation.
Earlier arguments, the error payload and any fallback or mapper still run in source order.
The skipped expressions must type-check against the declared success type.
A failure inside an immediate lambda returns from that lambda, so its caller can continue.

A discarded `new` or `variant` needs no fresh object.
For example, given `(struct Point [(x i32/T) (y i32/T)])`, discarding `(new Point {y (observe 1) x (observe 2)})` still calls the host with 1 before 2.
A trap or early return in a field stops evaluation of later fields.
Two live allocations with identical contents still have distinct identities under `ref/same`.

Commands can discard an unused field read from a non-null record, including packed and mutable fields.
The receiver still evaluates for effects and possible traps.
For example, discarding `(get (ref/require-non-null p) x)` still traps on null.

The same rule covers unused `array/length`, `byte-array/length` and `text/code-unit-length` results.
For example, discarding `(text/code-unit-length (array/get names i))` still checks the index and traps if it is out of range.

A command can also omit a direct call whose result is unused when the compiler proves the callee terminates without effects or traps.
This works through acyclic calls to named functions and known local lambdas.
The compiler checks every initializer in `let` and `let/*`, every statement in `do`, return operands and both arms of a dynamic conditional.
It can discard local stores confined to the call.
Writes to globals, arrays and shared records remain observable, including through captures.
For example, given `(fn inc [(n i32/T)] i32/T (+ n 1))`, discarding `(inc (observe 1))` still evaluates the host call `(observe 1)` exactly once.
Another use of `inc` or an explicit export can keep its definition in the binary.

Host calls, recursive calls and potentially trapping operations such as integer division, remainder and non-saturating float-to-integer conversions execute in source order even when the result is ignored.
An unused closure can disappear while an earlier call that produced a captured value still runs.
