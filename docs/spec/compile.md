# Build-time constants

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md#compile-expression)

Use `(compile expr)` in a function, test or global initializer to evaluate a closed expression during a build.
The result keeps its dX type and becomes a constant in the emitted program.

```dx
(fn/private fib [(n i32/T)] i32/T
  (if (< n 2)
    n
    (+ (fib (- n 1)) (fib (- n 2)))))

; Returns the twentieth Fibonacci number.
(fn answer [] i32/T
  (compile (fib 20)))

(test "build-time Fibonacci" (= (answer) 6765))
```

Save this example as `fib.dx` and run `dx build --module fib.dx`.
The only function in the output returns `i32.const 6765`.
The private helper disappears because no runtime call needs it.
The [snapshot tests](../../tests/compile-snapshot.mjs) compare the entire module with a build of the literal.

## Checking

The result must be `i32/T`, `i64/T`, `f32/T`, `f64/T`, `bool/T` or `text/T`.
A computation can use records, arrays, closures, local mutation and recursive calls internally.
It may call ordinary functions and use definitions from imports.
It cannot capture a parameter, local value or type variable from outside the form.
For example, the checker rejects `(compile (fib n))` when `n` is a parameter of the enclosing function.

The [dependency check](../../compiler/staging.dx) follows function references and specialized trait implementations, including generated methods.
It rejects host imports, imported tags and access to runtime globals, linear memory and tables.
A dead branch or an operand following a definite exit cannot hide a forbidden dependency.
Runtime grants such as `--env` give the evaluator no additional permissions.

A closed computation can call a function stored in a mutable field because the checker sees every source of that value.
It checks both callbacks in this example, including the one that gets replaced.
Written [effect bounds](effect-inference.md) on functions and callback parameters still apply.

```dx
(struct Cell [(mut run (-> i32/T))])

(test "a build-time computation can replace a stored callback"
  (= 42 (compile
    (let cell (new Cell (lambda [] 1))
      (do
        (set cell run (lambda [] 42))
        (apply (get cell run)))))))
```

One computation can use a function containing another `compile` expression.
The inner value must be available first.
Ordinary recursion is valid, but a cycle between values is an error.
For example, `(fn n [] i32/T (compile (n)))` requires its own result.

`dx check`, editor queries and test listing perform static checks without running these computations.
A successful check can still fail to build if an expression traps or runs out of fuel.
A build must report a failure at the source expression even when its result would be unused at runtime.

## Global initializers

A [global](globals.md) can use a computed value as its initial value or as a constant operand.
An ordinary function call still needs `compile` to supply a constant.

```dx
(fn/private half [(n i32/T)] i32/T (i32/div n 2))
(global/private capacity i32/T (compile (half 84)))
(global/private (mut remaining) i32/T (global/get capacity))

(test "each instance starts with the computed capacity"
  (= 42 (global/get remaining)))
```

Each instance starts with the same computed value and owns its mutable cell.
The computation cannot read another global, even one initialized with `compile`.
Call a shared helper inside each computation or use an ordinary constant copy as in the example.

A record field, array element or signed word passed to `f32/from-bits` or `f64/from-bits` can also use a computed constant.
The compiler checks and evaluates the computation even if the global itself disappears from the output.

## Text values

A build-time computation can return up to 128 UTF-16 code units.
A supplementary character such as `🌍` takes two units.
A longer result fails during the build at the `compile` form, even when the application never calls its enclosing function.
The limit applies to each result independently.
Intermediate strings are subject to the ordinary [evaluation limits](#evaluation).

```dx
(import std/text)

(fn/private caption [(count i32/T)] text/T
  (text/format "Index of " count " entries"))

(global/private heading text/T (compile (caption 42)))

(test "the index heading is available at startup"
  (text/= (global/get heading) "Index of 42 entries"))
```

The emitted module uses the same literal pool as a handwritten string.
The [module checks](../../tests/commands/compile-values.sh) compare the Wasm bytes with the literal version after removing a helper used only during the build.
The evaluator preserves [all code units](../../tests/compile.test.dx), including zeros and isolated surrogates from packed arrays.
An operation inside the computation can still reject ill-formed text according to its own contract.

## Floating-point values

A computed float keeps its exact result bits, including the sign of zero.
For example, this [global](globals.md) holds the square root of 1,764.

```dx
(global/private root f64/T (compile (f64/sqrt (f64/literal 1764))))

(test "a computed floating-point initializer"
  (f64/= (global/get root) (f64/literal 42)))
```

The temporary module reinterprets the result as an integer of the same width.
The [evaluator](../guide/embedding.md#evaluate-build-time-values) returns those bits as a signed integer and the compiler emits a floating-point constant.
The [bit tests](../../tests/compile.test.dx) include a signaling NaN constructed by `f64/from-bits`.
An operation such as floating-point addition can change a NaN payload before the result is reinterpreted.
The bundled evaluator canonicalizes arithmetic NaNs.
A custom evaluator can produce a different NaN when Wasm permits a choice.

## Evaluation

The [emitter](../../compiler/emit.dx) builds a temporary module for each value using the same typed functions as ordinary code.
It excludes the program's start function, imports and runtime initialization.
The host executes a zero-argument export called `value` in a fresh instance.
After validating the reply, the compiler substitutes the typed literal before deciding which functions the final program needs.

Consecutive independent computations share one compiler pass.
For example, in `(compile (+ (compile 20) (compile 22)))` the two inner requests can travel together.
The outer request waits for both validated answers.
Each computation still runs in its own instance.
The compiler evaluates dependencies before the computations that need them.
Independent computations in the same initializer or function follow source order, including named record fields.

A build accepts up to 128 distinct computations.
The [command evaluator](../../tools/compile-evaluator.mjs), [native publisher](../../tools/scalar-host.h) and [portable evaluator shared by stdin builds and build sessions](../../tools/scalar-exchange.sh) use a separate Wasmtime process for each one, with no guest arguments, environment, preopened directories or host imports.
All three use the same [engine options](../../tools/scalar-options.txt) and typed wrappers.
The [native response reader](../../compiler/scalar-response.dx) checks the request identity and source snapshot before accepting the result.
On Linux amd64, `tools/build-host.sh` enables native evaluation for loose files with `dx run`, `dx build` and `dx build --module`.
The compiler returns the hashes of the source files it read alongside the generated Wasm.
The launcher checks the module and its hash before caching it for reuse.
For `dx build -` and `dx build --module -`, the launcher captures the source once and grants the compiler a private directory containing only that input.
The compiler reads it as `<stdin>` while the host uses the compiler's standard input for scalar replies.
The evaluator receives only the temporary computation module.
Without the native build host, the Linux amd64 relay uses Bash, a private FIFO and GNU coreutils including `timeout` and `od`.
The [packaged stdin checks](../../tests/scalar-stdin.sh) block Node and exercise nested expressions, imported values, traps, fuel exhaustion, timeouts and oversized output.
The compiler rejects a temporary module larger than 1 MiB.
The command imposes 16 million units of fuel, a three-second timeout, a 256 KiB Wasm stack and a 4 KiB output limit per evaluation.
It limits the GC heap and linear memory to 8 MiB each.
A timeout, exhausted limit or trap fails the build.

An [embedding host](../guide/embedding.md#evaluate-build-time-values) supplies its own evaluator explicitly.
The [adapter](../../compiler/adapter.dx) itself stays import-free.
Run `tests/commands.sh compile-values` to check scalar results, literal substitution, test discovery and the UTF-16 limit without Node.
Run [`tests/commands.sh compile-refresh`](../../tests/commands/compile-refresh.sh) for source edits, source maps, failed publication and recovery after fuel exhaustion.
Run [`tests/commands.sh compile-workspace`](../../tests/commands/compile-workspace.sh) to check dependency edits, sibling requests and replayed UTF-16 results without Node.
The [exchange fixture](../../tests/fixtures/compile-workspace/exchange.dx) checks the identity, snapshot and location of each request before Wasmtime executes its expression.
The [resident exchange checks](../../tests/commands/compile-session.sh) count private evaluations between public requests.
Run `tests/commands.sh compile-session` to check cache reuse, filtered test diagnostics and recovery after a source edit.
For the implementation checks, see the [language tests](../../compiler/compile-expression.test.dx), [exchange tests](../../compiler/compile-exchange.test.dx), [command tests](../../tests/compile-transport.mjs) and [host limits](../../tests/compile-evaluator.mjs).
