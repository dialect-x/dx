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
