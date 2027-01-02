#!/usr/bin/env bash
# Checks the dX effect contract and the native guest boundary independently.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx extension XXXXXX")
source "$repo/tests/stdio-session.sh"
cd "$repo"
DX_COMPILER=missing ./dx example extension "$work/edit project"
for source in extension.dx extension.test.dx extension-host.c; do
  cmp "examples/$source" "$work/edit project/$source"
done
cd "$work"
"$repo/dx" effects 'edit project/extension.dx' transform | cmp - <(printf '(effects)\n')
"$repo/dx" test 'edit project/extension.test.dx'
"$repo/dx" build --module 'edit project/extension.dx' -o edit.wasm

cat > access.dx <<'DX'
(memory buffer 1 1)
(export "memory" (memory buffer))
(import/fn close "wasi_snapshot_preview1" "fd_close" [i32/T] i32/T)
(export/fn transform [(length i32/T)] i32/T :effects [] (close length))
DX
status=0
"$repo/dx" build --module access.dx -o denied.wasm >out 2>err || status=$?
[[ $status == 1 && ! -s out && ! -e denied.wasm ]] || false
grep -Fq 'cannot verify :effects []: transform -> close -> wasi_snapshot_preview1.fd_close' err
[[ ${1-} == --native ]] || exit 0

sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
compile_host() {
  "${CC:-cc}" -O2 -pthread -Wall -Wextra -Werror "-I$sdk/include" "$1" \
    "-L$sdk/lib" -lwasmtime "-Wl,-rpath,$sdk/lib" -o "$2"
}
compile_host 'edit project/extension-host.c' host
if [[ $OSTYPE == darwin* ]]; then
  runner=(perl -e 'alarm 10; exec { $ARGV[0] } @ARGV; exit 125' ./host)
else
  runner=(timeout 10 ./host)
fi

status=0
"${runner[@]}" --stdio </dev/null >|out 2>|err || status=$?
[[ $status == 1 && ! -s out ]] || false
printf 'Usage: extension-host [--stdio] FILE.wasm\n' | cmp - err

# Compare each independent run with a session that has no EOF between documents.
: >requests
: >responses
number=0
document() {
  local status=0 size
  number=$((number + 1))
  size=$(wc -c <input)
  printf '%d\n' "$size" >>requests
  cat input >>requests
  "${runner[@]}" edit.wasm <input >|out 2>|err || status=$?
  if (( $# )); then
    [[ $status == 1 && ! -s out ]] || false
    printf '%s\n' "$1" | cmp - err
    printf '%d error %s\n' "$number" "$1" >>responses
  else
    [[ $status == 0 && ! -s err ]] || false
    cmp expected out
    printf '%d ok %d\n' "$number" "$(wc -c <out)" >>responses
    cat out >>responses
  fi
}
: >input
: >expected
document
printf '🙂->a\0->β' >|input
printf '🙂→a\0→β' >|expected
document
# Exercise the boundary scalars of the one, two, three and four byte encodings.
printf '\177\302\200\337\277\340\240\200\355\237\277\356\200\200\357\277\275\357\277\277\360\220\200\200\364\217\277\277' >|input
cp input expected
document
dd if=/dev/zero bs=65536 count=1 2>/dev/null | tr '\000' x >|input
cp input expected
document
printf x >>input
document 'Invalid input length'
# Construct an exact page of output and then overflow it by expanding more arrows.
awk 'BEGIN {for (i=0; i<21845; i++) printf "->"; printf "!"}' >|input
awk 'BEGIN {for (i=0; i<21845; i++) printf "→"; printf "!"}' >|expected
document
awk 'BEGIN {for (i=0; i<32768; i++) printf "->"}' >|input
document 'Invalid output length'
for invalid in '\377' '\360\220' '\300\200' '\340\237\277' '\355\240\200' '\360\217\277\277' \
  '\364\220\200\200' 'A\364\220\200\200B' '\200' '\302A' '\340\240A' '\360\220\200A'; do
  printf "$invalid" >|input
  document 'Invalid UTF-8 input'
done
printf 'a\n->\nb\n' >|input
printf 'a\n→\nb\n' >|expected
document
"${runner[@]}" --stdio edit.wasm <requests >|out 2>|err
[[ ! -s err ]] || false
cmp responses out

# Read a reply before closing stdin and split a UTF-8 scalar across writes.
start_timed_session 10 ./host --stdio edit.wasm
printf '0\n' >&3
expect_line '1 ok 0'
printf '5\n\316' >&3
printf '\262->\n' >&3
expect_line '2 ok 6'
expect_line 'β→'
stop_session

# An invalid frame ends the session without treating any remaining data as a new request.
broken() {
  local status=0
  printf "0\n$1" | "${runner[@]}" --stdio edit.wasm >|out 2>|err || status=$?
  [[ $status == 1 ]] || false
  printf '1 ok 0\n' | cmp - out
  printf 'Document 2: %s\n' "$2" | cmp - err
}
for header in '1' '\n' '-1\n' '1\r\n' '3\0\n' '00000000\n' '1048577\n' '4294967296\n'; do
  broken "$header" 'invalid frame length'
done
broken '3\nab' 'incomplete frame'

# A malformed interface must fail even with input available and a trapping start function.
reject() {
  local status=0
  "${runner[@]}" fixture.wasm </dev/null >|out 2>|err || status=$?
  [[ $status == 1 && ! -s out ]] || false
  printf '%s\n' "$1" | cmp - err
  if [[ ${2-} == before-input ]]; then
    exec 7<requests
    status=0
    "${runner[@]}" --stdio fixture.wasm <&7 >|out 2>|err || status=$?
    [[ $status == 1 && ! -s out ]] || false
    printf '%s\n' "$1" | cmp - err
    cmp - requests <&7
    exec 7<&-
  fi
}

# Remove the annotation and let the host independently reject the retained import.
sed 's/ :effects \[\]//' access.dx >external.dx
"$repo/dx" build --module external.dx -o fixture.wasm
reject 'Extension imports denied' before-input
memory='(memory (export "memory") 1 1)'
signature='(param i32) (result i32)'
trap_start='(func $init unreachable) (start $init)'
fixture() {
  printf '(module %s (func (export "transform") %s %s) %s)' \
    "${2-$memory}" "${3-$signature}" "$1" "${4-}" | wasm-tools parse -o fixture.wasm
}
fixture 'i32.const 0' "(import \"env\" \"read\" (func)) $memory" "$signature" "$trap_start"
reject 'Extension imports denied' before-input
fixture 'i32.const 0' "(import \"wasi_snapshot_preview1\" \"sock_shutdown\" (func (param i32 i32) (result i32))) $memory"
reject 'Extension imports denied' before-input
fixture 'i32.const 0' '(import "env" "shared" (memory 1 1)) (export "memory" (memory 0))'
reject 'Extension imports denied' before-input
for type in externref i64; do
  fixture 'i32.const 0' "$memory" "(param $type) (result i32)" "$trap_start"
  reject 'Expected transform(i32) -> i32' before-input
done
fixture 'i64.const 0' "$memory" '(param i32) (result i64)'
reject 'Expected transform(i32) -> i32' before-input
fixture 'i32.const 0' '(memory (export "memory") 1 2)'
reject 'Expected one fixed memory page' before-input
fixture 'i32.const 0' "$memory" "$signature" '(func (export "extra"))'
reject 'Unexpected extension export' before-input
for length in -1 65537 2147483647; do
  fixture "i32.const $length"
  reject 'Invalid output length'
done
fixture 'i32.const 0 i32.const 255 i32.store8 i32.const 1'
reject 'Invalid UTF-8 output'
fixture 'i32.const 1 i32.const 0x808090f4 i32.store i32.const 6'
reject 'Invalid UTF-8 output'
fixture unreachable
reject 'Extension trapped'
fixture '(loop br 0) unreachable'
reject 'Extension exhausted fuel'
fixture 'i32.const 0' "$memory" "$signature" '(func $init (loop br 0)) (start $init)'
reject 'Extension exhausted fuel'

# Distinguish a fresh store from a previously successful or trapped guest.
wasm-tools parse "$repo/tests/fixtures/extension-state.wat" -o state.wasm
printf '1\nA1\nB1\n!1\nC1\n?1\nD1\n*1\nE1\n#1\nF' |
  "${runner[@]}" --stdio state.wasm >|out 2>|err
{
  printf '1 ok 1\nA2 ok 1\nB3 error Extension trapped\n4 ok 1\nC'
  printf '5 error Invalid output length\n6 ok 1\nD7 error Extension exhausted fuel\n8 ok 1\nE'
  printf '9 error Invalid UTF-8 output\n10 ok 1\nF'
} | cmp - out
[[ ! -s err ]] || false

# One 20 MB allocation exceeds the GC budget even though the I/O page fits.
fixture '(if (i32.eq (i32.load8_u (i32.const 0)) (i32.const 33))
    (then (drop (array.new_default $numbers (i32.const 5000000)))))
  (i32.const 1)' '(type $numbers (array (mut i32))) (memory (export "memory") 1 1)'
printf '1\na1\n!1\nb' | "${runner[@]}" --stdio fixture.wasm >|out 2>|err
printf '1 ok 1\na2 error Extension runtime error\n3 ok 1\nb' | cmp - out
[[ ! -s err ]] || false

# Interrupt the second instantiation and the fourth transform at deterministic boundaries.
compile_host "$repo/tests/fixtures/extension-interrupt.c" interrupt
runner[${#runner[@]}-1]=./interrupt
printf '1\na1\nb1\nc1\n*1\nd' | "${runner[@]}" --stdio state.wasm >|out 2>|err
printf '1 ok 1\na2 error Extension cancelled\n3 ok 1\nc4 error Extension cancelled\n5 ok 1\nd' | cmp - out
[[ ! -s err ]] || false
fixture 'i32.const 0' "$memory" "$signature" "$trap_start"
printf '0\n0\n0\n' | "${runner[@]}" --stdio fixture.wasm >|out 2>|err
printf '1 error Extension trapped\n2 error Extension cancelled\n3 error Extension trapped\n' | cmp - out
[[ ! -s err ]] || false
