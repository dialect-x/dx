#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
dx="$repo/dx"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-capabilities.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
wasi=wasi:random/random@0.2.0
ffi=sqlite3:sqlite3_libversion_number
grants=(--allow-wasi "$wasi" --allow-ffi "$ffi")
expect() {
  local want=$1 status=0
  shift
  LD_DEBUG=libs "$dx" "$@" >out 2>err || status=$?
  if [[ $status != "$want" ]]; then
    echo "dx $* exited $status, expected $want" >&2
    cat out >&2
    tail -60 err >&2
    exit 1
  fi
}
no_sqlite() {
  if grep -F 'calling init:' err | grep -F 'libsqlite3.so'; then
    echo 'SQLite loaded before authorization' >&2
    exit 1
  fi
}
"$dx" build "$repo/tests/fixtures/cli/capability.dx" -o both.wasm
echo '(module (func (export "_start")))' | wasm-tools parse - -o pure.wasm
expect 0 inspect pure.wasm
DX_COMPILER="$work/missing.wasm" expect 0 run --allow-ffi sqlite3 pure.wasm
no_sqlite
DX_COMPILER="$work/missing.wasm" expect 0 run pure.wasm
expect 1 inspect both.wasm
grep -Fq "DENY $wasi get-random-u64" out
grep -Fq 'DENY ffi:sqlite3 sqlite3_libversion_number' out
expect 0 inspect "${grants[@]}" both.wasm
grep -Fq "GRANT $wasi get-random-u64" out
no_sqlite
expect 1 run --allow-ffi sqlite3 both.wasm
grep -Fq "DENY $wasi" err
no_sqlite
expect 1 run --allow-wasi="$wasi" both.wasm
grep -Fq 'DENY ffi:sqlite3' err
for flags in before after; do
  args=("${grants[@]}" --deny-ffi sqlite3)
  if [[ $flags == before ]]; then args=(--deny-ffi sqlite3 "${grants[@]}"); fi
  expect 1 run "${args[@]}" both.wasm
  grep -Fq 'explicit deny' err
  no_sqlite
done
expect 1 run --deny-wasi "$wasi" "${grants[@]}" both.wasm
no_sqlite
expect 2 run --allow-ffi '*' pure.wasm
expect 2 run --allow-wasi wasi:random/random@9.0.0 pure.wasm
expect 2 run --allow-ffi sqlite3:sqlite3_open pure.wasm
expect 2 run --allow-ffi /usr/lib/libsqlite3.so.0 pure.wasm
expect 2 run both.wasm --allow-ffi sqlite3
cat <<'WAT' | wasm-tools parse - -o bad.wasm
(module
  (import "ffi:sqlite3" "sqlite3_libversion_number" (func (result i64)))
  (func (export "_start")))
WAT
for mode in inspect run; do
  expect 1 "$mode" --allow-ffi sqlite3 bad.wasm
  grep -Fq 'sqlite3_libversion_number' err
  no_sqlite
done
clock=wasi:clocks/monotonic-clock@0.2.0
cat <<'WAT' | wasm-tools parse - -o bad-clock.wasm
(module
  (import "wasi:clocks/monotonic-clock@0.2.0" "now" (func (result i32)))
  (import "ffi:sqlite3" "sqlite3_libversion_number" (func (result i32)))
  (func (export "_start")))
WAT
for mode in inspect run; do
  expect 1 "$mode" --allow-wasi "$clock" --allow-ffi sqlite3 bad-clock.wasm
  grep -Fq "$clock" err
  no_sqlite
done
cat <<'WAT' | wasm-tools parse - -o startup.wasm
(module
  (import "ffi:sqlite3" "sqlite3_libversion_number" (func (result i32)))
  (func $init unreachable)
  (start $init)
  (func (export "_start")))
WAT
expect 0 inspect --allow-ffi sqlite3 startup.wasm
no_sqlite
expect 1 run startup.wasm
grep -Fq 'no grant' err
no_sqlite
cat <<'WAT' | wasm-tools parse - -o other.wasm
(module
  (import "ffi:sqlite3" "sqlite3_open" (func))
  (import "unknown" "line\0abreak" (func))
  (import "wasi_snapshot_preview1" "random_get" (func))
  (func (export "_start")))
WAT
expect 1 inspect --allow-wasi "$wasi" --allow-ffi sqlite3 other.wasm
grep -Fq 'DENY ffi:sqlite3 sqlite3_open' out
grep -Fq 'line\x0abreak' out
grep -Fq 'DENY wasi_snapshot_preview1 random_get' out
no_sqlite
expect 0 run "${grants[@]}" both.wasm
grep -F 'calling init:' err | grep -Fq 'libsqlite3.so'
