# Deep expressions and explicit stacks

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The compiler handles [12,000 nested binary arithmetic operations](../../tests/wasm/arithmetic/generate.dx) on the default stack.
The standalone checker tracks pending operands explicitly and the emitter evaluates each left operand before its right sibling.
An early exit skips the remaining runtime work while the checker still validates both operands.
Run `tests/run-wasm.sh arithmetic` to [check both nesting directions](../../tests/wasm/arithmetic/check.dx) without Node.
The [trace module](../../tests/wasm/trace.dx) records operand order and counts calls so an extra evaluation also fails the check.
Use `tests/run-wasm.sh --adapter FILE.wasm arithmetic` to compile the same inputs through the in-memory adapter.

The standalone compiler handles [4,000 repeated calls](../../tests/wasm/calls/generate.dx) through the same immutable unary closure or native function reference when the input and output types agree.
It checks the innermost argument first and preserves each callback application.
For ten or more calls it emits a counted loop followed by the final call, which can still be a tail call.
A source map associates the loop instruction’s callback with the outermost application inside the loop.
The final call has its own source location.
The same instructions run with and without a source map.
Run `tests/run-wasm.sh depth calls arithmetic` to check all three groups without Node.
The [depth driver](../../tests/wasm/depth/check.dx) checks values and complete traces from the generated modules.
The [call driver](../../tests/wasm/calls/check.dx) verifies every callback around the loop threshold at lengths 2, 9, 10 and 11.

The [standalone compiler](../../tests/commands/expression-depth.sh) checks, reports and emits a chain of 4,000 field reads followed by a callback selection on the default Wasm stack.
The receiver runs once and an early return skips all pending reads.

The compiler handles [deep field assignments, annotations and generic calls](../../tests/wasm/depth/aggregate.dx) on the default Wasm stack.
The tests cover 4,000 nested writes, 12,000 partial array annotations and 4,000 repeated applications of a generic function with one required parameter of its result type.
The standalone checker handles direct calls and explicit `apply` in the same chain and retains the source location of each use.
A written specialization such as `((id i32/T) value)` guides the inner call and checks the resulting argument against its own signature.
The [diagnostic tests](../../tests/wasm/cli-diagnostics/calls.dx) check the innermost operand through 4,000 calls and the final field after 4,000 projections.

The checker infers nested immediately applied lambdas from the inside out when their single unannotated parameter supplies no argument hint.
The emitter keeps simplified bindings on the same work list as calls whose bodies need a separate return scope.
The [depth checks](../../tests/wasm/depth/generate.dx) exercise 4,000 nested applications including closures that capture the enclosing parameter and return early.

Repeated applications of `(ref/func name)` also infer a single generic specialization when the parameter and result share the same unconstrained type variable.
The emitter shares a saved native reference only when the declaration, type arguments and function type agree.
The [source map checks](../../tests/fixtures/source-map/wide.dx) distinguish a trap in the counted loop from a trap in the final call.
The standalone compiler checks each annotation from the outside in and resolves its holes from the inside out.
Assignments evaluate receivers in source order before storing the innermost value.
An early return skips pending stores and calls.

The compiler runs [512 nested conditionals](../../tests/runtime.mjs) with the deep expression in either arm.
The standalone emitter uses an explicit work list for the two arms and the end of each block.
The [standalone command](../../tests/commands/expression-depth.sh) also executes 1,024 nested conditionals and resolves the innermost local by type and definition.

The compiler handles [1,024 nested initializers](../../tests/wasm/depth/binding.dx) with `let`, `let/*` and `do` on the default Wasm stack.
The initializer sees the surrounding bindings and a new local becomes visible only after its value is computed.
The standalone compiler also handles deeply nested binding bodies and later initializers in a binding list.
The [editor checks](../../tests/commands/expression-depth.sh) query the innermost shadowed local by type and definition.
