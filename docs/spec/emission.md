# Standalone emission and control flow

[Specification](../../spec.md) · [Code generation](index.md#code-generation) · [Glossary](../glossary.md)

The [WasmGC emitter](../../compiler/emit.dx) lowers checked expressions directly into Wasm bytes.

The encoder uses an explicit stack to emit operands in source order.
Both arms of a tail-position `if` inherit tail position.
Eligible direct self calls can branch back to a loop in the same frame.
Other direct tail calls use `return_call` when their result layouts agree.
Calls in conditions, arguments and arithmetic use `call`.
Functions with the same signature share one Wasm type.
Boolean and unit results use distinct named recursive groups before the inline integer signatures.

The [binary writer](../../compiler/binary.dx) packs each finished function body into a byte array before starting the next one.
A later hint can change shared instruction input without changing an earlier body.
Snapshot readers follow ordinary functions, with the optional initializer and command wrapper last.
The writer measures the code section from the function count, the body lengths and their variable-length prefixes.
It measures the data section from the segment headers, offsets and payload lengths before allocating the module.
It copies bodies and data into their final positions, writes pooled text as little-endian UTF-16 code units and appends any debug names.
Appending a custom section keeps the payload packed and copies the original module, encoded name and payload into a fresh array.
The [boundary tests](../../compiler/binary.test.dx) check code, data segments, UTF-8 names and custom sections on both sides of the 128-byte and 16,384-byte length changes.

Use [`./dx build --module FILE.dx`](../guide/wasm.md) for a plain Wasm module with no generated command wrapper.
The entry namespace supplies public monomorphic functions alongside explicit exports unless `(module/exports explicit)` disables implicit exports.
The standalone compiler builds these through `module-inputs` and caches them independently of commands.
The compiler supports Wasm and WAT output for one-shot and resident module builds.

[Build sessions](../../.claude/skills/dx/references/commands/check.md#build-sessions) keep the compiler loaded between edits.
Start `./dx build --stdio FILE` and send `build` on its own line after each save.
A successful reply follows replacement of the Wasm or WAT output.

The standalone session validates the Wasm bytes and checks the destination against the compiler and loaded source files before replacing it.
Failures leave the last successful output intact.
[Paired edit timings](../../bench/builds.md#build-sessions) compare build sessions with one-shot builds.

The standalone checker accepts early returns in array indices, write destinations and copy sources.
Earlier effects run once and later operands still undergo type checking even when execution skips them.

Array constructors retain their declared array type when an operand exits.
For example, `(fn f [] i32/T (array/literal bool/T (return 42)))` returns 42.
A surrounding read still checks the element type and index.
A literal with an inferred element requires an array context or enough evidence from its elements.

The standalone compiler's `module` query exports public monomorphic functions in the entry namespace by default.
Use explicit exports to expose functions from dependencies under stable host names.
[Linking tests](../../tests/wasm/link/run.sh) check imported functions against separately compiled providers.
Plain modules retain declared host functions even when no call reaches them.
Command builds omit unused host functions.
When a live WASI Preview 1 import comes from a namespace that exports its memory as `memory`, standalone commands and [test suites](../../compiler/pipeline.test.dx) retain that export.
Wasmtime and the test host require it even when the only call is `cli/exit`.
A filtered suite that drops the last such call can also drop the memory if nothing else needs it.
The compiler can remove [discarded local values](../../tests/wasm/discard/run.sh), including chains of aliases, callback literals and arrays of callbacks.
The standalone compiler follows references to the original declaration through shadowing and nested closures.
It can omit a discarded scalar operation or literal array while still evaluating operands in order.
Command builds can also remove discarded calls to generic and monomorphic helpers whose bodies contain only nontrapping operations without observable effects.
The self-hosted compiler bounds the search through nested calls and keeps calls when it cannot prove they are safe to skip.
Discarding a record, enum or array length still evaluates any observable operands in source order.
Arguments still run in source order.
Integer division, checked float truncation and non-null assertions can still trap even when no one reads the result.

The compiler emits retained host imports in dependency order and preserves declaration order within each namespace.
A shared dependency contributes its imports once.
Two declarations that request the same host field perform separate lookups, even when the signatures match.
When the native signature needs no conversion, re-exports and function references preserve the imported function's identity.
A boolean boundary needs normalization and an ordinary dX unit result needs a value even when the native function returns none.
A provider can export a suspension tag to a separately compiled client without a command wrapper.
Run `tests/run-wasm.sh --modules` to check module exports and imports without Node on Linux amd64.
An explicit `--compiler FILE.wasm` selects a command directly.
With the native build host installed, the default run uses the checkout build cache.
A checkout with only `lib/dx.wasm` rebuilds the command in the private fixture directory.
The [scalar script](../../tests/fixtures/module-scalar.wast) checks the emitted binary in Wasmtime, including exact float bits and distinct division traps.
A second module passes negative zero between two exports before checking its sign.
The [dX client generator](../../tests/fixtures/module-client.dx) checks export names and alias indices, copies the suite's recursive type groups and binds the [reference checks](../../tests/fixtures/module-reference.wast) to the emitted functions.
The client holds references across calls and checks the state left after traps.
Only the client uses the printed types.
Wasmtime instantiates the original provider bytes.
The [module fixtures](../../tests/run-wasm.sh) and [packaged commands](../../tools/distribute.sh) use [one compiler process](../../.claude/skills/dx-compiler/references/lookup/output.md) per set of sibling entries with the same directory grants.
Each build checks a fresh graph and returns its own binary or diagnostic.
Both paths pass the compiler stream to the [dX batch decoder](../../tools/unpack-builds.dx) in a private directory.
A malformed frame or compiler diagnostic stops the batch before the host checks load any fixture.
Run `tests/run-wasm.sh --abi --compiler FILE.wasm` to check independently compiled records, enums, arrays and callbacks.

The standalone compiler writes the entry file's `module/name` into the Wasm name section.
An anonymous entry stays anonymous even when it imports a named dependency.
Run `tests/run-wasm.sh module-name` to check the name section.

Standalone builds support `--format wat` in both single builds and persistent sessions.
The launcher prints validated Wasm with `wasm-tools print --name-unnamed` and keeps the previous output if conversion fails.
The generated names make unnamed definitions readable without adding debug names to the binary.
The launcher maps compiler diagnostic locations back to host paths in both modes.

The standalone compiler resolves `bool/&&` and `bool/||` through aliases of `std/bool`.
Each operand must satisfy its type and callback contracts even when short-circuit evaluation skips it.
The effect checker excludes calls after a known `false` in `and`, a known `true` in `or` or an unconditional exit.
For example, `(and flag (do (tick) false) (read))` counts `tick` but cannot call `read`.
When emitting a command, the compiler stops after the first decisive constant or unconditional exit in `and` or `or`.
Earlier operands can still call the host, trap or exit.
The same analysis removes unreachable imports and closure captures in a discarded branch.

The standalone writer emits `metadata.code.branch_hint` before the code section when at least one hinted conditional survives.
Ordinary conditionals add no metadata.

The compiler supports [labeled loops](../../tests/wasm/loops/control.dx).
The standalone compiler resolves `break` and `continue` to the enclosing loop even when a value block shares its name.
A typed block that always exits keeps its declared type for checking later bindings without making those bindings reachable.

The standalone compiler supports [ordered exception handlers](../../tests/wasm/exceptions/ordered/ordered-multi.dx).
The first matching tag wins even when two imports share a tag instance.
Exceptions raised by a handler propagate to the enclosing `try`.
Run `tests/run-wasm.sh exceptions` to check tag aliases, payloads, rethrows and [handler diagnostics](../../tests/wasm/exceptions/run.sh) on the standalone compiler.
Pass `--adapter FILE.wasm` before `exceptions` to run the same cases through the in-memory compiler.
