#!/usr/bin/env bash
# Compares saved and unsaved Markdown pages with the same import roots and source labels.
set -euCo pipefail
unset CDPATH
root=$(cd -- "${1:-$(dirname -- "$0")/..}" && pwd)
if (( $# )); then unset DX_COMPILER; fi
source "$(dirname -- "$0")/../tools/scratch.sh"
work=$(scratch_directory markdown-input)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
dx=$root/dx

buffer() {
  local expected=$1 status=0
  shift
  "$dx" test "$@" --stdin-file "$page" >| out 2>| err || status=$?
  if [[ $status != "$expected" ]]; then
    echo "Expected status $expected for $page $*, got $status" >&2
    cat out err >&2
    exit 1
  fi
  if (( ! status )); then [[ ! -s err ]] || exit 1; fi
}

# The file is absent and only its parent supplies sibling imports.
mkdir 'guide tree'
page='guide tree/notes.Md'
printf '%s\n' '(export/fn number [] i32/T 42)' > 'guide tree/helper.dx'
printf '%s\r\n' '🌎' '~~~dx' '(import helper)' '(test "first" (= (helper/number) 42))' '~~~' \
  '~~~js' '(test "foreign" false)' '~~~' '~~~dx' '(test "second" (= 1 1))' '~~~' > draft
buffer 0 --list < draft
printf '%s\n' "$page:4:15 first" "$page:10:16 second" | cmp - out
buffer 0 --filter second < draft
printf '%s\n' "ok $page · second" '1 passed, 0 failed, 0 file errors' | cmp - out
buffer 0 < draft
[[ ! -e $page ]] || exit 1
cp draft "$page"
"$dx" test "$page" > saved
cmp saved out
grep -Fxq '2 passed, 0 failed, 0 file errors' saved

# A same-length change in the second fence must leave the warm saved suite alone.
records() {
  if [[ -d $DX_CACHE_DIR ]]; then
    find "$DX_CACHE_DIR" -type f \( -path '*/dx-test-v1/*' -o -path '*/dx-tests-v4/*' \) -exec cksum {} + | LC_ALL=C sort
  fi
}
records > before
sed 's/(= 1 1)/(= 1 2)/' draft > changed
buffer 1 < changed
grep -Fxq "$page:10:16: FAIL second (returned false)" err
grep -Fxq '  (= 1 2)' err
grep -Fxq '1 passed, 1 failed, 0 file errors' out
for mode in run list; do
  args=()
  if [[ $mode == list ]]; then args+=(--list); fi
  buffer 1 ${args[@]+"${args[@]}"} </dev/null
  [[ ! -s out ]] || exit 1
  printf 'No tests found\n' | cmp - err
  printf '\377' | buffer 1 ${args[@]+"${args[@]}"}
  [[ ! -s out ]] || exit 1
  printf '%s: invalid UTF-8\n' "$page" | cmp - err
  printf '%s\r\n' '🙂' '~~~dx' '(test "bad" 42)' '~~~' | buffer 1 ${args[@]+"${args[@]}"}
  [[ ! -s out ]] || exit 1
  printf '%s:3:13: test expects bool/T, got i32/T\n' "$page" | cmp - err
done
records | cmp - before
cmp draft "$page"
"$dx" test "$page" | cmp - saved

# A page location uses the caller's path once while an import keeps its own location.
page='guide tree/check 🙂.md'
printf '%s\n' '(export/fn number [] bool/T 42)' > 'guide tree/broken.dx'
printf '%s\n' '~~~dx' '(test "bad" 42)' '~~~' '~~~dx' '(import broken)' '(test "bad" (broken/number))' '~~~' > "$page"
printf '%s\n' "$page:2:13: test expects bool/T, got i32/T" \
  "$page: broken.dx:1:29: function result expects bool/T, got i32/T" > expected
for mode in run list; do
  args=()
  if [[ $mode == list ]]; then args+=(--list); fi
  buffer 1 ${args[@]+"${args[@]}"} < "$page"
  cmp expected err
  status=0
  "$dx" test ${args[@]+"${args[@]}"} "$page" >| out 2>| err || status=$?
  [[ $status == 1 ]] || exit 1
  cmp expected err
done

# A fence tests its own forms and leaves the examples in its comments alone.
page='guide tree/nested.md'
printf '%s\n' '~~~dx' '; @example' '; ```dx' '; (test "inner" false)' '; ```' \
  '(fn value [] i32/T 42)' '(test "outer" (= (value) 42))' '~~~' > "$page"
buffer 0 --list < "$page"
printf '%s\n' "$page:7:15 outer" | cmp - out
"$dx" test --list "$page" | cmp - out
buffer 0 < "$page"
printf '%s\n' "ok $page · outer" '1 passed, 0 failed, 0 file errors' | cmp - out
"$dx" test "$page" | cmp - out

# A dependency outside the page directory needs an explicit workspace.
mkdir -p lib/{app,provider}
printf '%s\n' '(library "numbers" (expose math))' > lib/provider/lib.dx
printf '%s\n' '(export/fn two [] i32/T 2)' > lib/provider/math.dx
printf '%s\n' '(library "app" (depend n (path "../provider")))' > lib/app/lib.dx
page=lib/app/probe.md
printf '%s\n' '~~~dx' '(import n/math)' '(test "workspace" (= (math/two) 2))' '~~~' > example
buffer 1 < example
grep -Fq 'outside the granted directory' err
buffer 0 --workspace lib --list < example
printf '%s\n' "$page:3:19 workspace" | cmp - out
buffer 0 --workspace lib < example
grep -Fxq "ok $page · workspace" out
[[ ! -e $page ]] || exit 1
