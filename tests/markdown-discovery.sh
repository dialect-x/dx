#!/usr/bin/env bash
# Checks the same directory and explicit input selection in a checkout or bundle.
set -euCo pipefail
unset CDPATH
root=$(cd -- "${1:-$(dirname -- "$0")/..}" && pwd)
if (( $# )); then unset DX_COMPILER; fi
source "$(dirname -- "$0")/../tools/scratch.sh"
work=$(scratch_directory markdown-discovery)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
dx=$root/dx
mkdir -p 'guide tree'/{nested,.private,node_modules,_build,empty}
cd 'guide tree'
printf '%s\n' '(test "suite" true)' > one.test.dx
printf '%s\n' '~~~dx' '(test "intro" true)' '~~~' > first.md
printf '%s\n' '~~~dx' '(test "second" true)' '~~~' > nested/page.Md
printf '%s\n' 'Prose only.' > nested/note.md
for path in .hidden.md .private/fail.md node_modules/fail.md _build/fail.md; do
  printf '%s\n' '~~~dx' '(test "hidden" false)' '~~~' > "$path"
done
ln -s nested/page.Md link.md
ln -s nested other
"$dx" test --list . > suites
printf '%s\n' 'one.test.dx:1:15 suite' | cmp - suites
"$dx" test --markdown --list > implicit
"$dx" test --list --markdown . nested > explicit
cmp implicit explicit
printf '%s\n' 'first.md:2:15 intro' 'nested/page.Md:2:16 second' | cmp - explicit
"$dx" test --markdown --list . ./first.md one.test.dx > mixed
printf '%s\n' './first.md:2:15 intro' 'nested/page.Md:2:16 second' 'one.test.dx:1:15 suite' | cmp - mixed
"$dx" test --markdown --filter second . > filtered
grep -Fxq '1 passed, 0 failed, 0 file errors' filtered
"$dx" test --markdown . nested one.test.dx > run
grep -Fxq '3 passed, 0 failed, 0 file errors' run
for mode in run list; do
  args=(--markdown)
  if [[ $mode == list ]]; then args+=(--list); fi
  status=0
  "$dx" test "${args[@]}" empty >| out 2>| err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf 'No tests found\n' | cmp - err
done

# More directory grants than descriptors must still give one ordered selection.
(
  limit=$(ulimit -n)
  if [[ $limit == unlimited ]] || (( limit > 96 )); then ulimit -Sn 96; fi
  many=()
  for ((i=0; i<100; i++)); do many+=(empty); done
  "$dx" test --list --markdown . "${many[@]}" one.test.dx nested ./first.md > batched
  cmp mixed batched
  "$dx" test --list one.test.dx "${many[@]}" . > batched-suites
  cmp suites batched-suites
  status=0
  "$dx" test --filter 'not "here"' "${many[@]}" > no-suites 2> no-suites-error || status=$?
  [[ $status == 1 && ! -s no-suites ]] || exit 1
  printf '%s\n' 'No tests match "not \"here\""' | cmp - no-suites-error

  # The runtime receives a relative host path and the report keeps the supplied spelling.
  unusual=$'trail\n'
  mkdir -- -pages trail "$unusual"
  cp -- nested/page.Md -pages/intro.md
  cp -- one.test.dx -pages/one.test.dx
  cp -- first.md "$unusual/intro.md"
  "$dx" test --list -- -pages > dash-suites
  printf '%s\n' '-pages/one.test.dx:1:15 suite' | cmp - dash-suites
  "$dx" test --markdown --list -- "$unusual" "${many[@]}" -pages > dash-pages
  printf '%s\n' "$unusual/intro.md:2:15 intro" '-pages/intro.md:2:16 second' | cmp - dash-pages

  # The list contains literal paths even when one could be an option.
  printf '%s\0' "$unusual" "${many[@]}" -pages > 'test selection'
  "$dx" test --markdown --list --files0-from 'test selection' > saved-pages
  cmp dash-pages saved-pages
  printf '%s\0' first.md nested one.test.dx ./first.md |
    "$dx" test --list --markdown --files0-from - > piped
  cmp mixed piped
  printf '%s\0' one.test.dx ./one.test.dx |
    "$dx" test --workspace . --files0-from - > selected
  grep -Fxq '1 passed, 0 failed, 0 file errors' selected
)

# A bad final record must never run a valid prefix or implicitly select the working directory.
reject_selection() {
  local status=0 expected=$1
  shift
  "$dx" test "$@" >| out 2>| err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  printf '%s\n' "$expected" | cmp - err
}
reject_selection 'No tests found' --files0-from - </dev/null
reject_selection 'No tests found' --as-module --files0-from - </dev/null
reject_selection 'Expected a regular test path list: nested' --files0-from nested
printf 'one.test.dx\0\0' | reject_selection 'Empty test path in --files0-from input.' --files0-from -
printf 'one.test.dx\0nested' > partial
reject_selection 'Expected a NUL byte after the last test path.' --files0-from partial
reject_mixed_selection() {
  local status=0
  "$dx" test --files0-from partial "$@" >| out 2>| err || status=$?
  [[ $status == 2 && ! -s out ]] && grep -q '^Usage: dx test ' err || exit 1
}
reject_mixed_selection one.test.dx
reject_mixed_selection -
reject_mixed_selection --stdin-file one.test.dx
reject_mixed_selection --stdin-import subject.dx one.test.dx
reject_mixed_selection --files0-from partial
reject_mixed_selection --stdio one.test.dx

# Guide extraction also finds examples without a named test.
if (( ! $# )); then
  printf '%s\r\n' '🙂' '~~~dx' '(skip)' '~~~' '~~~text' 'match' '~~~' '~~~dx' \
    '(match "🙂")' '~~~' '~~~dx' '(match)' > 'nested/with space.MD'
  "$dx" build "$root/tools/guide-example.dx" -o guide.wasm
  wasmtime run --dir .::. guide.wasm match > examples
  printf '%s\n' '{"path":"nested/with space.MD","index":2,"line":8,"source":"(match \"🙂\")\r\n"}' | cmp - examples
fi

# Two filters share each numbered cache slot in the installed command.
if (( $# )); then
  export DX_CACHE_DIR="$work/filtered" TRACE="$work/trace"
  export RUNTIME
  RUNTIME=$(type -P wasmtime)
  mkdir "$work/bin"
  cat > "$work/bin/wasmtime" <<'SH'
#!/bin/sh
case " $* " in
  *' --table --fences '*) echo compile >>"$TRACE" ;;
  *'/test-record.wasm --save-fences '*) echo save >>"$TRACE" ;;
esac
exec "$RUNTIME" "$@"
SH
  chmod +x "$work/bin/wasmtime"
  export PATH="$work/bin:$PATH"
  for slot in one two; do
    printf '~~~dx\n(test "red %s" true)\n(test "blue %s" false)\n~~~\n' "$slot" "$slot"
  done > filter.md
  check_red_filter() {
    "$dx" test --jobs 1 --filter red filter.md >| result
    grep -Fxq '2 passed, 0 failed, 0 file errors' result
  }
  check_red_filter
  check_red_filter
  printf '%s\n' compile save | cmp - "$TRACE"
  # The release check repeats this test after installing the native host.
  tables=$DX_CACHE_DIR/portable/dx-test-v1
  if [[ -x $root/lib/test-host ]]; then tables=$DX_CACHE_DIR/dx-test-v1; fi
  slots=("$tables"/*.inputs)
  if [[ ${#slots[@]} != 2 ]]; then
    echo "Expected two fence input records in $tables" >&2
    exit 1
  fi
  # Reserve the staging paths so blue modules sit beside red input records.
  for path in "${slots[@]}"; do
    cp "$path" "$path.original"
    cp "${path%.inputs}.wasm" "$path.module"
    echo busy > "$path.dx-stage"
  done
  status=0
  "$dx" test --jobs 1 --filter blue filter.md > blue 2> failures || status=$?
  [[ $status == 1 ]] || exit 1
  grep -Fxq '0 passed, 2 failed, 0 file errors' blue
  for path in "${slots[@]}"; do
    cmp "$path" "$path.original"
    if cmp -s "$path.module" "${path%.inputs}.wasm"; then exit 1; fi
    grep -Fxq busy "$path.dx-stage"
    rm "$path.dx-stage"
  done
  # The interrupted pair must miss once and the repaired pair must hit.
  check_red_filter
  check_red_filter
  printf '%s\n' compile save compile save compile save | cmp - "$TRACE"
fi
