#!/usr/bin/env bash
# Checks the label component, native host and raw canonical ABI calls.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx label XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
cd "$repo"
source tests/commands/binary.sh
guest=$work/label.wasm
features=gc=y,tail-call=y,function-references=y
(cd tests/fixtures/component/label && "$repo/dx" build --workspace "$repo" --target label -o "$guest")
invoke() {
  wasmtime run -W "$features" --invoke "$1" "$guest" | cmp - <(printf '%s\n' "$2")
}
invoke 'measure("a🙂b")' 3
invoke 'starts-with("a🙂b", "a🙂")' true
invoke 'starts-with("a🙂", "a🙂b")' false
invoke 'initial("🙂ab")' '"🙂"'
invoke 'initial("")' '""'
invoke 'inspect([65, 255])' 'err(1)'
invoke 'inspect([65, 195, 169])' 'ok(2)'
if [[ ${1-} == --native ]]; then
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  # The host checks calls through assert even when an optimizing compiler defines NDEBUG.
  "${CC:-cc}" -O2 -UNDEBUG -Wall -Wextra -Werror "-I$sdk/include" tests/component-string.c \
    "-L$sdk/lib" -lwasmtime "-Wl,-rpath,$sdk/lib" -o "$work/host"
  if ! "$work/host" <"$guest" 2>"$work/errors" ||
    [[ $(grep -c 'wasm trap: .*unreachable' "$work/errors") != 2 ]]; then
    cat "$work/errors" >&2
    exit 1
  fi
fi

# Embed the exact module produced by the compiler in each independent WAST case.
./dx build --module tests/fixtures/component/label/label.dx -o "$work/core.wasm"
fixture=tests/fixtures/label
{
  binary_module "$work/core" '$label'
  cat "$fixture/page.wast"
} | ./dx run "$fixture/check.dx" >"$work/check.wast"
# An empty or truncated WAST script can still pass.
[[ $(grep -Fc '(invoke $label ' "$work/check.wast") == 815 ]] || false
[[ $(grep -Fc '(assert_trap ' "$work/check.wast") == 116 ]] || false
wasmtime wast -W "$features" "$work/check.wast"
