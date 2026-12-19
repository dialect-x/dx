# Wasm interfaces and optimization hints

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

dX emits retained host imports in declaration order across functions, globals, tags, tables and memories.
Dependencies contribute their imports before their callers and a shared dependency contributes them once.
Each kind has an independent Wasm index space.
A JavaScript host getter can observe the lookup order, even when several declarations request the same module and field.

A command checks every `import/fn` and `import/values` declaration, then drops unused function imports.
A reference inside an unreachable function does not require the host to provide that function.
Live initializers, active and passive table entries, exported aliases and live callbacks can keep imports reachable.
Host getters for removed imports do not run.
Use an explicit `start` function for required startup effects.
Library builds retain all declared imports.

## Function priorities

A function can suggest compilation order and expected execution frequency to engines that implement [WebAssembly compilation hints](https://github.com/WebAssembly/compilation-hints/blob/main/proposals/compilation-hints/Overview.md#compilation-priority).
Write `:priority [compilation]` or `:priority [compilation optimization]` after the result type and any `:effects` clause.
Use unsigned decimal integers from 0 through 4294967295 without leading zeros.

```dx
(fn/private adjust [(value i32/T)] i32/T :effects [] :priority [1 10]
  (+ value 1))

(fn run [] i32/T :priority [0]
  (adjust 41))
```

Lower compilation values request earlier compilation.
Lower optimization values suggest hotter code.
Omit the second value when you have no estimate.
The program returns 42 even on an engine that ignores the hint.

Each emitted specialization receives the function’s priority.
A priority never makes a function reachable.
The self-hosted compiler omits the custom section when no annotated functions remain.

## Call frequency

Wrap a call in `(call/frequency byte (function arguments ...))` to give the engine a frequency estimate relative to the enclosing function.
The [instruction frequency encoding](https://github.com/WebAssembly/compilation-hints/blob/main/proposals/compilation-hints/Overview.md#instruction-frequencies) uses a logarithmic scale.
A value of 32 means about once per invocation, 31 means half as often and 33 means twice as often.
The self-hosted compiler accepts a raw decimal byte from 0 through 255 for round trips.

```dx
(fn/private inc [(n i32/T)] i32/T (+ n 1))

(fn run [] i32/T :priority [2]
  (call/frequency 32 (inc (call/frequency 32 (inc 40)))))
```

The inner call executes first and the outer call can use a tail call.
Both still count toward effect checking, including when the frequency byte is zero.
A call removed by optimization leaves no hint.
The annotation also accepts a local closure call, `apply`, `table/call` or `table/call-values`.
For example, `(call/frequency 16 (apply callback x))` marks the invocation after evaluating the callback and arguments in their usual order.
Each annotated invocation keeps its own hint even in a long chain of callback applications.
Primitive operators cannot carry this annotation.

## Predicted call targets

Use `call/targets` to describe the functions that an indirect invocation is likely to reach.
Each entry pairs a function name with a whole percentage from 0 through 100.
The total can be less than 100 when some targets are unknown.

```dx
(table t funcref 2)
(elements t 0 [inc dec])
(fn/private inc [(x i32/T)] i32/T (+ x 1))
(fn/private dec [(x i32/T)] i32/T (- x 1))
(fn run [(slot i32/T)] i32/T
  (call/targets [(inc 75) (dec 25)] :frequency 32
    (table/call t slot [i32/T] i32/T 41)))
```

Slot zero returns 42 and slot one returns 40.
The percentage describes a function, so swapping the table entries changes which slot selects that function.
The runtime always dispatches through the actual slot or reference.

Use a nonempty list of distinct monomorphic declarations with the invocation’s exact signature.
The self-hosted compiler accepts calls through `FnRef`, `table/call` and `table/call-values`.
A direct call or an ordinary closure cannot carry target predictions.
For a combined hint, put the optional `:frequency` byte after the list.
It estimates the total frequency of the invocation independently of the target percentages.

Predictions introduce no executable calls or host permissions.
The compiler drops a target that would otherwise be absent from the module.
It preserves the remaining percentages without rescaling them.
If no targets survive, the optional frequency can still appear on the call.

## Conditional frequency

Use `(if :frequency 16 condition yes no)` to estimate how often the conditional executes.
Use `(if/likely :frequency 16 condition yes no)` when the condition is usually true on those visits.
Use `if/unlikely` when it is usually false.
The [frequency byte](#call-frequency) and the branch direction occupy separate sections at the same instruction offset.
A folded conditional leaves neither hint.

## Loop frequency

Use `(while :frequency 32 condition body)` to attach a raw frequency byte to the Wasm loop instruction.
For a named loop, place the label first as in `(while :outer :frequency 32 condition body)`.
The annotation uses the [call frequency encoding](#call-frequency) and leaves the condition, branch targets and effects unchanged.
The shorter form `(while :frequency true (break :frequency))` still names a loop `frequency`.
