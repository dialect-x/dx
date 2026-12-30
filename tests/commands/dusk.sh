#!/usr/bin/env bash
# Compares two interchangeable pilots and checks the complete voyage before publishing a trace.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx dusk XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P -- "$work" && pwd)
cd "$repo"
./dx test --workspace . support/app/navigation support/app/dusk/waterfront.dx
./dx deps --workspace . --wit --target glide --check-contract --adapters support/app/dusk
./dx build --workspace . --module support/app/dusk/ferry.dx -o "$work/ferry.wasm"
./dx build --workspace . support/app/dusk/record.dx -o "$work/record.wasm"
./dx build --workspace . support/app/dusk/replay.dx -o "$work/replay.wasm"
for pilot in glide brake; do
  entry=adapter
  if [[ $pilot == brake ]]; then entry=brake; fi
  ./dx build --workspace . --module "support/app/dusk/$entry.dx" -o "$work/$pilot.wasm"
  (cd support/app/dusk && "$repo/dx" build --workspace "$repo" --target "$pilot" -o "$work/component-$pilot.wasm")
  ./dx deps --workspace . --wit --target glide --check-component "$work/component-$pilot.wasm" support/app/dusk
done

cd "$work"
features=gc=y,function-references=y,tail-call=y
run=(wasmtime run -W "$features,fuel=50000000,max-memory-size=4194304" --preload ferry=ferry.wasm)
record() { "${run[@]}" --preload "pilot=$1.wasm" record.wasm; }
replay() { "${run[@]}" replay.wasm; }
reject() {
  local message=$1 status=0
  shift
  "$@" >|out 2>|err || status=$?
  if [[ $status == 0 || -s out ]] || ! grep -Fq "$message" err; then
    cat out err >&2
    echo "Expected $message from $*" >&2
    exit 1
  fi
}

# The two pilots make different decisions on the same approach.
voyage() {
  local pilot=$1 helm=$2 ticks=$3 position=$4
  wasmtime run -W "$features" --invoke 'steer(1024,32,1472)' "component-$pilot.wasm" | cmp - <(echo "$helm")
  record "$pilot" >"$pilot.tape"
  [[ $(wc -c <"$pilot.tape") -eq $((ticks + 1)) ]]
  replay <"$pilot.tape" >"$pilot.trace"
  [[ $(wc -l <"$pilot.trace") -eq $((ticks + 1)) ]]
  head -n 1 "$pilot.trace" | cmp - <(echo '0 1024 0 0 0 3776 0')
  tail -n 1 "$pilot.trace" | cmp - <(echo "$ticks $position 0 5 0 0 1")
  printf '%s.\n' "$(<"$pilot.tape")" | reject "Rejected input at tick $ticks" replay
}
voyage glide 0 625 2944
voyage brake 1 629 3076

replay </dev/null | cmp - <(echo '0 1024 0 0 0 3776 0')
printf 'R.L' | replay >short
printf 'R.L\r\n' | replay | cmp - short
cat <<'TRACE' | cmp - short
0 1024 0 0 0 3776 0
1 1026 2 0 0 3776 0
2 1027 1 0 0 3776 0
3 1026 -1 0 0 3776 0
TRACE
printf 'R\0L' | reject 'Rejected input at tick 1' replay
printf 'L\nR' | reject 'Rejected input at tick 1' replay
printf '%01500d' 0 | tr 0 . >late.tape
printf '%s\r\n' "$(<late.tape)" | replay >late.trace
tail -n 1 late.trace | cmp - <(echo '1500 1024 0 0 0 3776 2')
printf '%s.' "$(<late.tape)" | reject 'at most 1500 ticks' replay
printf '%s...\n' "$(<late.tape)" | reject 'at most 1500 ticks' replay

# Fail on the second tick so a streamed first decision would leave partial output.
cat >invalid.wat <<'WAT'
(module
  (func (export "example:dusk/helm@1.0.0#steer") (param i32 i32 i32) (result i32)
    (select (i32.const 1) (i32.const -2) (i32.eq (local.get 0) (i32.const 1024)))))
WAT
wasm-tools parse invalid.wat -o invalid.wasm
reject 'Invalid helm -2 at tick 1' record invalid
cat >stuck.wat <<'WAT'
(module
  (func (export "example:dusk/helm@1.0.0#steer") (param i32 i32 i32) (result i32)
    (loop (br 0)) unreachable))
WAT
wasm-tools parse stuck.wat -o stuck.wasm
# Bound the test even if the run accidentally loses its fuel setting.
if [[ $OSTYPE == darwin* ]]; then
  run=(perl -e 'alarm 10; exec { $ARGV[0] } @ARGV; exit 125' "${run[@]}")
else
  run=(timeout 10 "${run[@]}")
fi
reject 'all fuel consumed' record stuck
