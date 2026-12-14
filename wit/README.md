# Versioned WebAssembly interfaces

Keep each WIT package under `wit/<name>/<version>/`.
The package declaration carries the same name and version.
Use a fully qualified world such as `dx:motion/simulation@0.1.0` when selecting the component interface.

## Motion

The [simulation world](motion/0.1.0/simulation.wit) describes one function with four signed 32-bit parameters and a signed 32-bit result.
The [dX implementation](../app/motion/motion.dx) computes a point's position after any number of ticks in constant time.
Its intermediate arithmetic uses 64 bits and stays inside the core module.
The component needs no imports, memory or host grants.

Run this example from the checkout root with the self-hosted compiler, wasm-tools and Wasmtime.
The [application manifest](../app/motion/dx.lib) selects the exact world and points to its WIT directory.
The compiler needs the shared workspace to read both the application and the interface.

```sh
(
  set -eu
  cd app/motion
  ../../dx deps --workspace ../..
  ../../dx check --workspace ../.. --target motion
  ../../dx build --workspace ../.. --target motion
  wasmtime run --invoke 'position(3, -5, 3, 10)' motion.component.wasm
)
```

The point starts at 3 and moves five units to the left each tick.
It bounces at 0 and 10, visiting positions 2, 7 and 8 at the end of successive ticks.
The invocation prints `8`.

## Manual assembly

To inspect the intermediate files, build the same component in a temporary directory.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  ./dx build --module app/motion/motion.dx -o "$work/motion.wasm"
  wasm-tools component embed --world dx:motion/simulation@0.1.0 \
    wit/motion/0.1.0 "$work/motion.wasm" -o "$work/embedded.wasm"
  wasm-tools component new "$work/embedded.wasm" -o "$work/simulation.wasm"
  wasm-tools validate "$work/simulation.wasm"
  wasmtime run --invoke 'position(3, -5, 3, 10)' "$work/simulation.wasm"
)
```

Embedding records the interface in a core module.
Component construction checks that the module implements the selected world.
Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" component` to check the round trip and rejection cases.

## Viewport

The [widget world](viewport/0.1.0/widget.wit) imports a width and exports a function to center a widget.
The [viewport host](../host/README.md#viewport) demonstrates how to grant the import explicitly and what happens when it is missing.

## Label

The [measurement world](label/0.1.0/label.wit) passes a string to a [dX function](../app/label/label.dx) that counts Unicode scalar values.
Run from the checkout root with the self-hosted compiler, wasm-tools and Wasmtime.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  (cd app/label && ../../dx build --workspace ../.. --target label -o "$work/label.wasm")
  wasmtime run -W gc=y,tail-call=y,function-references=y --invoke 'measure("a🙂b")' "$work/label.wasm"
)
```

The result is `3`.
An embedded zero counts as one scalar and a combining mark counts separately from the preceding letter.

The canonical ABI adapter requests one byte-aligned allocation through `cabi_realloc` and passes an offset and a UTF-8 byte length to the core export.
The module reserves one fixed 65,536-byte page and returns offset zero for each fresh input.
The function copies the bytes to private GC storage and retains no reference to the input page after the call.
Reusing this page depends on having one string argument, a scalar result and no reentrant calls.
The page limit applies to the encoded input only.
Oversized requests trap and the host must discard the failed instance.

Run `tests/commands.sh --compiler "$(node tools/local-compiler.mjs)" --native component-string` with the [Wasmtime C SDK](../host/README.md#viewport) to exercise repeated calls and the exact page boundary.
