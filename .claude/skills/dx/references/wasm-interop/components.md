# Versioned components and embedded extensions

[Documentation](../../../../../docs/index.md) · [Wasm interfaces](../wasm-interop.md) · [Glossary](../../../../../docs/glossary.md)

Use [one library with two public interfaces](../../../../../docs/guide/library.md) to expose a smaller, replaceable Wasm interface from a dX module.
Start with the [WASI component guide](../../../../../docs/guide/component.md) to generate typed adapters for imports, exports and resources.
Follow the [motion example](../../../../../wit/README.md#motion) for a pure scalar export.
Use a [named component](../commands/targets.md#named-components) for the complete build.
For manual assembly build a core module with the self-hosted compiler and select the exact package version and world when embedding WIT.
Use `wasm-tools component new` to check the export signature and construct the component.
Validate it and execute the resulting component through Wasmtime.
A component target drops unreachable function imports, including imports from dependencies.
Use a plain module build when the declared core imports form part of the interface.
Keep component tooling separate from ordinary module and command builds.
Use `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" component` for the host comparison.
Check the same group in a clean release tree with `node tests/bootstrap.mjs "$(node tools/local-compiler.mjs)" --commands-only component`.

For named WIT interfaces, use the full interface name and exact version as the core import module.
The [viewport hosts](../../../../../host/README.md#viewport) both supply `width` from `dx:viewport/metrics@0.1.0` with an explicit grant.
Use `dx build --module --target widget` for the validated core and `dx build --target widget` for the component.
For a function imported directly by the world, use `"$root"` as the core import module and the WIT function name as the field.
Check granted and denied calls with `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" --native component-host`.
When adding a host source directory, include it in the clean bootstrap copy and verify with `--commands-only component-host`.

For UTF-8 string inputs and results, follow the [label component](../../../../../wit/README.md#label).
Reserve separate byte ranges for live arguments and check each length against the remaining capacity before adding it to an offset.
For a string result, keep the descriptor and its bytes live until the runtime calls the post-return hook.
Use `(export/values "cabi_post_initial" release)` to give the hook one descriptor argument and zero Wasm results.
Check for `post-return` in the component with `wasm-tools print` and retain a lifted value across the next call in the host.
Initialize C result slots with `{0}` before each call and delete each owned result once.
Run `tests/commands.sh motion component-boolean` for scalar exports, typed callbacks and import pruning.
Run `tests/commands.sh component-string` for Wasmtime calls and core boundary checks.
When changing the [WAST generator](../../../../../tests/fixtures/label/check.dx), verify the [call and trap counts](../../../../../tests/commands/component-string.sh) so truncated output cannot silently drop coverage.
Add `--native` to exercise repeated calls on one instance and isolate each expected trap in a fresh store.
Check the trap reason so a failed instance cannot satisfy a later input rejection test.

## Embedded text extension

Build [extension.dx](../../../../../support/app/extension.dx) with `./dx build --module` using the self-hosted compiler.
The [example host](../../../../../support/app/extension-host.c) runs one request or a [session](../../../../../docs/guide/wasm.md#edit-several-documents) with `--stdio`.
It accepts a core Wasm module up to 1 MiB with no imports and exactly two exports.

| Export | Contract |
| --- | --- |
| `memory` | Unshared Wasm32 memory with one fixed 64 KiB page |
| `transform` | Receives an i32 input byte count and returns an i32 output byte count |

Read the input from offset zero and write the output at the same offset.
A zero byte is ordinary text.
The example decodes the complete input before overwriting it and returns −1 for an invalid length or −2 for invalid text.
The host rejects lengths outside 0 through 65,536 and checks both byte sequences as UTF-8 before using them.
It emits no partial document on a guest failure.

Check the interface before instantiation because a start function can run during that step.
The host allows one instance, one memory and no tables.
The store limit of 16 MiB accommodates GC allocations separately from the fixed I/O page.
For each document a single budget of 100 million Wasmtime fuel units covers startup and the exported call.
Reuse the compiled module and create a fresh store for every request to isolate globals and guest memory even after traps.
Use `SIGUSR1` to cancel guest execution in a [session](../../../../../docs/spec/network.md#embedded-text-extension).
The [interrupt fixture](../../../../../tests/fixtures/extension-interrupt.c) checks both startup and the call without depending on loop speed.
Fuel measures guest execution only.
Use separate process limits and deadlines for compilation, total resident memory and blocking I/O when handling untrusted workloads.

Run `tests/commands.sh --native extension` with the [native build tools](../../../../../docs/guide/scripts.md#native-build-tools) and wasm-tools.
The tests include a module with no effect annotation, invalid signatures, malformed UTF-8 and loops during startup and transformation.
