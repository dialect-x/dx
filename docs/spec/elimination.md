# Eliminating allocations and unused work

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

Immutable local copies reuse the original Wasm slot.
Calls through a local closure or native callback use that slot directly.
An internal call can carry the code address of a closure argument through forwarding functions.
Once all reachable callers are known, the compiler can replace `call_ref` and `return_call_ref` with direct calls.
It keeps indirect calls for annotated sites and test suites with deferred text loads.
A source map records the selected opcode after the compiler decides between direct and indirect dispatch.
Independent callers can forward the same named function to the same parameter without duplicating the callee.
For example, [sorting an array and sorting a copy](../../bench/workloads.md#array-sorting) both forward `order/compare` to the same sorting code.
When the adapter and closure type agree, the compiler records which calls rely on the incoming target.
A different target, a different destination parameter or a self-tail call that changes the parameter invalidates dependent calls.
The compiler marks each invalid target before visiting its users so cycles terminate and repeated edges leave other users pending.
Nested closures store one capture per outer slot and Wasm representation.
The compiler follows those captures through intervening lambdas and local aliases when the nested function calls or forwards the parameter.
The [nested callback checks](../../tests/wasm/calls/callback.dx) keep two environments for the same code alive at once and exercise a shadowing parameter with the same slot number.
Looking ahead at a forwarded argument leaves capture allocation until evaluation reaches the argument.
A computed callee still runs once before its arguments.

Calls and record constructors can fill omitted defaults directly on the Wasm stack when supplied arguments or fields follow declaration order.
The compiler preserves written evaluation order when names appear out of order.

Command builds can remove discarded calls that only construct records with optional fields and literal defaults.
The compiler checks the supplied payload before removing a call so mutations, traps and early exits keep their behavior.

Immediate pair patterns on native suspension, switch and unhandled resume results can ignore a suffix without constructing it.
A named suffix packs only the remaining slots.
When the final slot already contains a pair reference, the binding preserves its identity.

Destructuring nested `new` expressions can eliminate every record allocation along the selected paths.
Shared child records still reflect mutations made by later initializers.
Missing record patterns show enum constructors with parentheses, constrained payloads and wildcards for untested slots.

The emitter packs constant byte literals by their low eight bits and uses a single fill for uniform values.
Larger payloads share passive data across reachable functions while every evaluation allocates a fresh array.
Global and table initializers use only constant instructions.
The [runtime checks](../../tests/wasm/literal-arrays/run.sh) exercise large literals, mutation, dropped user data and evaluation order.

The [pipeline tests](../../compiler/pipeline.test.dx) compare an empty command with one containing unused local globals, host callbacks and a recursive function reference.
The checker validates their initializers and signatures before pruning.
The [discard checks](../../tests/wasm/discarded-calls/check.dx) compare commands with and without unused constructors, local lambda calls and nested helper calls.

The emitter resolves named functions through local bindings and sequences while preserving effects before argument evaluation.
It can inline a small local lambda used once or pass captured values as extra parameters when several calls share the same body.
Escaping callbacks keep their identity and [deep applications](../../tests/wasm/calls/check.dx) retain the counted loop.

The emitter can bind fields of a fresh record directly to locals and read one field without constructing the record.
Initializers still run in written order, including unused fields that can trap or change state.
The [aggregate checks](../../tests/wasm/aggregates/run.sh) compare a pair factory with direct construction and verify that nested projections observe later mutations.

[Native exports](../../.claude/skills/dx/references/wasm-interop/exports.md) can return fresh right-nested pairs as separate Wasm results.
The standalone compiler emits the fields of positional `new pair/T` and `pair/make` in order through sequential bindings, explicit returns and final conditionals.
An existing pair is evaluated once before the compiler reads its fields.
The self-hosted compiler can destructure a conditional directly and return a different set of results from the binding body.
Guarded matches and dense integer dispatch can return multiple values while preserving pattern order and guard effects.
[Recovery tests](../../tests/wasm/cli-callback-recovery/vectors.sh) verify that compiling a recovered two-result conditional twice produces identical bytes.
Conditions run once and preserve branch hints.
Direct and indirect tail calls forward all results without extra field reads.
[Command checks](../../tests/wasm/aggregates/run.sh) cover reference identity, traps, effects and early returns.

A [single-use local lambda](../../.claude/skills/dx/references/types/lambdas.md) passed to a generic function can infer its inputs from other arguments or the expected call result.
Without a mapper, `try/result` uses the surrounding return type for errors and the expression context for successes.
With `:map-error`, the surrounding error type guides the mapper’s output.
The mapper’s input can then supply a missing error type for the operand.
The callback body can determine an independent result type.
Plain aliases and later bindings in the same `let/*` chain preserve the lambda’s original captures.

[Array lowering](../../compiler/emit.dx) uses individual stores for dynamic literals above the 10,000-element limit of `array.new_fixed`.
The first element initializes the destination, including arrays of non-null references.
Subsequent elements run once in source order.
Command optimization can still discard unused arrays and project constant indices before lowering.

[Constant byte literals](../../bench/size.md#constant-byte-literals) keep only the low eight bits of each integer.
The compiler selects a fixed array, a repeated byte or a passive data segment.
Identical payloads can share segment storage.
Each evaluation still creates a fresh mutable buffer.
Command builds can fold constant signed and unsigned reads without retaining the segment.

A constant [i32 array](../../bench/size.md#constant-i32-literals) can use the same segment pool.
The compiler compares signed immediate lengths with the cost of four little-endian bytes per element and the segment overhead.
It keeps the fixed constructor on a tie and uses a single repeated value for uniform arrays with at least two elements.
Above the fixed constructor limit, a nonuniform constant array can always save space over individual stores.
Global initializers cannot read passive data.
The [literal tests](../../tests/array-literals.test.dx) check mutation across calls and evaluation order for dynamic inputs.

## Pairs at native boundaries

A block that supplies fresh pairs to `[[a b] [c d]]` can pass all four fields directly to the binding.
[Native exports](../../.claude/skills/dx/references/wasm-interop/exports.md) still expose the left pair as one reference followed by the two right fields.

## Discarded operands

Commands omit [unreachable boolean operands](../../.claude/skills/dx/references/language/functions.md) and loop bodies with a known false condition.
