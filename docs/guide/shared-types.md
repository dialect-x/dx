# Pass one price between two interfaces

Use `dx example market` with dX v0.32.0 or later to try the [market library](../../support/app/market/lib.dx).
A dX buyer can choose between offers of its own type.
A component client can pass a price from a catalog to a sale and recover a rejected price from an error.
You can replace the market with Rust without recompiling that client.

## Use the dX library

From an empty directory, copy the project and run the [buyer](../../support/app/offers/choose.dx).

```sh
dx example market demo
cd demo
dx run --workspace . offers/choose.dx
```

The program prints `Market Hall`.
It passes [`price/first-valid`](../../support/app/market/price.dx) a function that reads the cents from its own `Offer` record.
The function skips the closed seller with a zero price and returns the first positive offer.
The caller keeps the seller's name without putting it in the component contract.

## Use the same price in two interfaces

From v0.34.0 onward, the [price module](../../support/app/market/price.dx) owns both `Price` and the `Problem` returned for a bad quote.
The buyer keeps a `price/Price` inside each offer.
The [component entry points](../../support/app/market/wasm.dx) select those same types for the Wasm contract.

```dx
; Stores a price in cents.
(export/type types--price price/Price)

; Explains a rejected price.
(export/type types--problem price/Problem)
```

A dX caller can match `(Bad item)` from `price/quote`.
The [component client](../../support/app/basket/logic.dx) still matches `(case-bad item)` and needs only the WIT package.
The v0.33.0 example declared both types in `wasm.dx` and published the same WIT.

The `read--get` function returns a `types--price` and `sale--quote` accepts one.
The `sale--price` function also uses the name `price`, so the [generated WIT](../../support/app/market/wit/lib.wit) uses a local alias in `sale`.

```wit
use types.{price as types-price};
```

The alias names the same record.
The [buyer world](../../support/app/offers/wit/lib.wit) imports just `read` and `sale`.
The [basket](../../support/app/basket/wit/lib.wit) includes that world and exports a single check.

Verify the contract and build both components from `demo`.
Use a [component toolchain](component.md) with wasm-tools and Wasmtime.

```sh
dx deps --wit --target shop --check-contract market
(cd basket && dx build --workspace .. --target check -o ../client.wasm)
(cd market && dx build --target shop -o ../market.wasm)
dx deps --wit --target shop --check-adapters wasm --check-component market.wasm market
dx deps --workspace . --wit --target check --check-adapters logic --check-component client.wasm basket
dx compose client.wasm --with market.wasm -o linked.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' linked.wasm
```

The result is `true`.
The [client](../../support/app/basket/logic.dx) checks a price of 4,294,967,338 cents and submits a second price of −4,294,967,298 cents.
It checks both the rejection case and the exact signed amount inside it.
Both numbers need more than 32 bits.

## Change the implementation

For this optional step, use Cargo with the `wasm32-unknown-unknown` target.
The first build needs the crates in [Cargo.lock](../../support/app/rust-market/Cargo.lock).
The [Rust provider](../../support/app/rust-market/src/lib.rs) generates its bindings from the documented WIT alone.

```sh
dx deps --wit --target shop --export rust-market/wit --docs market
cp client.wasm original.wasm
cargo build --manifest-path rust-market/Cargo.toml --target wasm32-unknown-unknown --locked --release --target-dir rust-build
wasm-tools component new rust-build/wasm32-unknown-unknown/release/rust_market.wasm -o rust.wasm
dx deps --wit --target shop --check-component rust.wasm market
dx compose client.wasm --with rust.wasm -o rust-linked.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' rust-linked.wasm
cmp original.wasm client.wasm
```

The Rust build returns `true` through the same client.
The comparison prints nothing.
Send just `rust-market` to a Rust implementer, including its exported `wit` directory.
To start a new dX implementation from the same files, [generate stubs](../spec/components.md#starting-from-an-existing-wit-world).

## Review a change to the price

The basket depends on `offers` and reaches `market` through it.
A change to `amount` from `s64` to `u64` leaves the dX adapter's 64-bit storage unchanged.
It changes what the negative input means and invalidates the old component.

For a [proposed Git update](../spec/dependencies.md#transferring-a-proposed-lock), save the client's [world report](../spec/components.md#comparing-a-wit-world) before changing the pin.
Check the existing component and its adapters together with `dx deps --wit --candidate proposed.lock --target check --check-adapters logic --check-component client.wasm basket`.
The report identifies the change under `example:market/types@1.0.0` even though the buyer names just `read` and `sale`.
