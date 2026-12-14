# Component hosts

## Viewport

The [widget](../app/viewport/widget.dx) asks for the viewport width and returns the left coordinate that centers it.
Its [world](../wit/viewport/0.1.0/widget.wit) declares a required `width` import.
The core module imports `"$root" "width"` because the function belongs directly to the world.
The component exposes the name `width` to its host.

The [example host](viewport.c) supplies only this function and only with an explicit `--allow-width N` grant.
Without the grant, linking fails before the host calls the guest.
No WASI interfaces are linked.
The one-shot host limits the component file to 1 MiB and guest execution to one million fuel units.
Use it for this example with trusted inputs.
It does not bound compiler memory or wall time.

Run from the checkout root on Linux with the self-hosted compiler, wasm-tools, a C compiler and the Wasmtime 48.0.11 C SDK.

```sh
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -r -- "$work"' EXIT
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  cc -O2 -Wall -Wextra -Werror -I"$sdk/include" host/viewport.c \
    -L"$sdk/lib" -lwasmtime -Wl,-rpath,"$sdk/lib" -o "$work/viewport"
  (cd app/viewport && ../../dx build --workspace ../.. --target widget -o "$work/widget.wasm")
  if "$work/viewport" "$work/widget.wasm" 50; then exit 1; fi
  "$work/viewport" --allow-width 800 "$work/widget.wasm" 50
)
```

Expect a missing import diagnostic followed by `375`.
An odd spare pixel stays on the right.
A negative or oversized widget returns `-1`.
