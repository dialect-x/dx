# Component hosts

## Checking host requirements

Use [`dx deps --target NAME --resolve PLATFORM ABI`](../docs/spec/providers.md) to check a component against selected providers.
The [native viewport](viewport-native.json), [browser viewport](viewport-browser.json) and [solver](solver/provider.json) manifests describe the interfaces implemented here.
The [provider checks](../tests/commands/provider.sh) exercise missing capabilities, version and signature differences, ambiguous implementations and denied access.
Run `tests/commands.sh provider` for the selection checks and `tests/commands.sh --native component-host` to exercise the viewport hosts.

### Provider support matrix

| Provider | Interface | Function | Platform | ABI | Runtime features | Grant |
| --- | --- | --- | --- | --- | --- | --- |
| `solver-z3` | `dx:solver/bit-vector@0.1.0` | `check` | `linux-x86-64` | `component` | `component-model`, `function-references`, `gc`, `tail-call`, `wasmtime-48`, `z3` | `solver` |
| `viewport-browser` | `dx:viewport/metrics@0.1.0` | `width` | `browser` | `core` | `function-references` | `width` |
| `viewport-wasmtime` | `dx:viewport/metrics@0.1.0` | `width` | `linux-x86-64` | `component` | `component-model`, `wasmtime-48` | `width` |

These rows describe advertised capabilities.
Deployments still need the listed runtime features and explicit host permissions.
Regenerate the table from the repository root using the [dX matrix tool](../tools/provider-matrix.dx).

```sh
./dx run --read-dir host tools/provider-matrix.dx viewport-browser.json viewport-native.json solver/provider.json
```

## Rust workspace

Use the optional Cargo workspace at the repository root for native hosts.
Keep models, input validation and frame construction in dX.
Use Rust to instantiate components, apply resource limits and communicate with native devices.
The dX compiler and its normal test commands do not require Cargo.

The [frame player](frame/src/lib.rs) generates its bindings from the [scene world](../support/vendor/frame/wit/lib.wit).
It accepts a trusted component of at most 1 MiB and links no imports.
The player limits linear memory to one 64 KiB result page and gives WasmGC objects a separate 4 MiB heap budget.
The host resets a five-million-unit fuel budget on each render.
These limits do not bound compilation, total host memory or wall time.
Discard a player after a guest trap.

Run these checks from a checkout with the [dX seed](../docs/guide/compiler.md#bootstrap-the-standalone-compiler), wasm-tools, Wasmtime and Rust 1.95 or newer.
The integration tests build their own dX components in temporary directories.
Use a current compiler in `DX_COMPILER` to reuse it across builds.

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
./dx test --workspace . support/vendor/frame examples/dusk/harbor.dx
```

The [tests](frame/tests/component.rs) keep a frame alive across later calls, fill the result page with 3,276 distinct records and reject an extra rectangle.
They check the heap budget, initial memory size and denied memory growth separately.
They also reject a component that requires a viewport import.
See the [frame contract](../wit/README.md#frame) to build the guest separately.

For a scene with a fixed design grid, use [`frame/canvas`](../support/vendor/frame/canvas.dx).
[Dusk](../examples/dusk/harbor.dx) starts with `(canvas/create 320 200 width height)`.
Each `canvas/fill` clips to that grid and scales both edges down to whole pixels so adjacent rectangles stay flush.
`canvas/rectangles` snapshots the visible fills for `batch/encode` in paint order.
Empty fills use no slots in the 3,276-rectangle output page.

## Integer verification

The optional [solver host](solver/src/main.rs) links the [bit-vector interface](../wit/README.md#bit-vector-solver) only with the explicit `--allow-solver` grant.
Run the [integer proofs](../verify/arithmetic.md#run-the-proofs) with native builds of Rust, Wasmtime, wasm-tools and the Z3 command on Linux or Apple Silicon macOS.
The host requires exactly `dx:solver/bit-vector@0.1.0` and leaves signature checks to the generated WIT bindings.
The adapter invokes `z3` directly from the search path with ordinary pipes.
Use a trusted component and solver executable.
The host tests use a local stand-in and require no solver installation.

The host accepts a component up to 1 MiB and a validated input module up to 4 KiB per call.
It reserves one 64 KiB linear memory page and a separate 16 MiB GC heap.
Each call receives ten million fuel units and at most one solver request.
The [adapter](solver/src/solver.rs) supplies a 128 MiB Z3 memory limit, caps standard output at 4 KiB and terminates the solver on timeout.
These bounds do not cover component compilation, host memory or the time taken to start the process.

## Rendering a frame

The [GPU renderer](gpu/src/lib.rs) submits the rectangle list as a single instanced draw.
It keeps device resources across frames and clips the integer edges before converting them to floating point.
The [shader](gpu/rectangle.wgsl) accepts the same 20-byte layout as the dX guest.
The host supplies the target texture and owns the device.

Use `Renderer::draw(&texture, &frame)` to fill the target or `Renderer::draw_at(&texture, [x, y], [width, height], &frame)` to center a smaller game or scene.
Pass the viewport width and height to the guest.
The browser equivalents are `paint(texture, bytes, {x, y, width, height})` for WebGPU and `draw(bytes, {x, y, width, height})` for Canvas 2D.
Omit the last argument to draw at the full target size.

Each draw clears the whole image to transparent black and places the clipped rectangles relative to the viewport's top left pixel.
GPU targets must be single-sample 2D render attachments on the same device with the renderer's format.
Only layer zero at mip level zero is drawn.
The viewport must fit inside the image and each dimension must be between 1 and 16384 pixels.
Invalid bounds and malformed rectangle batches are rejected before clearing the image.

The [snapshot example](gpu/examples/snapshot.rs) uses an offscreen Vulkan or Metal adapter.
It prints the adapter name and writes a 960 by 600 PNG without opening a window.
Run these commands from the checkout root with the [Rust host prerequisites](#rust-workspace).
Choose an unused destination path for the PNG.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  (cd examples/dusk && ../../dx build --workspace ../.. --target dusk -o "$work/dusk.wasm")
  cargo run --locked -p dx-gpu --example snapshot -- "$work/dusk.wasm" 40 dusk.png
)
```

Run `cargo test --locked -p dx-gpu --example snapshot -- --include-ignored` on a machine with an adapter.
The device tests check clipping at both signed extremes, viewport offsets, zero extents, translucent layers and transparent pixels.
They allow a one-unit rounding difference on blended channels.
The normal workspace tests need no GPU.

## Offline scene player

The [dX bundler](gpu/web/page.dx) embeds a core Wasm module, the [shared shader](gpu/rectangle.wgsl) and the [browser host](gpu/web/frame.mjs) in one HTML file.
It checks the module's imports, exported memory and render signature before writing the page.
Use only trusted modules.
These checks do not validate the behavior of a guest or limit its execution time.

From the checkout root, choose a new output path and run the following commands.
Use Wasmtime and the pinned [compiler seed](../docs/guide/compiler.md#bootstrap-the-standalone-compiler) at `lib/dx.wasm`.
The page build works without a native SDK, Cargo or wasm-tools.

```sh
(
  set -euC
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  export DX_COMPILER="$PWD/lib/dx.wasm"
  ./dx build --workspace . --module examples/dusk/scene.dx -o "$work/scene.wasm"
  ./dx build host/gpu/web/page.dx -o "$work/page.wasm"
  wasmtime run --dir host/gpu::. -W gc=y,function-references=y,tail-call=y,exceptions=y \
    "$work/page.wasm" < "$work/scene.wasm" > dusk.html
)
```

Open `dusk.html` directly in a browser with WasmGC.
The page uses WebGPU when available and switches to Canvas 2D if the device is lost.
It redraws the current frame without calling the guest again.
It starts paused when the browser requests reduced motion.
Drag the slider to pause on a tick or use Restart to return to tick zero.
A guest trap stops playback and displays the error.
The defaults are 1,440 ticks at 60 ticks per second.
Pass `--ticks N` and `--rate N` after `"$work/page.wasm"` to change the loop.

The browser reads the [core list descriptor](../wit/README.md#frame) before the next call reuses the result page.
The native Rust player receives an owned list through the Component Model.
Run `tests/commands.sh frame-page` to check descriptor bounds, fallback clipping, playback controls, bundling and every tick of Dusk without a browser.

## Play Dusk Ferry

Build a single offline page with its [ferry](../examples/dusk/ferry.dx), [two interchangeable pilots](../examples/dusk/wit/lib.wit) and the Canvas renderer.
Use trusted browser assets and Wasm modules.
The [page builder](gpu/web/dusk.dx) checks the core signatures, rejects imports and omits all output on an error.
The page runs a pilot on a separate worker with a three-second deadline.
The ferry runs on the main thread.

Run this block from the checkout root with Bash, Wasmtime and the [compiler seed](../docs/guide/compiler.md#bootstrap-the-standalone-compiler).
Choose a new output filename.

```sh
(
  set -euC
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  export DX_COMPILER="$PWD/lib/dx.wasm"
  cp host/gpu/web/{dusk.html,frame.mjs,icon-dark.svg,voyage.mjs} "$work/"
  ./dx build --workspace . --module examples/dusk/ferry.dx -o "$work/ferry.wasm"
  ./dx build --workspace . --module examples/dusk/adapter.dx -o "$work/glide.wasm"
  ./dx build --workspace . --module examples/dusk/brake.dx -o "$work/brake.wasm"
  ./dx build host/gpu/web/dusk.dx -o "$work/page.wasm"
  wasmtime run --dir "$work::." -W gc=y,function-references=y,tail-call=y,exceptions=y \
    "$work/page.wasm" > ferry.html
)
```

Open `ferry.html` directly in a browser with WasmGC and module workers.
Hold the left or right button, use the arrow keys or press A and D.
The first movement starts the clock.
The diamond predicts where the boat will stop.
Release when it turns green and wait for the bar to fill.
Light all five lanterns within 25 seconds.
Use Escape to pause or resume and R to start over.
Switching away from the page pauses the game and cancels an unfinished pilot.

Choose **Glide** or **Brake** and select **Watch pilot**.
Steer during playback to take over and keep the earlier controls in your recording.
**Save** writes the controls through the current tick.
Use **Open** with this file or a [recording from Wasmtime](../examples/README.md#record-a-ferry-voyage).
A short recording pauses after its last tick.
Invalid input leaves your current voyage intact.

Run `tests/commands.sh dusk frame-page` to compare both pilots and an expired voyage on Wasmtime and V8.
The browser host redraws every tick before checking the state against the recorded trace.

## Viewport

The [widget](../tests/fixtures/component/viewport/widget.dx) asks for the viewport width and returns the left coordinate that centers it.
Its [world](../tests/fixtures/component/viewport/wit/widget.wit) imports `dx:viewport/metrics@0.1.0`.
The [component host](viewport.c) checks the exact interface version and the `width() -> s32` signature before linking.
It supplies the function only with an explicit `--allow-width N` grant.
Without the grant, linking fails before the host calls the guest.
No WASI interfaces are linked.
The one-shot host limits the component file to 1 MiB and guest execution to one million fuel units.
Use it for this example with trusted inputs.

It does not bound compiler memory or wall time.

The widget can also use either of the package-owned [compact](../tests/fixtures/component/viewport/host/compact/provider.json) and [wide](../tests/fixtures/component/viewport/host/wide/provider.json) dX providers.
Their component builds target `wasm32-unknown-unknown` and publish both a core module and a component.
On Linux amd64, Linux ARM64 or Apple Silicon macOS, put `wasm-tools` and `wasmtime` on `PATH` and run the following from the checkout root.
Keep `linux-x86-64` on every host because that is the [deployment platform](../tests/fixtures/component/viewport/host/compact/provider.json) declared by both providers.

```sh
(
  export PATH="$PWD:$PATH"
  cd tests/fixtures/component/viewport
  for id in compact wide; do
    dx build --target widget --build-provider wasm32-unknown-unknown release "$id"
    dx run --target widget --compose-providers linux-x86-64 wasm32-unknown-unknown release \
      --feature component-model --feature wasmtime-48 --grant width --select-provider "$id" --invoke 'center(50)'
  done
)
```

The calls return 175 for `compact` and 375 for `wide`.
The explicit selection and width grant are checked before composition.
The composed guest receives the fixed width from the selected component without importing a host function at runtime.
Run `tests/commands.sh provider` to exercise the package build and both guest invocations.

Run from the checkout root on Linux with the self-hosted compiler, wasm-tools, a C compiler and the Wasmtime 48.0.11 C SDK.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  cc -O2 -Wall -Wextra -Werror -I"$sdk/include" host/viewport.c \
    -L"$sdk/lib" -lwasmtime -Wl,-rpath,"$sdk/lib" -o "$work/viewport"
  (cd tests/fixtures/component/viewport && ../../../../dx build --workspace ../../../.. --target widget -o "$work/widget.wasm")
  if "$work/viewport" "$work/widget.wasm" 50; then exit 1; fi
  "$work/viewport" --allow-width 800 "$work/widget.wasm" 50
)
```

Expect a missing import diagnostic followed by `375`.
An odd spare pixel stays on the right.
A negative or oversized widget returns `-1`.

To run both hosts from one build, use `(cd tests/fixtures/component/viewport && ../../../../dx build --workspace ../../../.. --target widget --out-dir out)`.
Read [the inventory](../docs/spec/components.md#component-output-directories) at `tests/fixtures/component/viewport/out/artifacts.json` and resolve each file path relative to `tests/fixtures/component/viewport/out/`.
The [host test](../tests/component-host.mjs) passes the `component` file to the C executable and the `core` file to the JavaScript adapter.

### Browser and headless JavaScript

Build the same widget with `(cd tests/fixtures/component/viewport && ../../../../dx build --workspace ../../../.. --module --target widget)`.
Read `tests/fixtures/component/viewport/widget.core.wasm` after the component passes validation.
Give the [core adapter](viewport.mjs) a compiled module and a nonnegative signed 32-bit pixel width.
For example, with the file contents in `bytes` use the following code in a browser or Node.js.

```js
import {bindWidget} from './host/viewport.mjs'

const center = bindWidget(await WebAssembly.compile(bytes), {allowWidth: 800})
console.log(center(50)) // Prints 375.
```

Each binding keeps its own width.
Omitting the grant fails even when the page has a viewport.
The adapter links core Wasm directly and checks the `width` and `center` signatures with typed Wasm functions.
Core `i32` carries no signedness information.
Use the component host for WIT validation and canonical ABI linking.
Run `tests/commands.sh --native component-host` for [shared edge cases](../tests/component-host.mjs) on Wasmtime and V8.
