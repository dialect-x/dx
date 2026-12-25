#!/usr/bin/env bash
# Keeps a selector process alive across each sequence of source or data edits.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
DX_COMPILER=$compiler ./dx test tools/selector-cache.test.dx
work=$(mktemp -d "${TMPDIR:-/tmp}/dx selector.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
root=$PWD
work=$(cd "$work" && pwd -P)
./dx build --compiler "$compiler" tests/fixtures/select-session.dx -o "$work/expect.wasm"
cd "$work"
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm
cp "$root/tests/fixtures/select-session.txt" steps
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x $root/lib/write-host ]]; then
  "$root/dx" run --compiler "$compiler" --write-dir . --allow-run "$root/dx" \
    --env PATH --env HOME --env TMPDIR --env DX_CACHE_DIR \
    "$root/tests/fixtures/selector-child.dx" "$root/dx" "$compiler"
  exit
fi

# Keep the portable Wasmtime checks on hosts without the Linux command runner.
cd "$root"
source tests/commands/query-fixture.sh
cd "$work"
while IFS=$'\t' read -r op value query flag; do
  case $op in
    start)
      path=$query
      cp "$value" "$path"
      start_session "$query_dx" select --compiler "$compiler" --stdio "$path" ;;
    edit) cp "$value" "$path" ;;
    ask) ask matches "$value" "$query" ;;
    exact) ask_exact "$value" "$query" ;;
    preview|reject)
      cp "$path" snapshot
      if [[ $op == preview ]]; then
        check "$value" select --compiler "$compiler" --json "$query" "$path"
      else
        invoke 2 select --compiler "$compiler" ${flag:+"$flag"} "$query" "$path"
        printf '%s\n' "$value" | cmp - error
      fi
      cmp snapshot "$path" ;;
    stop) stop_session ;;
    *) exit 1 ;;
  esac
done <steps
