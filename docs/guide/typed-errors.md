# Exchange typed errors with a native C provider

[Documentation](../index.md#walkthroughs) · [Separate library interfaces](library.md) · [Generating enums and variants](../spec/components.md#generating-enums-and-variants)

A checkout asks for a shipping quote.
On success it receives the total in cents.
On failure it can distinguish an empty parcel, a rejected quantity and a rejected price.

Build the checkout once and run it against three implementations of the same [interface](../../support/app/shipping/wit/lib.wit).
The first two work offline with dX v0.30.0 or later, `wasm-tools` and Wasmtime.
The optional C host uses dX v0.31.0 or later, Git, a C11 compiler and the [Wasmtime C SDK](scripts.md#native-build-tools).
For dX v0.30.0, follow [the original C build](https://github.com/dialect-x/dx/blob/6992bfd320d787740de7730f089340c3da9a160adad3ebab73e546ac3ae89549/docs/guide/typed-errors.md#serve-the-same-client-from-c).

## Start with the contract

```sh
dx example shipping demo
cd demo
dx deps --wit --target carrier --check-contract shipping
dx deps --wit --target carrier --check-adapters wasm shipping
dx deps --wit --target carrier --export shared --docs shipping
cat shared/lib.wit
```

The [dX provider](../../support/app/shipping/wasm.dx) declares both choices with `export/enum`.
Every service is just a name, so the generated WIT uses `enum`.
The problem cases carry different values, so the generated WIT uses `variant`.

```wit
enum service { ground, priority, pickup }
record parcel { via: service, pieces: s32, cents: s64 }
variant problem { empty, count(s32), price(s64) }
estimate: func(item: parcel) -> result<s64, problem>;
```

The [client](../../support/app/checkout/report.dx) matches each reply against its own types generated from WIT.
For example, sending a price of −4,294,967,298 cents must give back that exact value in `price`.
Truncating it to 32 bits would give −2.

```sh
dx deps --workspace . --wit --target report --check-adapters report checkout
(cd checkout && dx build --workspace .. --target report -o ../client.wasm)
dx deps --workspace . --wit --target report --check-component client.wasm checkout
cp client.wasm original.wasm
```

## Swap two components

Build the dX provider and a second one written in [WebAssembly text](../../support/app/shipping/other.wat).
Both must satisfy the same world.

```sh
(cd shipping && dx build --target carrier -o ../first.wasm)
wasm-tools component embed --world carrier shared shipping/other.wat -o core.wasm
wasm-tools component new core.wasm -o second.wasm
for name in first second; do
  dx deps --wit --target carrier --check-component "$name.wasm" shipping
  dx compose client.wasm --with "$name.wasm" -o "$name-linked.wasm"
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'exercise()' "$name-linked.wasm"
done
cmp original.wasm client.wasm
```

Each call should print `true`.
The six requests in each call cover all services and errors on one component instance.

## Serve the same client from C

The [native provider](../../support/app/shipping/native/provider.c) calculates the price in C.
It implements `bill_estimate` and sets the error tag and matching payload when rejecting a request.
The client also exports the [WASI command entry point](../../support/app/checkout/wit/lib.wit), which runs the same checks and reports failure through its exit status.

Pin the [header generator and C runtime](https://github.com/dialect-x/pkg/tree/637bd287ece281df552cb1c14d2221aeed7bcd75e92a8c2861308e4066f2e8a9/incubator/tooling/wit-c) together.
Keep this build tool in a separate project so it adds no dependency to the client.
Only the initial `dx fetch` needs a network connection.

```sh
pin=637bd287ece281df552cb1c14d2221aeed7bcd75e92a8c2861308e4066f2e8a9
mkdir host-tools
printf '(library "host-tools" (depend bindings (git "https://github.com/dialect-x/pkg.git" "%s" "incubator/tooling/wit-c")))\n' "$pin" >host-tools/lib.dx
dx fetch host-tools
cat host-tools/dx.lock
```

Check that the `wit-c` entry names this commit and lists `main.dx` and all five files under [`share/`](../spec/dependencies.md#sharing-source-files-with-other-tools).
Its digest should be `0e4a311cce56701224308f7e88e76d7a58c486d9156886e8e0856bd88cf67466`.
[Unpack the verified files](../spec/dependencies.md#unpacking-one-dependency) offline into a new directory using the nickname `bindings`.

```sh
dx fetch --locked --unpack bindings tool host-tools
ls tool/share
```

Review the extracted sources before compiling or running them.
Set `WASMTIME_C_API` to the absolute path of the unpacked SDK.
Generate the header with the prefix `bill`, compile the host and give it the unchanged client.

```sh
native=tool/share
sdk=$WASMTIME_C_API
wasm-tools component wit shared --json >rate.json
dx run tool/main.dx example:shipping/rate@1.0.0 bill <rate.json >rate.h
cc -std=c11 -I. -I"$native" -isystem "$sdk/include" \
  shipping/native/provider.c "$native/wit-command.c" "$native/wit.c" \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o host
./host client.wasm && echo 'All six quotes matched'
cmp original.wasm client.wasm
```

Try changing the priority fee in `provider.c` from 700 to 701 and rebuilding the host.
The interface still matches, but the command now exits with a failure because the total changed.
