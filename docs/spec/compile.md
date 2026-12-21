# Build-time scalar values

[Specification](../../spec.md) · [Iteration and execution](index.md#iteration-and-execution) · [Glossary](../glossary.md#compile-expression)

Use `(compile expr)` in a function or test to evaluate a closed expression during a build.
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

The result must be `i32/T`, `i64/T` or `bool/T`.
A computation can use records, arrays, closures, local mutation and recursive calls internally.
It may call ordinary functions and use definitions from imports.
It cannot capture a parameter, local value or type variable from outside the form.
For example, the checker rejects `(compile (fib n))` when `n` is a parameter of the enclosing function.
Global initializers require their usual constant expressions.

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

## Evaluation

The [emitter](../../compiler/emit.dx) builds a temporary module for each value using the same typed functions as ordinary code.
It excludes the program's start function, imports and runtime initialization.
The host executes a zero-argument export called `value` in a fresh instance.
After validating the reply, the compiler substitutes the typed literal before deciding which functions the final program needs.

Consecutive independent computations share one compiler pass.
For example, in `(compile (+ (compile 20) (compile 22)))` the two inner requests can travel together.
The outer request waits for both validated answers.
Each computation still runs in its own instance.
The compiler keeps dependency order so a later failure cannot hide an earlier one.

A build accepts up to 128 distinct computations.
The [command evaluator](../../tools/compile-evaluator.mjs) uses a separate Wasmtime process for each one, with no guest arguments, environment, preopened directories or host imports.
The compiler rejects a temporary module larger than 1 MiB.
The command imposes 16 million units of fuel, a three-second timeout, a 256 KiB Wasm stack and a 4 KiB output limit per evaluation.
It limits the GC heap and linear memory to 8 MiB each.
A timeout, exhausted limit or trap fails the build.

An [embedding host](../guide/embedding.md#evaluate-build-time-values) supplies its own evaluator explicitly.
The [adapter](../../compiler/adapter.dx) itself stays import-free.
For the implementation checks, see the [language tests](../../compiler/compile-expression.test.dx), [exchange tests](../../compiler/compile-exchange.test.dx), [command tests](../../tests/compile-transport.mjs) and [host limits](../../tests/compile-evaluator.mjs).
