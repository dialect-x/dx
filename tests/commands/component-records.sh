#!/usr/bin/env bash
# Links one client to generated dX records and to an independently laid out Wasm implementation.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx records XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
features=gc=y,function-references=y,tail-call=y
"$dx" example shapes demo
cd demo
geometry() {
  "$dx" deps --wit --target geometry "$@" shapes
}

geometry --check-contract
geometry --check-adapters server/wasm
geometry --type-declarations | cmp - shapes/src/server/wit-type.dx
grep -Fxq '(export/type record--point wit-implementation/bounds--point)' shapes/src/server/wit-type.dx
grep -Fxq '(export/type record--box wit-implementation/bounds--box)' shapes/src/server/wit-type.dx
(cd shapes; "$dx" build --target geometry -o ../first.wasm)
geometry --check-component first.wasm

# The WAT provider takes the same arguments and writes the two aligned points to linear memory.
geometry --export shared --docs
grep -Fxq '  /// Describes a rectangle by its two corners.' shared/lib.wit
wasm-tools component embed --world layout shared shapes/other.wat -o other.wasm
wasm-tools component new other.wasm -o second.wasm
geometry --check-component second.wasm

# The second implementation translates each corner twice as far.
"$dx" deps --workspace . --wit --target distance --check-adapters logic distance
(cd distance; "$dx" build --workspace .. --target distance -o ../client.wasm)
cp client.wasm saved.wasm
for provider in first second; do
  "$dx" compose client.wasm --with "$provider.wasm" -o "$provider-linked.wasm"
  wasmtime run -W "$features" --invoke 'distance()' "$provider-linked.wasm" >"$provider.result"
done
cmp saved.wasm client.wasm
cmp first.result <(printf '3\n')
cmp second.result <(printf '1\n')

# The optional Rust component uses bindings generated from the library's WIT.
if [[ ${2-} == --rust ]]; then
  cargo build --manifest-path rust-shapes/Cargo.toml --target wasm32-unknown-unknown \
    --locked --release --target-dir "$work/rust"
  wasm-tools component new "$work/rust/wasm32-unknown-unknown/release/rust_shapes.wasm" -o rust.wasm
  geometry --check-component rust.wasm
  "$dx" compose client.wasm --with rust.wasm -o rust-linked.wasm
  wasmtime run -W "$features" --invoke 'distance()' rust-linked.wasm | cmp first.result -
  cmp saved.wasm client.wasm
fi

# A client that imports only bounds must keep its names when another interface introduces point.
cp -R shapes original
printf '\n' >>shapes/src/server/wasm.dx
cat "$repo/tests/fixtures/record-exchange/scale.dx" >>shapes/src/server/wasm.dx
geometry --write-contract
geometry --write-adapters server/wasm
"$dx" deps --workspace . --wit --target distance --check-adapters logic distance
(cd distance; "$dx" build --workspace .. --target distance -o ../rebuilt.wasm)
cmp saved.wasm rebuilt.wasm

# An earlier world can shift the graph indices of both records without changing either binding.
cat >shapes/wit/aaa.wit <<'WIT'
package example:shapes@1.0.0;

interface alpha {
  record point { q: u64 }
  length: func(v: point) -> u64;
}

world arith {
  export alpha;
}
WIT
geometry --check-adapters server/wasm
"$dx" deps --workspace . --wit --target distance --check-adapters logic distance
(cd shapes; "$dx" build --target geometry -o ../extended.wasm)
geometry --check-component extended.wasm
"$dx" compose saved.wasm --with extended.wasm -o extended-linked.wasm
wasmtime run -W "$features" --invoke 'distance()' extended-linked.wasm | cmp first.result -
mv shapes extended
mv original shapes

# Neither an edited contract nor a changed field may replace the last good adapters.
cp -R shapes/src saved
stale() {
  local status=0
  geometry "$@" >|output 2>|error || status=$?
  test "$status" = 1
  test ! -s output
  grep -Fq 'Outdated WIT contract' error
  cmp saved/server/adapter.dx shapes/src/server/adapter.dx
  cmp saved/server/wit-type.dx shapes/src/server/wit-type.dx
}
cp shapes/wit/lib.wit saved.wit
sed 's/^  record/    record/' saved.wit >|shapes/wit/lib.wit
stale --write-adapters server/wasm
cp saved.wit shapes/wit/lib.wit
sed 's/(y i64\/T)/(y i32\/T)/' saved/server/wasm.dx >|shapes/src/server/wasm.dx
stale --check-adapters server/wasm
stale --type-declarations

# Report the changed field once and reject the earlier component even though the function still names the same box.
"$dx" deps --json --wit --target geometry --api shapes >before.json
geometry --write-contract
geometry --compare-api before.json | cmp - <(printf '%s\n' \
  '(wit-api-changes' \
  '  (export "example:shapes/bounds@1.0.0" changed' \
  '    (type "point"' \
  '      (before "record point { x: s32, y: s64 }")' \
  '      (after "record point { x: s32, y: s32 }"))))')
status=0
geometry --check-component first.wasm >|output 2>|error || status=$?
test "$status" = 1
test ! -s output
grep -Fq 'does not satisfy WIT world example:shapes/layout@1.0.0' error
cp saved.wit shapes/wit/lib.wit

# A different implementation and a WIT-first replacement each get independent record declarations.
geometry --write-adapters server/other
grep -Fq '(export/struct record--point ' shapes/src/server/wit-type.dx
cp shapes/src/server/wit-type.dx plain.dx
cp shared/lib.wit shapes/wit/
geometry --export-stubs >|shapes/src/server/wasm.dx
grep -Fxq '; Moves both corners along the horizontal axis.' shapes/src/server/wasm.dx
geometry --write-adapters server/wasm
cmp plain.dx shapes/src/server/wit-type.dx
(cd shapes; "$dx" check --target geometry)

# The relay exports a record whose named child comes from a provider with a private function.
(
  mkdir "$work/relay"
  cd "$work/relay"
  cat > api.wit <<'WIT'
package example:relay@1.0.0;
interface base {
  record axis { x: u32 }
  record point { at: axis }
}
interface types {
  use base.{point};
  record box { corner: point }
  record unused { y: u32 }
  secret: func();
}
interface inner { use types.{box}; get: func(v: box) -> box; }
interface outer { use types.{box}; go: func(v: box) -> box; }
world provider { export base; export types; export inner; }
world relay { import inner; export outer; }
WIT
  cat > provider.wat <<'WAT'
(module
  (func (export "example:relay/types@1.0.0#secret") unreachable)
  (func (export "example:relay/inner@1.0.0#get") (param i32) (result i32)
    local.get 0 i32.const 1 i32.add))
WAT
  cat > relay.wat <<'WAT'
(module
  (import "example:relay/inner@1.0.0" "get" (func $get (param i32) (result i32)))
  (func (export "example:relay/outer@1.0.0#go") (param i32) (result i32)
    local.get 0 call $get))
WAT
  for side in provider relay; do
    wasm-tools component embed api.wit --world "$side" "$side.wat" -o "$side.core.wasm"
    wasm-tools component new "$side.core.wasm" -o "$side.wasm"
  done
  "$dx" compose relay.wasm --with provider.wasm -o linked.wasm
  wasm-tools component wit linked.wasm >linked.wit
  wasm-tools component wit linked.wit >/dev/null
  grep -Fq 'use types.{box};' linked.wit
  grep -Fq 'record axis {' linked.wit
  test "$(grep -c 'record point {' linked.wit)" = 1
  if grep -Eq 'unused|secret|import |interface inner' linked.wit; then exit 1; fi
  wasmtime run -W "$features" --invoke 'go({corner: {at: {x: 41}}})' linked.wasm | cmp - <(printf '{corner: {at: {x: 42}}}\n')
)
