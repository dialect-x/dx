# Dusk Ferry

Steer a boat between five lanterns or let two pilots show you the route.
Use Bash, dX and Wasmtime 48 with trusted sources.
Run the blocks below from the directory containing `examples`, `host` and `support`.
Put the installed `dx` command on `PATH`.

## Play offline

Start with no `build` directory.
The page builder reads the three modules and the browser assets in that directory.

```sh
(
  set -euC
  dx test --workspace . examples/navigation examples/dusk/harbor.dx examples/dusk/waterfront.dx support/vendor/frame
  mkdir build
  cp host/gpu/web/{dusk.html,frame.mjs,icon-dark.svg,voyage.mjs} build/
  dx build --workspace . --module examples/dusk/ferry.dx -o build/ferry.wasm
  dx build --workspace . --module examples/dusk/adapter.dx -o build/glide.wasm
  dx build --workspace . --module examples/dusk/brake.dx -o build/brake.wasm
  dx build host/gpu/web/dusk.dx -o build/page.wasm
  cd build
  wasmtime run --dir . -W gc=y,function-references=y,tail-call=y,exceptions=y page.wasm > index.html
)
```

Open `build/index.html` directly in a browser with WasmGC and module workers.
You can move this one file anywhere.
Hold an arrow key, press A or D or use the buttons.
The diamond shows where the boat will coast to a stop.
Release when it turns green and wait for the bar to fill.
Light all five lanterns in 25 seconds.
Press Escape to pause or R to start over.

Choose **Watch pilot** and steer partway through to take over.
**Save** downloads the controls through the current tick.
**Open** checks a recording before replacing your voyage.

## Exchange recordings

Generate one recording for each [pilot](../navigation/pilot.dx) and play them back with the same [ferry](ferry.dx).
The [interface](wit/lib.wit) lets the pilots take turns without recompiling either the [recorder](record.dx) or the [simulation](../navigation/voyage.dx).

```sh
(
  set -euC
  dx build --workspace . examples/dusk/record.dx -o build/record.wasm
  dx build --workspace . examples/dusk/replay.dx -o build/replay.wasm
  cd build
  run=(wasmtime run -W gc=y,function-references=y,tail-call=y,fuel=50000000,max-memory-size=4194304 --preload ferry=ferry.wasm)
  for pilot in glide brake; do
    "${run[@]}" --preload "pilot=$pilot.wasm" record.wasm > "$pilot.txt"
    "${run[@]}" replay.wasm < "$pilot.txt" > "$pilot.log"
    tail -n 1 "$pilot.log"
  done
)
```

Glide finishes on tick 625 and Brake on tick 629.
Open `build/glide.txt` or `build/brake.txt` in the game.
To inspect your own trip, copy its recording to `build/mine.txt` and run this block from the same project root.

```sh
(
  cd build &&
  wasmtime run -W gc=y,function-references=y,tail-call=y --preload ferry=ferry.wasm replay.wasm < mine.txt
)
```

Each row gives the tick, position, velocity, lantern count, docking ticks, destination and status.
The last column is 0 while sailing, 1 on success or 2 when time runs out.
A recording stores one of `L`, `.` or `R` for each tick.
The [replay command](replay.dx) rejects invalid controls and input after the voyage ends without printing a partial trace.
