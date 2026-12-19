# Parameters, results and typed selection

[Documentation](../../../../../docs/index.md) · [Reading and recovering Wasm](../wasm-reader.md) · [Glossary](../../../../../docs/glossary.md)

Direct function declarations and imports can mix i32, i64, f32 and f64 parameters.
A declaration names them in Wasm order, for example `[(p0 i64/T) (p1 i32/T)]`.
Local reads, writes and tees retain the parameter type, including assignments inside branches.
Direct calls and tail calls validate each argument at its declared width.
Each field of a multi-result call can independently be a number, an erased or typed callback, an exception reference or a supported abstract GC reference (`any/T`, `none/T`, `eq/T`, `i31/T`, `structref`, `arrayref`).
Reference fields retain nullability.
For example, a nullable unary callback followed by an i64 becomes `(pair/T (Nullable (FnRef i32/T i32/T)) i64/T)`.
Use the [callback signature rules](callbacks.md) for parameter and result types.
Any result can also hold a [supported mutable array](aggregates.md).
A record or declared array returned directly among several native results can use a [checked structural layout](aggregates.md).
Selected functions export all native results in declaration order.
A tail call checks every result type.

Use `(wasm/expression bytes body signature)` to recover dX source for a function body with scalar i32, i64, f32 or f64 parameters.
A float local defaults to positive zero.
Local reads, assignments and direct calls retain its width and bits, including a NaN payload.
A literal or a constant integer reinterpreted at the same width can initialize a fresh mutable local at function scope.
The reader retains the raw bits in `f32/from-bits` or `f64/reinterpret-i64` and keeps later writes in place.
A single result may be either float type.
Supply its `wasm/CodeBody` and `wasm/FunctionType` from the same module.
Parameters are named `p0`, `p1` and so on.
For example, reading two parameters and adding them produces `(i32/+ p0 p1)`.
For a reachable `global.get`, the reader resolves the index in the supplied module.
It emits a known immutable i32 value directly in the recovered expression.
An i32 initializer may combine signed literals and earlier immutable i32 globals using wrapping addition, subtraction and multiplication.
Each operation requires two operands, and the final stack must contain one value.
Chains rooted in a literal recover that literal.
Expression-only recovery reports `Imported` with the original import’s global index.
Standalone declaration recovery emits the i32 imports and derived global initializers that the function uses.
A read of a mutable imported i32 global emits an `import/global (mut ...)` declaration and reads the host cell each time the function runs.
A reachable `global.set` writes that cell at the original instruction position.
Earlier reads retain their values, and a later trap preserves the completed write.
Import module and field names are preserved.
Mutable sources, wrong-type sources and self or forward references are rejected.
Imported globals precede defined globals.
The reader can traverse numeric literal initializers of all four scalar widths up to the referenced global.
A locally defined mutable i32 global retains its initializer and its own cell in each rebuilt instance.
Expression-only recovery reports `Mutable` when that declaration is needed.
Other value types and unsupported initializer expressions produce explicit errors.
The reader handles all i32 comparisons, including the unary zero test and signed and unsigned ordering.
A Wasm comparison produces an integer.
The recovered dX spells that conversion explicitly, for example `(i32/+ (if (= p0 p1) 1 0) 7)`.
A comparison, reference predicate or SIMD truth test already produces zero or one.
If the next instruction is an unhinted `if (result i32)` with only `i32.const 1` and `i32.const 0` in its respective arms, recovery keeps just the predicate conversion.
This prevents another conditional from appearing on every rebuild.
Recovery preserves general i32 conditions, reversed arms, branch hints and frequency annotations.

The body reader preserves the value type of a typed `select` as `(TypedSelect ty)`.
It requires exactly one type and reports an invalid count at the start of the encoded count.
Untyped numeric `select` requires two candidates of the same scalar type.
Typed numeric `select` requires both candidates to match its i32, i64, f32 or f64 annotation.
Both forms require an i32 condition and reconstruct as `(select first second (!= condition 0))`.
When the condition is already `x != 0`, recovery uses `x` directly in this test.
It still checks the operands at the comparison and evaluates both candidates before the condition.
A reference selection can declare eq, i31, struct or array as its heap type.
Recovery widens each candidate to the declared type and preserves the selected object.
An unselected operand that traps prevents the condition from running.
Declaration recovery also supports a typed select between callbacks with matching numeric signatures.
The declared reference type determines the nullability of the result.
Both candidates are evaluated before the condition, including a candidate that traps.

Standalone declaration recovery follows direct calls to locally defined functions and ordinary imported functions with numeric or supported reference parameters and multiple supported results.
A multi-result call binds its fields once, even when the caller discards them all.
The last field is on top of the Wasm stack.
A call with no result emits a unit-returning import and consumes only its arguments.
It emits each reachable local function once under a private name derived from its original function index.
Shared helpers, self-calls and mutual calls use the same definitions.
Imports retain their original module and field names.
Calls execute in Wasm order even when a result is discarded.
A direct `return_call` can target a local function or an import with matching results, including mixed numeric pairs.
A native multi-result export forwards all results through tail calls, including calls that cross a Wasm module boundary.
Earlier operands still run, and the decoded suffix is unreachable.
Expression-only recovery reports `UnsupportedCall` at a reachable call, since the import requires a declaration.
