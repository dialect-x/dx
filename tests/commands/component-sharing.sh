#!/usr/bin/env bash
# Passes one record through two exported interfaces and a typed error.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx shared interfaces XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
mkdir -p provider/wit client/wit
cp "$repo/tests/fixtures/wit-sharing/wasm.dx" provider/
cp "$repo/tests/fixtures/wit-sharing/logic.dx" client/
cat >provider/lib.dx <<'DX'
(library "provider"
  (target shop (component "adapter.dx") (world "test:rates/shop@1.0.0")))
DX
cat >client/lib.dx <<'DX'
(library "client"
  (depend rates (path "../provider"))
  (wit (depend rates))
  (target test (component "adapter.dx") (world "test:client/evaluate@1.0.0")))
DX
cat >client/wit/lib.wit <<'WIT'
package test:client@1.0.0;
world evaluate {
  import test:rates/read@1.0.0;
  import test:rates/sale@1.0.0;
  export verify: func() -> bool;
}
WIT

shop() {
  "$dx" deps --wit --target shop "$@" provider
}
shop --write-contract
shop --check-contract
grep -Fxq '  use types.{price as types-price};' provider/wit/lib.wit
grep -Fxq '  use types.{price};' provider/wit/lib.wit
shop --export shared --docs
grep -Fxq '  /// Stores a price in cents.' shared/lib.wit
shop --write-adapters wasm
shop --check-adapters wasm
grep -Fxq '(export/type record--price wit-implementation/types--price)' provider/wit-type.dx
(cd provider; "$dx" build --target shop -o ../provider.wasm)
shop --check-component provider.wasm
wasm-tools component wit provider.wasm >retained
grep -Fq 'export test:rates/types@1.0.0;' retained
if grep -Fq 'import ' retained; then exit 1; fi

# The client names just the two interfaces with functions.
"$dx" deps --workspace . --wit --target test --write-adapters logic client
(cd client; "$dx" build --workspace .. --target test -o ../client.wasm)
"$dx" compose client.wasm --with provider.wasm -o linked.wasm
wasm-tools component wit linked.wasm >linked.wit
if grep -Fq 'import ' linked.wit; then exit 1; fi
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' linked.wasm | cmp - <(printf 'true\n')

# Regenerate a provider from the WIT without the original implementation.
mkdir replacement
cp provider/lib.dx replacement/
cp -R shared replacement/wit
"$dx" deps --wit --target shop --export-stubs replacement >replacement/stub.dx
"$dx" deps --wit --target shop --write-adapters stub replacement
"$dx" deps --wit --target shop --check-adapters stub replacement
(cd replacement; "$dx" build --target shop -o ../stub.wasm)
shop --check-component stub.wasm

# Reuse the locked Rust bindings toolchain with just the exported WIT and a new implementation.
if [[ ${2-} == --rust ]]; then
  mkdir -p foreign/src
  cp "$repo"/app/rust-shapes/Cargo.{toml,lock} foreign/
  cp "$repo/tests/fixtures/wit-sharing/lib.rs" foreign/src/
  mv shared foreign/wit
  cp client.wasm original.wasm
  cargo build --manifest-path foreign/Cargo.toml --target wasm32-unknown-unknown \
    --locked --release --target-dir "$work/rust"
  wasm-tools component new "$work/rust/wasm32-unknown-unknown/release/rust_shapes.wasm" -o rust.wasm
  shop --check-component rust.wasm
  "$dx" compose client.wasm --with rust.wasm -o rust-linked.wasm
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' rust-linked.wasm | cmp - <(printf 'true\n')
  cmp original.wasm client.wasm
fi

# Each record is valid alone, but the interfaces would use each other.
cp provider/wit/lib.wit saved.wit
cp provider.wasm saved.wasm
cat >>provider/wasm.dx <<'DX'

; Names the choice made at the sale.
(export/enum sale--choice (case-one))

; Introduces a reverse dependency from types to sale.
(export/fn types--accept [(value sale--choice)] unit/T ())
DX
if shop --write-contract >cycle.out 2>cycle.err; then exit 1; fi
grep -Fq 'WIT interface cycle: sale uses types' cycle.err
cmp saved.wit provider/wit/lib.wit
if (cd provider; "$dx" build --target shop -o ../provider.wasm) >build.out 2>build.err; then exit 1; fi
grep -Fq 'WIT interface cycle: sale uses types' build.err
cmp saved.wasm provider.wasm
echo 'Shared WIT record, alias and cycle checks passed'
