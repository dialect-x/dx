# Emission and lowering

[Documentation](../../../../../docs/index.md) · [WasmGC generation and recovery](../backend.md) · [Glossary](../../../../../docs/glossary.md)

For [build-time constants](../../../../../docs/spec/compile.md), run `./dx test compiler/compile-expression.test.dx compiler/compile-exchange.test.dx compiler/staging.test.dx tests/compile.test.dx`.
For [floating-point results](../../../../../docs/spec/compile.md#floating-point-values), compare the emitted module with a literal and inspect the exact bits through a same-width integer export.
For [text](../../../../../docs/spec/compile.md#text-values), compare the module against a literal and check code units at the limit with NULs and isolated surrogates.
Run `tests/commands.sh compile-values` for scalar substitution through files and stdin without Node.
Use `tests/commands.sh compile-refresh` for cached runs, build and test sessions and failure recovery.
Use `tests/commands.sh compile-workspace` for workspace dependency edits, batched requests and replay diagnostics.
Run `tests/commands.sh compile-session` to check private evaluation counts in the binary session and `tests/commands.sh compile-transport` for the JavaScript request queue.
Use `tests/commands.sh compile-evaluator` for evaluator limits.
For the portable stdin exchange, run `bash tests/scalar-stdin.sh BUNDLE` before installing any native build host.
Check the exact diagnostic for both a timeout and an oversized response because neither status carries a payload.
Run `node tests/compile-snapshot.mjs ADAPTER.wasm` with the matching checkout binding and Wasmtime on `PATH` for the evaluation exchange.
Keep `tests/in-memory.mjs` runnable with an empty `PATH` so the bootstrap checks the adapter without external tools.
When changing [staging order](../../../../../compiler/staging.dx), test a failing parent with a successful child before a later independent failure.
The [exchange tests](../../../../../compiler/compile-exchange.test.dx) check partial retries and distinguish equal modules at different source locations.
For closed computations, follow all references in the [staging walk](../../../../../compiler/staging.dx) and enforce written callback contracts separately.
Adding `:effects []` to a generated helper repeats that work and can reject calls through local mutable fields.
If a checker shortcut removes expressions after an exit, preserve their typed dependencies in `body/Function.omitted`.
Test a forbidden operation in the removed branch and a callback returned by the exiting operand.
The [program tests](../../../../../compiler/program.test.dx) check that returned callbacks still carry their effects.

When changing an enum payload in the emitter, search for the case name in tests as well as the qualified type.
Inferred constructors such as `(variant _ Record ...)` can appear only in fixtures.
Run `./dx test compiler/binary.test.dx compiler/pipeline.test.dx` before starting the clean bootstrap.
To check a new pipeline regression against an earlier emitter, copy the revised test into a private archive of the earlier revision.
Selecting an older `--compiler` builds the suite with that compiler, but the suite imports the emitter from the surrounding source tree.
Keep the payload cast even if a match arm ignores every field.
Check both a guarded arm and at least three unguarded cases with dense tags.
Verify that only the second test emits `br_table`.
Run `tests/commands.sh --compiler FILE.wasm patterns-emission` to check that a foreign value with the right tag and the wrong payload layout still traps.

When a multi-field pattern is expensive, inspect the emitted Wasm for predicates joined by `i32.and`.
Both operands run even when the first test fails.
Try an outer match on a discriminating field before comparing names, as in [callback permissions](../../../../../compiler/signature.dx).
Compare call counts and elapsed time on the same inputs and check the rejected cases too.

For the [binary writer](../../../../../compiler/binary.dx), check payload lengths separately from their LEB128 length fields.
Use [the boundary tests](../../../../../compiler/binary.test.dx) for code followed by data and names, multibyte custom names and independent copies of mutable inputs.
Vary each segment length independently of the enclosing data section length across 127 and 16,383 bytes.
Alternate large and small function bodies across those boundaries and verify every body length before checking the enclosing code section.
Use a later call-target hint to mutate shared instruction input and confirm that only subsequent bodies see the change.
Register a type and a reference import inside the hint to check that both the type count and private marker choices are already fixed.
When widening the interfaces that permit private markers, check `closed-module` in [the Wasm reader](../../../../../std/wasm.dx) and round-trip a private record cast through `gc-recovery`.
Check active memory indices zero and one, empty passive segments and raw little-endian UTF-16 units in the literal pool.
For [data declarations](../../../../../compiler/memory.dx), compare one UTF-8 literal, adjacent literals and long bare byte runs interrupted by text or typed lanes.
Include an empty string between runs and check the first invalid token after an astral character.
The diagnostic column counts that character once even though it occupies two UTF-16 code units.
Use [the pipeline cases](../../../../../compiler/pipeline.test.dx) to compare active and passive payloads with the separate UTF-16 pool.
Use repeated references to the same buffer to exercise overflowing total sizes without allocating gigabytes of input.
Compare plain modules, mapped commands and test metadata byte for byte before timing.
Measure peak memory at both the checkout and smaller project heap sizes because collection can hide or expose a temporary copy.

When narrowing instruction hint checks, distinguish `:frequency` annotations from a loop label or a named argument.
Run `./dx test --filter "instruction frequencies" compiler/pipeline.test.dx` and `tests/run-wasm.sh branch-hints` to check both the missing and emitted sections.

Use `binary/local-set` to emit a local store when a subsequent load can reuse its value.
Only fold a read at the next instruction boundary with the same complete unsigned LEB128 index.
A source marker between the two instructions keeps the read separate.
Check offsets with `./dx test compiler/binary.test.dx`, `tests/run-wasm.sh branch-hints` and `tests/commands.sh bindings-emission source-map`.

Use `binary/unit` for a completed unit operation in a function body so an immediate drop can disappear.
Keep literal zero offsets in active data and element segments encoded as regular instructions.
Some initializer paths copy raw bytes without resolving instruction markers.

When adding a trapping constant expression, test an unused global, a zero-length table default and an unused passive segment.
Check the emitted sections in the [pipeline tests](../../../../../compiler/pipeline.test.dx) alongside a nontrapping control that can disappear.
To demonstrate a regression against the previous emitter, run the new test in a temporary checkout of the previous compiler sources.
`DX_COMPILER` selects the command that builds the suite while the suite imports the emitter from that checkout.
Check instantiation separately in the [proposal tests](../../../../../tests/commands/descriptors.sh).
Some engines delay passive segment evaluation until its first use.

Keep one unguarded arm per operation in `emit` so the self-hosted compiler can use a single tag table.
Match call targets in `emit-call` and primitive names in `emit-primitive`.
Check argument order with the [lazy fallback tests](../../../../../tests/lazy-defaults.test.dx).
When profiling an optimized command, compare the code section with the actual build before using a named copy.
Requesting a source map can change instructions as well as custom sections.

For [generic layouts](../../../../../compiler/layout.dx), test a repeated leaf, two distinct leaves and a nested argument.
When a field introduces a new dependency, only arguments without descendants can reuse the shallow copies for growth checks.
Run `./dx test compiler/layout.test.dx` and `./dx test --filter "substituted callback" compiler/program.test.dx` to check both occurrence identity and written callback guarantees.

The [emitter](../../../../../compiler/emit.dx) reuses successful layouts within one plan while its heap indices and each frame’s inference bindings remain stable.
A source offset picks a cache slot.
Check both the type and binding identities because two types can share an offset and one generic body can have several specializations.
Run `./dx test tests/standalone/specialization.test.dx tests/generic-apply.test.dx` after changing this lookup.

When testing deep type graphs, expose the root in a reachable function signature.
An unused declaration can disappear before layout and a successful type check alone does not exercise emission.
Inspect the emitted type section for dependency order and recursion groups as in the [pipeline tests](../../../../../compiler/pipeline.test.dx).

When changing signature grouping, check both the section entry count and the flattened subtype indices.
Compare a private command with the same bodies exported under multiple names in [binary tests](../../../../../compiler/binary.test.dx).
Measure cached startup separately from compilation with an empty engine cache.

When sharing callback code, compare the emitted `global.get` indices for equivalent and distinct targets in the [pipeline tests](../../../../../compiler/pipeline.test.dx).
Follow each immutable global back to its `ref.func` initializer in [source map tests](../../../../../tests/fixtures/source-map/check.dx).
Suites instantiate the module for each case, so check that both suite export modes leave closure references in the body.
Measure fresh instantiation separately from recompilation when moving work into a global initializer.
Check closure identity separately with [constructor references](../../../../../tests/variant-functions.test.dx).
For location checks, export the functions from a command with `--source-map` and verify that distinct sites retain their own locations.

After changing generated function bodies, rebuild the compiler and run a command test using the resident compiler.
For enum comparisons, use separate allocations for equal cases and include a handwritten implementation that equates distinct cases.
Run [the enum benchmark](../../../../../bench/enums.md#derived-enum-operations) with an adapter built from the edited compiler to separate code size from total size.
For a fixture compiled as both a command and a module, use a distinct export label or explicit module exports to avoid duplicating a public function name.
Check the single-case result separately because it can avoid comparison entirely.

For callback groups count every member in the type index space, including anonymous markers.
Exercise 127 and 128 parameters because the result also occupies a marker position.
Check the type names as well as execution.
Integer, boolean and unit results share storage but have distinct callback identities.
For a host procedure stored in a table, check the result count as well as the types.
Run `tests/run-wasm.sh indirect-command aggregate-command` to exercise zero native results and a single dX unit result.
Inspect the actual table entry from the host and call it through the erased table because a valid Wasm module can still trap at dispatch.

When a WIT lift rejects two apparently identical core signatures, inspect their recursion groups with `wasm-tools print`.
A dX boolean signature can have a marker sibling that makes it distinct from the canonical scalar signature.
Component targets use standalone function signatures for Boolean imports and forward marked exports through a structural entry.
Keep the original entry for dX callback recovery and verify both paths with [component tests](../../../../../tests/commands/component-boolean.sh) and [callback adapters](../../../../../verify/callback-adapter.dx).

For a direct native call, inspect the target’s result slots and the declarative element segment separately.
Exercise a second function that takes a reference to the same target after the direct call has selected its slot.
Compare [closed scalar signatures](../../../../../compiler/binary.test.dx) with open, marked and recursive signatures before sharing a type index.
Run `tests/run-wasm.sh --abi --compiler FILE.wasm --optimized` to check independent links.

For direct command emission, compare compiled bytes with an equivalent program stripped of unused declarations.
Place a dead function before a live target and an unread binding before a live local.
Check both a discarded pure call and a discarded trapping call.
Run `tests/commands.sh source-map` separately to verify source locations.

In [pipeline tests](../../../../../compiler/pipeline.test.dx), use `client` to supply `std/option` and inspect the return inside the decoded `If` for a dynamic `try/option`.
A literal `None` can return directly, while a dynamic failure can reuse its input only when the output type matches.

For argument exits, exercise ordered, defaulted and reordered calls with a failing `try/option`.
The checker can remove operands after a direct `return` before the emitter sees them.
Temporarily continue past the exit in each emission path and check that the [pipeline test](../../../../../compiler/pipeline.test.dx) fails.

For local bindings, test both unused names and `_` with a trapping initializer.
They lower to different instructions and both must evaluate the initializer.
Cross index 127 with a parameter and at least 128 locals so the local count and slot indices differ.

When adding a binary expression, check the same local call in result position, inside an argument and under arithmetic.
For branching, alternate recursive calls between the first and second arms of two functions and use different base results.
Run even and odd depths beyond the ordinary call stack.
A call in the wrong tail position can skip the rest of its caller.

For a recursive loop, check the active Wasm frame as well as the target definition and type arguments.
A lifted callback can share its enclosing specialization while running in a separate frame.
Resolve unchanged parameters by slot and evaluate the remaining arguments before replacing any parameter.
Use [tail recursion tests](../../../../../tests/tail-recursion.test.dx) for argument exits, swaps, shadowed values and handler scope.
Check the function marker, branch marker and annotated calls in [pipeline tests](../../../../../compiler/pipeline.test.dx).

For [tail matches](../../../../../docs/spec/control-emission.md), compare the same arms at function exit and under pending arithmetic.
After removing a result block, check each branch against its destination since the relative depth of a loop or outer label can change.

When [control folding](../../../../../compiler/fold.dx) rewrites a match, keep the original operands and arms in structural walks.
Test an [expanding generic call](../../../../../compiler/program.test.dx) in a skipped arm and a [discarded result](../../../../../tests/wasm/known-branches/constructor.dx) that reads a binding.
Apply the same rewrite under a drop as in demand analysis so the emitter never asks for an eliminated local.
Compare [direct, immediate and locally bound constructors](../../../../../tests/wasm/closures/native.sh) with `tests/run-wasm.sh closures closure-command`.

When recognizing a checked helper, compare its parameter tokens with the operands of every test and read.
Run [`module-inputs`](../../../../../tests/wasm/module-inputs/run.sh) with two bodies that share a signature and return different values for the same input.
Run [`known-branches`](../../../../../tests/wasm/known-branches/run.sh) to check repeated lookups with a bounded heap and no collection.

A direct call through a closure parameter still needs the environment from that invocation.
Exercise two different captures of the same literal in [the closure fixture](../../../../../tests/fixtures/closure-capture.dx).
When forwarding a known code address, delay the final choice until all reachable bodies have been lowered.
Compare the mapped and ordinary code with [the forwarding check](../../../../../tests/fixtures/source-map/check.dx).
Verify the location at both the opcode and its immediate after expansion of a deferred call or its fallback.
Use named arguments to forward one closure to different destination slots and check that the call still reads the correct parameter.
Check both a late reference to an earlier forwarder and a self-tail call replacing the parameter, since the loop branch bypasses `enqueue`.
When one callback feeds several helpers, [repeat one edge](../../../../../tests/wasm/calls/callback.dx) and check that a late change still reaches the other helper.
Also forward the callback through a cycle with an exit two edges from the change.
Check the ordered arguments and the result so that invalidating only immediate callers fails the test.
For [captured parameters](../../../../../tests/wasm/calls/callback.dx), exercise an inner parameter with the same slot number and an alias forwarded through two lambdas.
Check the order of fields in the [emitted environment](../../../../../compiler/pipeline.test.dx) when the final argument is the first use of a captured callback.
An earlier unconditional return can remove the call before the emitter sees it.

When changing lambda lowering, exercise a return in an argument and a return in the body separately.
Run `tests/run-wasm.sh --compiler FILE.wasm closure-command discard-command discarded-branch-command` for local returns, shadowed captures and calls that must resume in the caller.
Check `tests/run-wasm.sh --compiler FILE.wasm calls` before changing when callbacks use direct calls.
Run `tests/run-wasm.sh --compiler FILE.wasm depth cli-diagnostics` for deep generic calls, immediate lambdas and errors at the innermost operand.
If checking succeeds but emission exhausts the stack, build `compiler/lookup.dx` with `--source-map` and repeat the failing build with that command.
The named Wasm frames distinguish descent through simplified bindings from ordinary calls.
Exercise two different functions with identical signatures before sharing a saved reference.
Check that the loop and final application retain separate source locations.
Use `tests/commands.sh --compiler FILE.wasm arithmetic-map` to check that lifted calls retain their source locations.
The library path can hide command-only regressions.

For labeled exits, check tail position at the destination and handler protection at the call site.
Keep at least one reachable `leave` in the fixture so simplification cannot remove the block before emission.
For protected tail calls, make an argument and the target throw the same exception in separate runs.
Only the argument reaches the handler in the calling function.
Compare the original and rebuilt modules with the [recovery checks](../../../../../tests/wasm/values-recovery/protected.wast).
Run `tests/run-wasm.sh block-tails block-tail-command` to check scalar exits and native result vectors through direct, table and reference calls.
Use `tests/commands.sh --compiler dx.wasm command-exports` for the broader standalone group.

For a direct `try_table` transfer, check that every handler passes its own binders in order to a block with matching native slots.
Test a swapped pair, a captured local and a wider reference label as controls.
A discarded named unit block needs no result slots.
Check the effect of a computed `leave` operand and keep a mixed unit and i32 branch table in the runtime tests.
Run `tests/commands.sh --compiler dx.wasm patterns-emission` to check branch tables with empty and live result slots.

For a direct suspension handler, include the captured continuation after the tag payload when comparing native slots.
Interleave `:switch` with repeated tags and distinct target depths because switch clauses do not introduce labels.
Check both direct and computed multi-result handlers with `tests/run-wasm.sh continuation-recovery` and `tests/commands.sh continuations-emission`.

When adding an instruction, check whether it embeds expressions outside `CheckedExpr.operands`, as suspension handlers do.
When rebuilding a body, test two distinct handlers and a normal result so a traversal order error cannot silently swap them.
Test a use reachable only through that edge and a dead sibling.
Run `tests/commands.sh command-exports proposals descriptors source-map` and `bench/command-size.sh`.
