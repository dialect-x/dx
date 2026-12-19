# Suspension, replies and switching

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Declare the payload with `tag` and pass matching arguments to `cont/suspend`.
A resume can end with one or more `(:on tag [payload ... rest] body)` clauses.
The first matching clause runs.
Its binders receive the payload in declaration order followed by the suspended continuation.
In the self-hosted compiler, each payload position accepts a [handler pattern](exceptions.md#handler-patterns).
The final continuation position takes a name, `_` or a [typed binding](#typing-a-captured-continuation).
Use `_` to discard a binding.

```dx
(tag yield [i32/T])
(fn/private work [] i32/T
  (do (cont/suspend yield 40) 2))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on yield [n rest] (+ n (cont/resume rest)))))
```

Here the handler receives `40`.
Resuming `rest` continues after the suspension and returns `2`, so `answer` returns `42`.
The handler may finish immediately or return the continuation from its enclosing function for later use.
Its body must produce the resumed computation’s result type or exit.
A normal return skips the clause.
Unmatched tags pass to an enclosing resume handler.
Resuming the captured continuation installs any handlers specified on that new resume.

## Typing a captured continuation

A bare name infers the tag replies as inputs and the resumed computation’s native results as outputs.
Use `(name Type)` to require a non-null continuation with a compatible signature.
An annotation can narrow the reply types or widen the result types while retaining every slot.
This also applies to `(_ Type)` when discarding the continuation.

```dx
(tag request [] non-null-funcref)
(fn/private answer [] i32/T 42)
(fn/private work [] i32/T
  (apply (ref/cast (FnRef i32/T) (cont/suspend request))))

(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on request [(rest (cont/T (FnRef i32/T) i32/T))]
      (cont/resume rest (ref/func answer)))))
```

Here the tag accepts any non-null function reference.
The handler can resume `rest` only with a callback that takes no arguments and returns an i32.
The callback returns 42 when `work` invokes it.

## Replying to a suspension

Write the reply type after the payload list.
It can be any type accepted in a Wasm tag payload.
For example, `(tag ask [i32/T] i64/T)` sends an i32 request to the handler.
The captured continuation takes one i64 argument.
That argument becomes the value of `cont/suspend` when execution continues.

```dx
(tag ask [i32/T] i64/T)
(fn/private work [] i32/T
  (+ 1 (i64/low-bits (cont/suspend ask 40))))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 1))))))
```

Here `rest` has type `(cont/T i64/T i32/T)`.
The handler sends back 41 and the resumed function returns 42.
To share the tag across Wasm instances, export it with `(export "ask" (tag ask))` and import it with `(import/tag ask "worker" "ask" [i32/T] i64/T)`.
Exception operations such as `throw` and `catch` require a tag without a reply type.

For two or more replies, put the types in brackets after the payload list.
Each type becomes a separate parameter of the captured continuation.
Import `std/pair` where you suspend.
A direct pattern consumes native results in order, including ignored fields.
Returning the reply as a value builds a right-nested pair.
For three replies, the pattern is `[a [b c]]`.

```dx
(import std/pair)
(tag ask [i32/T] [i64/T i32/T])
(fn work [] i32/T
  (let [a b] (cont/suspend ask 40)
    (- (i64/low-bits a) b)))
(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 4)) 2))))
```

Here the handler sends 44 and 2, and `work` returns 42.
The matching import is `(import/tag ask "worker" "ask" [i32/T] [i64/T i32/T])`.
Omit the reply for zero values and write a single type without brackets for one.
A `:switch` handler requires an empty payload.

## Raising an exception at the suspension point

Use `(cont/resume-throw k failed code)` to raise the exception tag `failed` with its declared payload inside the suspended computation.
A `try` around the original suspension can catch that exception.
To forward a previously caught exception with its original tag and payload, use `(cont/resume-throw-ref k original)`.

Both forms consume `k`.
They return the same result as normal resumption and accept trailing `(:on ...)` handlers for further suspensions.
The tagged form checks its operands against the exception tag’s payload.
The reference form accepts `exception` or `(Nullable exception)`.
Passing null traps at the instruction.
An ordinary parameter declared as `exception` still requires a non-null reference.
For portable builds using `cont/resume-throw-ref`, wasm-tools 1.264.0 assembles the emitted `resume_throw_ref` instruction.
Version 1.240.0 rejects it.

## Switching between continuations

Install a switch handler on a resume with `(:on tag :switch)`.
The tag takes no payload.
Its reply types must match the resumed continuation’s final results in number and order.
For example, `(tag done [])` matches `(cont/T [])`, while `(tag done [] [i32/T i64/T])` matches `(cont/T [i32/T i64/T])`.
The clause can appear alongside ordinary suspension handlers.

```dx
(tag handoff [] i32/T)
(fn/private peer [(back (cont/T i64/T i32/T))] i32/T
  (cont/resume back (i64/literal "40")))
(fn/private work [] i32/T
  (+ 2 (i64/low-bits (cont/switch (cont/new (ref/func peer)) handoff))))
(fn answer [] i32/T
  (cont/resume (cont/new (ref/func work)) (:on handoff :switch)))
```

`cont/switch` evaluates the target first, then its explicit arguments from left to right.
The peer receives those arguments followed by the captured outgoing continuation.
In the example, resuming `back` makes the switch expression evaluate to 40 and `answer` returns 42.
If the peer returns directly, its result goes to the enclosing resume.
The statements following the switch then remain suspended.

The parameter types of `back` determine the result of the switch expression independently of the final results.
For example, `(cont/T i32/T [i32/T i64/T])` sends one i32 back to the switch and eventually returns two results.
Zero parameters yield `unit/T`.
One yields that value.
Import `std/pair` for multiple values.
For example, three parameters of types A, B and C give `(pair/T A (pair/T B C))` and can be destructured with `[a [b c]]`.

Bind the result directly with `(let [a [b c]] (cont/switch peer handoff) body)` to receive all three values without allocating pairs.
With `[a rest]` the compiler constructs the inner pair for `rest`.
With `[a _]` it drops the last two replies.
Even `[_ _]` still evaluates the switch once.

The [switch fixtures](../../../../../tests/run-wasm.sh) validate a non-null typed function reference as a reply.
Wasmtime 48.0.11 panics on this signature even in a handwritten Wasm module.
Keep this case validation-only until the runtime can execute it.

Use wasm-tools 1.264.0 for portable builds containing `cont/switch`.
Version 1.240.0 encodes the instruction as 0xe5, which current Wasmtime decodes as `resume_throw_ref`.
dX checks for the current switch encoding, 0xe6, before writing a command binary.
