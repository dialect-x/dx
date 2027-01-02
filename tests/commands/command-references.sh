#!/usr/bin/env bash
# Checks the imports left by command pruning and the adapters for a host procedure.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-command-references.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
source "$repo/tests/commands/binary.sh"
export DX_CACHE_DIR=$work/cache LC_ALL=C
fixture=$repo/tests/fixtures/reachability
features=gc=y,function-references=y,tail-call=y
build() {
  local name=$1
  shift
  "$repo/dx" build "$@" "$name.dx" -o "$name.raw"
  wasm-tools strip -d '^name$' "$name.raw" >"$name.wasm"
}
cp "$fixture"/*.dx .
cp "$fixture/numbers.json" .
build numbers
mv numbers.wasm before.wasm
mv numbers.raw before.raw
cp "$fixture/unused.json" numbers.json
build numbers
cmp before.wasm numbers.wasm

build procedure --module
{
  cat "$fixture/host.wast"
  binary_module procedure
  cat "$fixture/procedure.wast"
} >procedure.wast
wasmtime wast -W "$features" procedure.wast

for name in unlink remove-directory symlink hardlink; do
  args='"file"'
  if [[ $name == symlink || $name == hardlink ]]; then args='"target" "link"'; fi
  printf '(import std/cli)\n(fn main [] unit/T (match (cli/%s %s) ((Ok _) ()) (_ (trap))))\n' "$name" "$args" >"$name.dx"
  build "$name"
done
cat > range.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-file-range "input" (i64/from-i32 9) 3) ((Ok _) ()) (_ (trap))))
DX
for name in reader range metadata output check; do build "$name"; done
all=()
pure=()
for path in "$repo"/std/*.dx; do
  [[ $path != *.test.dx ]] || continue
  name=${path##*/}
  name=${name%.dx}
  all+=("$name")
  case $name in
    cli|clock|process|tcp|terminal) ;;
    *) pure+=("$name") ;;
  esac
done
for name in http jsonrpc websocket; do
  if [[ " ${pure[*]} " != *" $name "* ]]; then
    echo "Missing pure standard module $name" >&2
    exit 1
  fi
done
client() {
  local name index=0
  for name in "$@"; do
    printf '(import std/%s :as unused%d)\n' "$name" "$index"
    index=$((index + 1))
  done
  printf '(fn main [] unit/T ())\n'
}
client "${pure[@]}" >pure.dx
client "${all[@]}" >all.dx
build pure --module
build all --module
wasmtime run -W "$features" --dir . check.wasm

# Isolate a single offending module only if pruning the entire graph fails.
client >empty.dx
cp all.dx combined.dx
build empty
build combined
if ! cmp empty.wasm combined.wasm; then
  for name in "${all[@]}"; do
    client "$name" >"single-$name.dx"
    build "single-$name"
    cmp empty.wasm "single-$name.wasm"
  done
  exit 1
fi
