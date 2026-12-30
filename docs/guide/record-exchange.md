# Pass a rectangle between dX and Rust

[Documentation](../index.md#walkthroughs) · [Library interfaces](library.md) · [Record layout](../spec/components.md#record-results)

Build one client that calls the same function twice.
It sends a rectangle with two signed 64-bit coordinates through a component interface.
Replace the dX implementation with Rust, then try a third implementation that moves the rectangle twice as far.

Use [dX v0.29.0](../../releases/v0.29.0.md) or later with `wasm-tools` and Wasmtime.
The first and last examples work without Rust.

## Build the client once

```sh
dx example shapes demo
cd demo
dx deps --wit --target geometry --check-contract shapes
dx deps --wit --target geometry --check-adapters server/wasm shapes
dx deps --workspace . --wit --target distance --check-adapters logic distance
(cd distance && dx build --workspace .. --target distance -o ../client.wasm)
dx deps --workspace . --wit --target distance --check-component client.wasm distance
```

The [library](../../support/app/shapes/lib.dx) selects the `layout` world.
Its [implementation](../../support/app/shapes/src/server/wasm.dx) exports `bounds--point`, `bounds--box` and `bounds--move`.
The [generated contract](../../support/app/shapes/wit/lib.wit) describes the two records and the function in the `bounds` interface.
The [client world](../../support/app/shapes/wit/client.wit) lives in a second WIT file in the same package.
The [client manifest](../../support/app/distance/lib.dx) selects it through `(from shapes)`.

The [client](../../support/app/distance/logic.dx) starts with a right edge of 5.
It moves the rectangle by −3 and then by 1.
It checks that the width stays at 4 and that the vertical coordinates survive both calls.
Those coordinates exceed the signed 32-bit range.

## Run the dX provider

```sh
(cd shapes && dx build --target geometry -o ../geometry.wasm)
dx deps --wit --target geometry --check-component geometry.wasm shapes
dx compose client.wasm --with geometry.wasm -o first.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'distance()' first.wasm
```

The result is `3`.
The [provider adapter](../../support/app/shapes/src/server/wit-type.dx) shares the implementation's record types through aliases.
The [client bindings](../../support/app/distance/wit-type.dx) declare their own records, so the client needs only WIT to use this interface.

## Replace the provider with Rust

Use Rust with Cargo and the [`wasm32-unknown-unknown` target](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html).
The first build needs the crates in the [lockfile](../../support/app/rust-shapes/Cargo.lock).
The [Rust implementation](../../support/app/rust-shapes/src/lib.rs) uses [`wit_bindgen::generate!`](https://docs.rs/wit-bindgen/latest/wit_bindgen/macro.generate.html) to read the same WIT and implement the generated trait.
It updates both horizontal coordinates with wrapping addition.

```sh
cargo build --manifest-path rust-shapes/Cargo.toml --target wasm32-unknown-unknown --release --locked
wasm-tools component new rust-shapes/target/wasm32-unknown-unknown/release/rust_shapes.wasm -o rust.wasm
dx deps --wit --target geometry --check-component rust.wasm shapes
dx compose client.wasm --with rust.wasm -o second.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'distance()' second.wasm
```

The result is again `3`.
To give the Rust author a separate copy of the contract, export the WIT beside their crate.
The Rust source expects the directory `../shapes/wit` relative to its manifest.

```sh
mkdir -p independent/shapes independent/rust-shapes
cp -R rust-shapes/src rust-shapes/Cargo.toml rust-shapes/Cargo.lock independent/rust-shapes/
dx deps --wit --target geometry --export independent/shapes/wit --docs shapes
(cd independent/rust-shapes && cargo build --target wasm32-unknown-unknown --release --locked)
```

## Check behavior after linking

A [component check](../spec/components.md#checking-a-replacement-component) verifies the interface.
The [WebAssembly text implementation](../../support/app/shapes/other.wat) passes the same check and doubles each move.

```sh
wasm-tools component embed --world layout shapes/wit shapes/other.wat -o core.wasm
wasm-tools component new core.wasm -o double.wasm
dx deps --wit --target geometry --check-component double.wasm shapes
dx compose client.wasm --with double.wasm -o third.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'distance()' third.wasm
```

The result is `1` because the moves are now −6 and 2.
The same `client.wasm` took part in all three links.

## Change a field

When editing [`wasm.dx`](../../support/app/shapes/src/server/wasm.dx), regenerate the contract before refreshing the adapters.

```sh
dx deps --wit --target geometry --write-contract shapes
dx deps --wit --target geometry --write-adapters server/wasm shapes
dx deps --workspace . --wit --target distance --write-adapters logic distance
```

Changing `y` from `i64/T` to `i32/T` breaks the interface even though the function still accepts a `box`.
The [record test](../../tests/commands/component-records.sh) checks this change and makes sure stale bindings cannot replace the last working files.
For a pinned library, [preview the client's world](library.md#review-a-proposed-update) before accepting an update.
