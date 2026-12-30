#!/usr/bin/env bash
# Exchanges a service choice and three errors through a record and a result.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
if [[ ${2-} == --wit-c ]]; then
  wit_c=$(cd -P -- "${3:?Expected the wit-c package directory}" && pwd)
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx choices XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
"$dx" example shipping demo
cd demo

carrier() {
  "$dx" deps --wit --target carrier "$@" shipping
}
client() {
  "$dx" deps --workspace . --wit --target report "$@" checkout
}

carrier --check-contract
carrier --check-adapters wasm
carrier --type-declarations | cmp - shipping/wit-type.dx
carrier --export shared --docs
grep -Fxq '  /// Chooses how the parcel will arrive.' shared/lib.wit
grep -Fxq '  enum service { ground, priority, pickup }' shared/lib.wit
grep -Fxq '  variant problem { empty, count(s32), price(s64) }' shared/lib.wit
(cd shipping; "$dx" build --target carrier -o ../local.wasm)
wasm-tools component embed --world carrier shared shipping/other.wat -o other-core.wasm
wasm-tools component new other-core.wasm -o other.wasm

client --check-adapters report
(cd checkout; "$dx" build --workspace .. --target report -o ../client.wasm)
client --check-component client.wasm
cp client.wasm saved.wasm
for provider in local other; do
  carrier --check-component "$provider.wasm"
  "$dx" compose client.wasm --with "$provider.wasm" -o "$provider-linked.wasm"
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'exercise()' "$provider-linked.wasm" |
    cmp - <(printf 'true\n')
  wasmtime run -W gc=y,function-references=y,tail-call=y "$provider-linked.wasm"
done

# Build the C host only when the caller supplies the binding generator and the native SDK.
if [[ ${2-} == --wit-c ]]; then
  native=$wit_c/native
  sdk=${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C SDK directory}
  wasm-tools component wit shared --json |
    "$dx" run "$wit_c/main.dx" example:shipping/rate@1.0.0 bill >rate.h
  "${CC:-cc}" -std=c11 -Wall -Wextra -Werror -I. -I"$native" -isystem "$sdk/include" \
    shipping/native/provider.c "$native/wit-command.c" "$native/wit.c" \
    -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o host
  ./host client.wasm
  cmp saved.wasm client.wasm
fi

# A different declaration order changes the wire values even though the core signature stays the same.
"$dx" deps --json --wit --target carrier --api shipping >original.json
cp -R shipping changed
sed 's/(case-ground) (case-priority)/(case-priority) (case-ground)/' shipping/wasm.dx >|changed/wasm.dx
if "$dx" deps --wit --target carrier --check-contract changed 2>error; then exit 1; fi
grep -Fq 'Outdated WIT contract' error
"$dx" deps --wit --target carrier --write-contract changed
"$dx" deps --wit --target carrier --compare-api original.json changed >report
grep -Fq '(before "enum service { ground, priority, pickup }")' report
grep -Fq '(after "enum service { priority, ground, pickup }")' report
"$dx" deps --wit --target carrier --write-adapters wasm changed
(cd changed; "$dx" build --target carrier -o ../reordered.wasm)
if carrier --check-component reordered.wasm 2>mismatch; then exit 1; fi
grep -Fq 'does not satisfy WIT world' mismatch
if "$dx" compose client.wasm --with reordered.wasm -o wrong.wasm 2>failure; then exit 1; fi
grep -Fq 'example:shipping/rate' failure
test ! -e wrong.wasm
cmp saved.wasm client.wasm

# The documentation example has two named choices and no record to trigger type sharing.
mkdir selection
cp shipping/lib.dx selection/lib.dx
sed -n '/^### Generating enums and variants$/,/^## /p' "$repo/docs/spec/components.md" >section
sed -n '/^```dx$/,/^```$/ { /^```/!p; }' section >selection/wasm.dx
sed -n '/^```wit$/,/^```$/ { /^```/!p; }' section >selection.wit
"$dx" deps --wit --target carrier --write-contract selection
sed -n '/^interface rate {/,/^}/p' selection/wit/lib.wit | cmp - selection.wit
"$dx" deps --wit --target carrier --write-adapters wasm selection
(cd selection; "$dx" build --target carrier -o ../selection.wasm)
check_selection() {
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "select($1)" selection.wasm |
    cmp - <(printf '%s\n' "$2")
}
check_selection 0 'err(empty)'
check_selection 100 'ok(pickup)'
check_selection 101 'err(count(101))'
