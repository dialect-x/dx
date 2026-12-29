#!/usr/bin/env bash
# Builds the two implementations from the guide and keeps the same client for both.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
dx=${1:-$repo/dx}
work=$(mktemp -d "${TMPDIR:-/tmp}/dx contract XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P -- "$work" && pwd)
features=gc=y,function-references=y,tail-call=y
mkdir "$work/limits" "$work/client"
cd "$work"
cp "$repo/tools/release-example.dx" .
"$dx" build release-example.dx -o example.wasm
example() {
  wasmtime run -W "$features,exceptions=y" "$work/example.wasm" "$1" "$2" <"$repo/docs/guide/library.md"
}
contract() {
  "$dx" deps --wit --target provider "$1" "$work/limits"
}
reject() {
  local expected=$1 status=0
  shift
  "$@" >|"$work/output" 2>|"$work/error" || status=$?
  if [[ $status != 1 || -s $work/output ]] || ! grep -Fq -- "$expected" "$work/error"; then
    cat "$work/output" "$work/error" >&2
    echo "Expected $expected from $*" >&2
    exit 1
  fi
}

# The library exposes the richer module before the adapter or its contract exists.
example dx 1 >limits/lib.dx
example dx 2 >limits/span.dx
"$dx" test limits/span.dx
cat >client/lib.dx <<'DX'
(library "client"
  (depend limits (path "../limits"))
  (target viewer (component "adapter.dx")
    (world "example:limits/viewer@1.0.0" (from limits))))
DX
cat >client/source.test.dx <<'DX'
(import limits/span)
(test "the source API can compare ranges"
  (let interval (new span/Range -3 6)
    (and
      (span/overlaps interval (new span/Range 5 8))
      (! (span/overlaps interval (new span/Range 6 8)))
      (! (span/overlaps interval (new span/Range 1 1))))))
DX
"$dx" test --workspace . client/source.test.dx
reject 'Expected a readable wasm.dx' contract --write-contract
example dx 3 >limits/wasm.dx
example wit 1 >expected.wit
contract --print-contract | cmp - expected.wit
reject 'Missing WIT contract' contract --check-contract
test ! -e limits/wit
contract --write-contract | cmp - <(printf '%s\n' "$work/limits/wit/lib.wit")
cmp expected.wit limits/wit/lib.wit
contract --check-contract

# Keep a handwritten world in the same package and check both implementation routes.
cat >limits/wit/viewer.wit <<'WIT'
world viewer {
  import bounds;
  export allowed: func(x: s32) -> bool;
}
WIT
cp limits/wit/viewer.wit viewer.wit
contract --write-contract | cmp - /dev/null
contract --check-contract
cmp viewer.wit limits/wit/viewer.wit
(
  cd limits
  "$dx" deps --wit --target provider --write-adapters wasm
  "$dx" deps --wit --target provider --check-adapters wasm
  "$dx" check --target provider
  "$dx" build --target provider -o ../limits.wasm
  example wat 1 >other.wat
  wasm-tools component embed --world provider wit other.wat -o other-core.wasm
  wasm-tools component new other-core.wasm -o ../other.wasm
)
wasm-tools component wit limits.wasm >public.wit
wasm-tools component wit other.wasm | cmp - public.wit
cat >client/logic.dx <<'DX'
(import incoming)
; Checks a fixed interval through the current implementation.
(fn root--allowed [(x i32/T)] bool/T
  (incoming/bounds--contains -3 6 x))
DX
(
  cd client
  "$dx" deps --workspace .. --wit --target viewer --write-adapters logic
  "$dx" build --workspace .. --target viewer -o ../client.wasm
)
cp client.wasm original.wasm
for implementation in limits other; do
  wasmtime run -W "$features" --invoke 'contains(-3,6,5)' "$implementation.wasm" | cmp - <(printf 'true\n')
  wasm-tools compose --no-imports -d "$implementation.wasm" client.wasm -o "$implementation-linked.wasm" 2>"$implementation.log" ||
    { cat "$implementation.log" >&2; exit 1; }
  for point in -4 -3 5 6; do
    if (( point >= -3 && point < 6 )); then expected=true; else expected=false; fi
    wasmtime run -W "$features" --invoke "allowed($point)" "$implementation-linked.wasm" | cmp - <(printf '%s\n' "$expected")
  done
done
cmp original.wasm client.wasm
# A different result type still uses an i32 core value but cannot satisfy the WIT import.
sed 's/ -> bool;/ -> s32;/' expected.wit >wrong.wit
wasm-tools component embed --world provider wrong.wit limits/other.wat -o wrong-core.wasm
wasm-tools component new wrong-core.wasm -o wrong.wasm
if wasm-tools compose --no-imports -d wrong.wasm client.wasm -o wrong-linked.wasm 2>wrong.log; then exit 1; fi
grep -Fq 'example:limits/bounds' wrong.log
test ! -e wrong-linked.wasm

# Separate contract drift, binding drift and errors in the function body.
cp limits/wasm.dx original.dx
printf '\n(fn/private (identity T) [(arg T)] T arg)\n' >>limits/wasm.dx
contract --check-contract
printf '\n(fn root--answer [] i32/T 42)\n' >>limits/wasm.dx
reject 'Outdated WIT contract' contract --check-contract
cmp expected.wit limits/wit/lib.wit
contract --write-contract
contract --check-contract
reject 'Outdated generated module' "$dx" deps --wit --target provider --check-adapters wasm limits
"$dx" deps --wit --target provider --write-adapters wasm limits
"$dx" deps --wit --target provider --check-adapters wasm limits
cp limits/wit/lib.wit saved.wit
printf '\n(fn root--bad [\n  (box span/Range)] unit/T ())\n' >>limits/wasm.dx
reject 'wasm.dx:' contract --write-contract
grep -Fq ':8: Unsupported WIT type' error
cmp saved.wit limits/wit/lib.wit
cp original.dx limits/wasm.dx
printf '\n(fn root--answer [] i32/T false)\n' >>limits/wasm.dx
contract --check-contract
(cd limits; reject 'wasm.dx:' "$dx" check --target provider)

# A malformed sibling or a handwritten destination must survive a failed update.
cp original.dx limits/wasm.dx
printf 'world broken {\n' >limits/wit/bad.wit
reject 'bad.wit' contract --write-contract
cmp saved.wit limits/wit/lib.wit
rm limits/wit/bad.wit

# Keep a concurrent edit made after the launcher staged the package.
mkdir bin
cat >bin/wasm-tools <<'SH'
#!/bin/sh
set -eu
if [ "$1 $2" = 'component wit' ] && [ ! -f "$EDITED" ]; then
  printf '\n// Concurrent edit.\n' >>"$DESTINATION"
  cp "$DESTINATION" "$EDITED"
fi
exec "$REAL_TOOL" "$@"
SH
chmod +x bin/wasm-tools
(
  export REAL_TOOL=$(type -P wasm-tools)
  export DESTINATION=$work/limits/wit/lib.wit EDITED=$work/edited.wit
  export PATH="$work/bin:$PATH"
  reject 'WIT destination changed' contract --write-contract
  cmp "$EDITED" "$DESTINATION"
)
cp saved.wit limits/wit/lib.wit
mv limits/wit/lib.wit previous.wit
printf 'package example:handwritten@1.0.0;\n' >limits/wit/lib.wit
cp limits/wit/lib.wit handwritten.wit
reject 'Refusing to replace' contract --write-contract
cmp handwritten.wit limits/wit/lib.wit
rm limits/wit/lib.wit
ln -s ../../previous.wit limits/wit/lib.wit
reject 'Expected a regular WIT file' contract --write-contract
test -L limits/wit/lib.wit
cmp saved.wit previous.wit
rm limits/wit/lib.wit
mv limits/wit elsewhere
ln -s ../elsewhere limits/wit
reject 'without symlinks' contract --write-contract
test ! -e elsewhere/lib.wit
cmp elsewhere/viewer.wit viewer.wit
rm limits/wit
mkdir limits/wit
contract --print-contract | cmp - expected.wit
reject 'Missing WIT contract' contract --check-contract
test ! -e limits/wit/lib.wit
contract --write-contract
cmp expected.wit limits/wit/lib.wit
rm limits/wasm.dx
ln -s ../original.dx limits/wasm.dx
reject 'Expected a readable wasm.dx' contract --write-contract
cmp original.dx limits/wasm.dx
cmp expected.wit limits/wit/lib.wit
reject 'own wit/ directory' "$dx" deps --workspace . --wit --target viewer --write-contract client

# Check keyword names and nested values through the component encoder.
mkdir typed
(
  cd typed
  cat >lib.dx <<'DX'
(library "typed"
  (target api (component "entry.dx") (world "example:type/use@1.0.0")))
DX
  cat >wasm.dx <<'DX'
(import std/array)
(import std/byte-array)
(import std/option)
(import std/pair)
(import std/result)
(fn root--lookup [(points (array/T (pair/T i32/T f32/T)))] (result/T (option/T bool/T) text/T)
  (variant _ Ok (variant _ Some (> (array/length points) 0))))
(fn root--copy [(bytes byte-array/T)] byte-array/T bytes)
(fn root--echo [(line text/T)] text/T line)
(fn root--clear [] unit/T :effects [] ())
(fn list--adjust [(world i64/T) (x f64/T)] f64/T x)
DX
  "$dx" deps --wit --target api --write-contract
  "$dx" deps --wit --target api --write-adapters wasm
  "$dx" build --target api -o typed.wasm
  check_value() {
    wasmtime run -W "$features" --invoke "$1" typed.wasm | cmp - <(printf '%s\n' "$2")
  }
  check_value 'lookup([(1,0.5)])' 'ok(some(true))'
  check_value 'lookup([])' 'ok(some(false))'
  check_value 'copy([0,1,255])' '[0, 1, 255]'
  check_value 'echo("hello 🌿")' '"hello 🌿"'
  check_value 'clear()' '()'
  check_value 'adjust(-5,1.25)' '1.25'
)
