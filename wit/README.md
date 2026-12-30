# Versioned WebAssembly interfaces

The compiler checkout keeps shared test interfaces under `wit/<name>/<version>/` alongside the [solver](solver).
The [application repository](https://github.com/dialect-x/app/tree/main/wit) owns the WASI interfaces used by its programs.
For a package with its own interface, place its `.wit` files in `wit/` beside `lib.dx` and omit the world’s `path` in the [component target](../.claude/skills/dx/references/commands/targets.md#named-components).
The package declaration carries the same name and version.
[Local providers](../docs/spec/providers.md) identify each implemented interface by its fully qualified name and exact version.
Use a fully qualified world such as `dx:motion/simulation@0.1.0` when selecting the component interface.

Use the [package index](../.claude/skills/dx/references/commands/dependencies.md#wit-package-index) to see the interfaces and worlds of a component target before its implementation exists.

```sh
./dx deps --workspace . --wit --target widget tests/fixtures/component/viewport
```

## Frame

The [scene world](../support/vendor/frame/wit/lib.wit) exports `render(width, height, tick)` with no imports.
Each call returns an ordered list of rectangles for a viewport between 1 and 16,384 pixels on each axis.
The host chooses the tick and retains control of display, time and input.
The [Dusk example](../examples/dusk/harbor.dx) repeats after 1,440 ticks.

Run from the checkout root with the self-hosted compiler, wasm-tools and Wasmtime.
The final invocation prints the first frame as records.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  (cd examples/dusk && ../../dx build --workspace ../.. --target dusk -o "$work/dusk.wasm")
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'render(320, 200, 0)' "$work/dusk.wasm"
)
```

The [encoder](../support/vendor/frame/batch.dx) reserves one page for the canonical ABI result.
An eight-byte descriptor at address zero gives the address and length of the list.
Each 20-byte record stores two signed coordinates, two unsigned extents and a packed color.
The four color bytes in memory are red, green, blue and alpha.
A core module consumer must read or copy the list before the next call reuses the page.
The [Rust host](../host/README.md#rust-workspace) lifts an owned list from each component call.
The [browser host](../host/README.md#offline-scene-player) reads the same layout from a core module.

## Motion

The [simulation world](../wit/motion/0.1.0/simulation.wit) describes one function with four signed 32-bit parameters and a signed 32-bit result.
The [dX implementation](../tests/fixtures/component/motion/motion.dx) computes a point's position after any number of ticks in constant time.
Its intermediate arithmetic uses 64 bits and stays inside the core module.
The component needs no imports, memory or host grants.

Run this example from the checkout root with the self-hosted compiler, wasm-tools and Wasmtime.
The [application manifest](../tests/fixtures/component/motion/lib.dx) selects the exact world and points to its WIT directory.
The compiler needs the shared workspace to read both the application and the interface.

```sh
(
  set -eu
  cd tests/fixtures/component/motion
  ../../../../dx deps --workspace ../../../..
  ../../../../dx check --workspace ../../../.. --target motion
  ../../../../dx build --workspace ../../../.. --target motion
  wasmtime run --invoke 'position(3, -5, 3, 10)' motion.component.wasm
)
```

The point starts at 3 and moves five units to the left each tick.
It bounces at 0 and 10, visiting positions 2, 7 and 8 at the end of successive ticks.
The invocation prints `8`.

## Bit-vector solver

The [integer world](solver/0.1.0/integer.wit) imports `dx:solver/bit-vector@0.1.0` and exports a verifier of validated Wasm fixtures.
The [dX verifier](../verify/integer/verify.dx) submits one Boolean SMT-LIB term over fixed-width bit vectors.
The host declares the variables, selects QF_BV and issues all solver commands.

- Pass one to eight widths of 32 or 64 bits for `x0`, `x1` and the remaining variables in order.
- Use at most 2,048 ASCII bytes and 64 levels of parentheses.
  The [adapter](../host/solver/src/solver.rs) accepts the Boolean connectives, comparisons, arithmetic, extraction, extension and concatenation used by the [integer models](../verify/arithmetic.md).
- Request between 1 and 5,000 milliseconds.
- A `sat` reply carries one unsigned bit pattern per variable in declaration order.
  An `unsat` reply rules out a counterexample.
  Treat `unknown`, `timeout`, `failure` and a rejected input module as inconclusive.

The verifier uses a single linear memory page.
The outer result tag occupies byte zero and the indirect solver reply starts at byte four.
The adapter allocates the model at an eight-byte boundary and the caller lifts it before `cabi_post_prove` frees the page for reuse.

## Shared worlds

A component can use the [motion interface](../wit/motion/0.1.0/simulation.wit) without copying its declarations.
In a working copy of the compiler, put this file in `wit/replay/0.1.0/replay.wit`.

```wit
package dx:replay@0.1.0;

/// Exposes the same simulation to a replay host.
world preview {
  include dx:motion/simulation@0.1.0;
}
```

Add this target beside `motion` in [the motion manifest](../tests/fixtures/component/motion/lib.dx).

```lisp
(target preview (component "motion.dx")
  (world "dx:replay/preview@0.1.0" (path "../../../../wit/replay/0.1.0")
    (depend (path "../../../../wit/motion/0.1.0"))))
```

Run `../../../../dx check --workspace ../../../.. --target preview` from `tests/fixtures/component/motion` in that copy.
The selected world must belong to the root package.
Choose that package with `(path "...")` for a directory or `(from NAME)` for a library dependency.
Omit both to use `wit/` beside `lib.dx`.
Each `depend` contributes one additional local package to the WIT resolver.
Write the package names and exact versions in WIT and list every dependency here, including the transitive ones.
Use [`(depend NAME)`](../.claude/skills/dx/references/commands/targets.md#named-components) for the `wit/` package of a direct library dependency, whether editable or pinned.
All paths are relative to this `lib.dx` and must stay inside the granted workspace.
Use a separate `-o` path when building several targets from the same dX file.

The launcher assembles a private `deps` directory for wasm-tools on each check or build.
Keep your source package directories free of `deps` and symlinks.
No network access or extra runtime grants are needed.

## Manual assembly

To inspect the intermediate files, build the same component in a temporary directory.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  ./dx build --module tests/fixtures/component/motion/motion.dx -o "$work/motion.wasm"
  wasm-tools component embed --world dx:motion/simulation@0.1.0 \
    wit/motion/0.1.0 "$work/motion.wasm" -o "$work/embedded.wasm"
  wasm-tools component new "$work/embedded.wasm" -o "$work/simulation.wasm"
  wasm-tools validate "$work/simulation.wasm"
  wasmtime run --invoke 'position(3, -5, 3, 10)' "$work/simulation.wasm"
)
```

Embedding records the interface in a core module.
Component construction checks that the module implements the selected world.
The motion example uses only integer signatures and needs no adaptation.
For a WIT `bool`, declare the parameter or result as `bool/T` and use a component target.
The target adapts dX callback signatures to standalone core function types before embedding.
For manual assembly with these adapters, use the decoded `wasm` from the [component-inputs query](../.claude/skills/dx-compiler/references/lookup/command.md#building-a-wasi-command).
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" component` to check the round trip and rejection cases.

## Viewport

The [widget world](../tests/fixtures/component/viewport/wit/widget.wit) imports [`dx:viewport/metrics@0.1.0`](../tests/fixtures/component/viewport/wit/metrics.wit) and exports `center(size: s32) -> s32`.
Both files belong to the same WIT package.
Point the [component target](../tests/fixtures/component/viewport/lib.dx) at the directory so it can resolve the interface across files.
The `metrics` interface supplies `width() -> s32` in pixels.
Another world can declare `import dx:viewport/metrics@0.1.0;` with the viewport package as a [dependency](#shared-worlds).
The [widget](../tests/fixtures/component/viewport/widget.dx) uses the full interface name as its core import module and `width` as the field.
The [viewport hosts](../host/README.md#viewport) grant the same width to a native component or a core module in JavaScript.

## WASI

The [`wasi/0.2.6`](https://github.com/dialect-x/app/blob/main/wit/wasi/0.2.6/io/io.wit) packages declare the subset of WASI 0.2.6 used by the [line counter](https://github.com/dialect-x/app/blob/main/app/line-count/main.dx).
They cover arguments, standard streams, reading files through preopened directories and the `run` export.
The [HTTP package](https://github.com/dialect-x/app/blob/main/wit/wasi/0.2.6/http/http.wit) covers the requests and responses used by the [echo service](https://github.com/dialect-x/app/blob/main/app/web-echo/main.dx) and the [fetch command](https://github.com/dialect-x/app/blob/main/app/web-fetch/main.dx).

The WASI 0.3 examples use [CLI streams](https://github.com/dialect-x/app/blob/main/wit/wasi/0.3.0/cli/cli.wit), [asynchronous file operations](https://github.com/dialect-x/app/blob/main/wit/wasi/0.3.0/filesystem/filesystem.wit) and [HTTP requests and responses](https://github.com/dialect-x/app/blob/main/wit/wasi/0.3.0/http/http.wit).
Run the [line counter](https://github.com/dialect-x/app/blob/main/app/line-count-p3/main.dx), [directory listing](https://github.com/dialect-x/app/blob/main/app/list-directory-p3/main.dx), [echo service](https://github.com/dialect-x/app/blob/main/app/web-echo-p3/main.dx) and [fetch command](https://github.com/dialect-x/app/blob/main/app/web-fetch-p3/main.dx) with Wasmtime 48's `-S p3` option.

Each declaration keeps its WASI name and signature, so any host that implements the full interfaces can run the component.
The adapters beside each program are [generated from these packages](../docs/spec/components.md#wasi-command).

## Label

The [measurement world](../wit/label/0.1.0/label.wit) exports [dX functions](../tests/fixtures/component/label/label.dx) for counting Unicode scalars, checking a prefix, returning the first scalar and validating bytes.
Run from the checkout root with the self-hosted compiler, wasm-tools and Wasmtime.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  (cd tests/fixtures/component/label && ../../../../dx build --workspace ../../../.. --target label -o "$work/label.wasm")
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'measure("a🙂b")' "$work/label.wasm"
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'starts-with("a🙂b", "a🙂")' "$work/label.wasm"
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'initial("🙂ab")' "$work/label.wasm"
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'inspect([65, 255])' "$work/label.wasm"
)
```

The results are `3`, `true`, `"🙂"` and `err(1)`.
An empty label yields an empty initial.
An embedded zero counts as one scalar and a combining mark counts separately from the preceding letter.
The prefix comparison preserves case and does no Unicode normalization.

The canonical ABI adapter requests byte-aligned storage through `cabi_realloc` and passes an offset and UTF-8 byte length for each string.
The module advances an allocation cursor through one fixed 65,536-byte page.
The limit applies to the combined encoded inputs of one call.
For example, a 65,532-byte label leaves exactly four bytes for a prefix.

Use `inspect` when the input may contain malformed UTF-8.
Its `list<u8>` argument can carry arbitrary bytes.
The `ok` case reports a Unicode scalar count and the `err` case reports the byte offset of the first invalid sequence.
Both cases leave the instance available for subsequent calls.

The core exports check input ranges before reading memory and validate all UTF-8 bytes.
The scalar exports release the page before returning.
Oversized requests trap and the host discards the failed store.

The `initial` export leaves the first scalar in place at offset zero.
It writes an aligned string descriptor immediately after the four bytes reserved for the longest scalar.
The descriptor contains the byte offset at address 4 and the byte length at address 8.
These writes can overwrite the rest of the label because validation has finished.

The component runtime copies the result into host storage and invokes `cabi_post_initial` to release the page.
A caller using the raw core module must read the result and pass the descriptor address to that function exactly once.
Until then, new allocations and calls that would reuse the page trap.
The [host test](../tests/component-string.c) holds the lifted string across a call that overwrites the entire page.

The `inspect` result uses the same descriptor address.
Its first byte selects success (0) or failure (1) and the aligned word at address 8 stores the count or error offset.
Raw callers pass the descriptor address to `cabi_post_inspect` after reading either case.
Each cleanup hook rejects descriptors owned by the other export.

Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" component-string` to check all four exports and the core memory boundary.
Add `--native` with the [Wasmtime C SDK](../host/README.md#viewport) to exercise repeated calls on one instance and the exact page limit.
