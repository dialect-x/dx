#!/usr/bin/env bash
# Checks search cache reuse, invalidation and concurrent publication.
set -euo pipefail
source "$(dirname -- "$0")/replace-fixture.sh"
source "$(dirname -- "$0")/tool-checkout.sh"
export DX_COMPILER="$compiler"
search=(search needle tree)
expected=$'tree/file:1:needle\n'
cache=_build/dx-run-v1

# Recreate direct children as writable files even when the originals are links.
edit() {
  local path=$1 before=$2 after=$3 wanted=$4 original changed
  original=$(cat "$repo/$path"; printf .)
  original=${original%.}
  replace_fixture changed "$original" "$before" "$after"
  rm -f "$path"
  printf %s "$changed" >"$path"
  invoke 0 "$wanted" "${search[@]}"
  printf %s "$original" >"$path"
  invoke 0 "$expected" "${search[@]}"
}

invoke 0 "$expected" "${search[@]}"
edit tools/search.dx 'start start 1 0' 'start start 2 0' $'tree/file:2:needle\n'
edit tools/repository-path.dx '"_build"' '"_other"' $'tree/_build:1:needle\n'"$expected"
prefix=$("$work/dx" select --forms '(form export/fn starts-with)' std/text.dx)
edit std/text.dx "$prefix" '(export/fn starts-with [(s text/T) (p text/T)] bool/T false)' $'tree/.hidden:1:needle\n'"$expected"
invoke 0 "$expected" "${search[@]}"

RUNTIME=$(type -P wasmtime)
export RUNTIME
cat >bin/wasmtime <<'EOF'
#!/bin/sh
case " $* " in
  *" needle directory tree ") exec "$RUNTIME" "$@" ;;
  *) echo "compiler invoked" >&2; exit 1 ;;
esac
EOF
chmod +x bin/wasmtime
warm=$PATH
if "$verified"; then warm="$work/bin:$PATH"; fi
printf 'another needle' >tree/file
PATH="$warm" invoke 0 $'tree/file:1:another needle\n' "${search[@]}"
printf needle >tree/file
invoke 0 "$expected" "${search[@]}"
printf 'different compiler' >other.wasm
PATH="$work/bin:$PATH" DX_COMPILER="$work/other.wasm" invoke 2 '' "${search[@]}"
grep -Fq 'compiler invoked' err

# A hint miss must leave the canonical proof usable without Node.
cp "$compiler" lib/dx.wasm
if [[ $(uname -s) == Linux ]] && type -P sha256sum >/dev/null; then
  (
    unset DX_COMPILER
    probe=(search needle tree/file)
    invoke 0 "$expected" "${probe[@]}"
    hint=$cache/search.dx.key
    grep -Eq '^[0-9a-f]{64} ' "$hint"
    cp "$hint" saved
    if ! "$verified"; then block_node; fi
    invoke 0 "$expected" "${probe[@]}"
    session=$'{"ok":true,"matches":["tree/file:1:needle"]}\n{"ok":true,"matches":[]}\n'
    printf 'needle\nmissing\n' | invoke 0 "$session" search --stdio tree -- file
    { printf '%064d' 0; tail -c +65 saved; } >"$hint"
    invoke 0 "$expected" "${probe[@]}"
    # An uppercase key names a different file even with nocasematch enabled.
    { head -c 64 saved | tr a-f A-F; tail -c +65 saved; } >"$hint"
    bash -O nocasematch "$work/dx" "${probe[@]}" >out
    printf %s "$expected" | cmp - out
    [[ ! -e node-called ]] || false
  )
fi

rm -rf _build
pids=()
for i in 1 2 3; do
  "$work/dx" "${search[@]}" >"launch-$i" &
  pids+=("$!")
done
failed=0
for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
[[ $failed == 0 && ! -e node-called ]] || false
for i in 1 2 3; do printf %s "$expected" | cmp - "launch-$i"; done
if "$verified"; then
  files=("$cache"/*.wasm)
  [[ ${#files[@]} == 1 && -f ${files[0]} ]] || false
  printf broken >"${files[0]}"
  invoke 0 "$expected" "${search[@]}"
fi
