#!/usr/bin/env bash
# Passes one record through two exported interfaces and a typed error.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx shared interfaces XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
"$dx" example market demo
cd demo
"$dx" test market/price.dx
"$dx" run --workspace . offers/choose.dx | cmp - <(printf 'Market Hall\n')

shop() {
  "$dx" deps --wit --target shop "$@" market
}
shop --check-contract
shop --write-contract
shop --check-contract
grep -Fxq '  use types.{price as types-price};' market/wit/lib.wit
grep -Fxq '  use types.{price};' market/wit/lib.wit
shop --export shared --docs
grep -Fxq '  /// Stores a price in cents.' shared/lib.wit
shop --check-adapters wasm
shop --export-adapters wasm | cmp - market/adapter.dx
grep -Fq '((Bad case-value)' market/adapter.dx
grep -Fq '(case-bad record--price)' basket/wit-type.dx
shop --write-adapters wasm
grep -Fxq '(export/type record--price wit-implementation/types--price)' market/wit-type.dx
(cd market; "$dx" build --target shop -o ../provider.wasm)
shop --check-adapters wasm --check-component provider.wasm
wasm-tools component wit provider.wasm >retained
grep -Fq 'export example:market/types@1.0.0;' retained
if grep -Fq 'import ' retained || grep -Fq 'first-valid' retained; then exit 1; fi

# The client includes the buyer's world and reaches the two interfaces through offers.
"$dx" deps --workspace . --wit --target check --check-adapters logic basket
(cd basket; "$dx" build --workspace .. --target check -o ../client.wasm)
"$dx" deps --workspace . --wit --target check --check-component client.wasm --check-adapters logic basket
"$dx" compose client.wasm --with provider.wasm -o linked.wasm
wasm-tools component wit linked.wasm >linked.wit
if grep -Fq 'import ' linked.wit; then exit 1; fi
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' linked.wasm | cmp - <(printf 'true\n')

# Regenerate a provider from the WIT without the original implementation.
mkdir replacement
cat >replacement/lib.dx <<'DX'
(library "replacement"
  (target shop (component "adapter.dx") (world "example:market/shop@1.0.0")))
DX
cp -R shared replacement/wit
"$dx" deps --wit --target shop --export-stubs replacement >replacement/stub.dx
"$dx" deps --wit --target shop --write-adapters stub replacement
"$dx" deps --wit --target shop --check-adapters stub replacement
(cd replacement; "$dx" build --target shop -o ../stub.wasm)
shop --check-component stub.wasm

# Reuse the locked Rust bindings toolchain with just the exported WIT and a new implementation.
if [[ ${2-} == --rust ]]; then
  mv shared rust-market/wit
  cp client.wasm original.wasm
  cargo build --manifest-path rust-market/Cargo.toml --target wasm32-unknown-unknown \
    --locked --release --target-dir "$work/rust"
  wasm-tools component new "$work/rust/wasm32-unknown-unknown/release/rust_market.wasm" -o rust.wasm
  shop --check-component rust.wasm
  "$dx" compose client.wasm --with rust.wasm -o rust-linked.wasm
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'verify()' rust-linked.wasm | cmp - <(printf 'true\n')
  cmp original.wasm client.wasm
fi

# A list alias keeps the name of its element from a type-only interface.
mkdir route
(
  cd route
  cat >lib.dx <<'DX'
(library "route"
  (target provider (component "adapter.dx")
    (world "dx:route/provider@1.0.0")))
DX
  cat >wasm.dx <<'DX'
(import std/array)
(import std/option)

; Returns the first stop when a route is nonempty.
(export/fn route--first [(path route--path)] (option/T types--stop)
  (array/maybe-get path 0))

; Lists stops in travel order.
(export/type route--path (array/T types--stop))

; Identifies a stop by its published number.
(export/type types--stop i64/T)
DX
  route() {
    "$dx" deps --wit --target provider "$@"
  }
  route --write-contract
  route --check-contract
  route --write-adapters wasm
  route --check-adapters wasm
  "$dx" build --target provider -o stops.wasm
  route --check-component stops.wasm
  wasm-tools component wit stops.wasm >retained
  grep -Fq 'type stop = s64;' retained
  grep -Fq 'type path = list<stop>;' retained
  grep -Fq 'first: func(path: path) -> option<stop>;' retained
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'first([8589934593, 8])' stops.wasm | cmp - <(printf 'some(8589934593)\n')
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'first([])' stops.wasm | cmp - <(printf 'none\n')
  cp wit/lib.wit saved.wit
  sed 's/types--stop i64\/T/types--stop i32\/T/' wasm.dx >changed.dx
  mv changed.dx wasm.dx
  if route --check-contract >out 2>err; then exit 1; fi
  grep -Fq 'Outdated WIT contract' err
  cmp saved.wit wit/lib.wit
)

# Each record is valid alone, but the interfaces would use each other.
cp market/wit/lib.wit saved.wit
cp provider.wasm saved.wasm
cat >>market/wasm.dx <<'DX'

; Names the choice made at the sale.
(export/enum sale--choice (case-one))

; Introduces a reverse dependency from types to sale.
(export/fn types--accept [(value sale--choice)] unit/T ())
DX
if shop --write-contract >cycle.out 2>cycle.err; then exit 1; fi
grep -Fq 'WIT interface cycle: sale uses types' cycle.err
cmp saved.wit market/wit/lib.wit
if (cd market; "$dx" build --target shop -o ../provider.wasm) >build.out 2>build.err; then exit 1; fi
grep -Fq 'WIT interface cycle: sale uses types' build.err
cmp saved.wasm provider.wasm
echo 'Shared WIT record, alias and cycle checks passed'
