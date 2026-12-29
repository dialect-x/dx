#!/usr/bin/env bash
# Checks both public replies and the number of evaluations in a resident compiler.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx session 🙂-XXXXXXXX")
source "$repo/tests/stdio-session.sh"
tools=$repo/tools
source "$tools/scalar-exchange.sh"
cd -P "$work"
export DX_CACHE_DIR=$PWD/cache
entry='value "α".dx'
cp "$repo/tests/fixtures/compile-values/values.dx" "$entry"
features=gc=y,function-references=y,tail-call=y,exceptions=y
"$repo/dx" build --module "$entry" -o expected.wasm
printf '%s' '(export/fn answer [] i32/T 6765)' | "$repo/dx" build --module - >literal.wasm
compiler=(--dir . --dir "$repo/std::std" "$DX_COMPILER" --std-preopen --entry "$entry")
start_timed_session 30 wasmtime run -W "$features" --env DX_SCALAR_HOST=binary "${compiler[@]}" session

# Finish all private frames before sending another public command.
ask() {
  local line snapshot= seen= count=0
  printf '%s\n' "$1" >&3
  while IFS= read -r line <&4; do
    case $line in
      'DXSCALAR2 '*) scalar_reply "$line" <&4 >&3 ;;
      *)
        if (( count != $2 )); then
          echo "$3 expected $2 evaluations for $1, got $count" >&2
          exit 1
        fi
        printf '%s\n' "$line" >"$3"
        return 0 ;;
    esac
  done
  echo "Missing reply to $1" >&2
  return 1
}
module_reply() {
  local encoded
  encoded=$(base64 <"$1" | tr -d '\n')
  printf '{"ok":true,"wasm":"%s","sources":["value \\"α\\".dx"]}\n' "$encoded"
}
printf '%s\n' '{"ok":true}' >ok
ask module 3 first
module_reply expected.wasm | cmp - first
ask check 0 checked
cmp ok checked
ask module 0 second
cmp first second

printf '%s\n' '(export/fn answer [] i32/T (compile (i32/div 1 0)))' >|"$entry"
ask module 1 trapped
printf '%s\n' '{"ok":false,"diagnostic":"value \"α\".dx:1:29: compile-time expression trapped"}' | cmp - trapped
ask check 0 again
cmp ok again
printf '%s\n' '(test "call 42" (= (answer) 42))' '(test "other" true)' >>"$entry"
wasmtime run -W "$features" "${compiler[@]}" test-list >listing
ask test-list 0 before
sed 's/^{/{"ok":true,/' listing | cmp - before
ask tests 1 full
ask 'tests --filter "call 42"' 1 selected
cmp trapped full
cmp full selected
ask test-list 0 after
cmp before after
ask check 0 live
cmp ok live
cp "$repo/tests/fixtures/compile-values/fib.dx" "$entry"
ask module 1 recovered
module_reply literal.wasm | cmp - recovered

# Exercise all 128 UTF-16 units in one reply, including repeated rows in the hex dump.
printf -v letters 'λ%.0s' {1..124}
label="a${letters}🦎z"
printf '(export/fn answer [] text/T "%s")\n' "$label" | "$repo/dx" build --module - >text.wasm
printf '(export/fn answer [] text/T (compile (if true "%s" "")))\n' "$label" >|"$entry"
ask module 1 text
module_reply text.wasm | cmp - text
ask module 0 repeated
cmp text repeated
stop_session
