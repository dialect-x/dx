#!/usr/bin/env bash
# Checks the same directory and explicit input selection in a checkout or bundle.
set -euCo pipefail
unset CDPATH
root=$(cd -- "${1:-$(dirname -- "$0")/..}" && pwd)
if (( $# )); then unset DX_COMPILER; fi
work=$(mktemp -d)
work=$(cd "$work" && pwd)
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

# Guide extraction also finds examples without a named test.
if (( ! $# )); then
  printf '%s\r\n' '🙂' '~~~dx' '(skip)' '~~~' '~~~text' 'match' '~~~' '~~~dx' \
    '(match "🙂")' '~~~' '~~~dx' '(match)' > 'nested/with space.MD'
  "$dx" build "$root/tools/guide-example.dx" -o guide.wasm
  wasmtime run --dir .::. guide.wasm match > examples
  printf '%s\n' '{"path":"nested/with space.MD","index":2,"line":8,"source":"(match \"🙂\")\r\n"}' | cmp - examples
fi
