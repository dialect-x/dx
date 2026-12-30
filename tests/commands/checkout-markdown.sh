#!/usr/bin/env bash
# Checks saved and unsaved pages with the checkout reader and no installed test host.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
verified_test_checkout || exit 0
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
mkdir pages
page() {
  printf '%s\r\n' '# Page' '' '```dx' '(test "one" true)' '```' '' \
    '```dx' "(test \"two\" $1)" '```' >pages/sample.md
  touch -t 200001010000 pages/sample.md
}
check_page() {
  invoke 0 $'pages/sample.md:8:13 two\n' test "$@" --list --filter two pages/sample.md
  invoke 0 $'ok pages/sample.md · one\n1 passed, 0 failed, 0 file errors\n' test "$@" --filter one pages/sample.md
  [[ ! -s err ]] || exit 1
  invoke 1 $'ok pages/sample.md · one\n1 passed, 1 failed, 0 file errors\n' test "$@" pages/sample.md
  printf '%s\n' 'pages/sample.md:8:13: FAIL two (returned false)' '  false' | cmp - err
}
page false
check_page
check_page --compiler "$compiler"
cp pages/sample.md buffer
page 0
invoke 1 $'ok pages/sample.md · one\n1 passed, 0 failed, 1 file error\n' test pages/sample.md
printf '%s\n' 'pages/sample.md:8:13: test expects bool/T, got i32/T' | cmp - err
page true
head -5 pages/sample.md >pages/single.md
invoke 0 $'ok pages/single.md · one\n1 passed, 0 failed, 0 file errors\n' test pages/single.md
invoke 0 $'pages/sample.md:4:13 one\npages/sample.md:8:13 two\npages/single.md:4:13 one\n' test --list --markdown pages
invoke 0 $'ok pages/sample.md · one\nok pages/sample.md · two\nok pages/single.md · one\n3 passed, 0 failed, 0 file errors\n' \
  test --markdown pages
invoke 0 $'pages/sample.md:8:13 two\n' test --list --filter two --stdin-file pages/sample.md <buffer
invoke 1 $'ok pages/sample.md · one\n1 passed, 1 failed, 0 file errors\n' test --stdin-file pages/sample.md <buffer
grep -Fxq 'pages/sample.md:8:13: FAIL two (returned false)' err
invoke 0 $'ok pages/sample.md · two\n1 passed, 0 failed, 0 file errors\n' test --filter two pages/sample.md
[[ ! -s err && ! -e lib/test-files.wasm && ! -e "$DX_CACHE_DIR/dx-test-v1" ]] || exit 1

# When the checkout has warm tables, verify each page with a single reader call.
set -C
printf '#!/usr/bin/env bash\nRUNTIME=%q\nTRACE=%q\n' "$(type -P wasmtime)" "$work/reader" >engine/wasmtime
cat >>engine/wasmtime <<'SH'
case " $* " in
  *'/test-record.wasm --page '*) echo page >>"$TRACE" ;;
  *'/test-files.wasm --pages '*)
    echo extract >>"$TRACE"
    if [[ -f $TRACE.interrupt ]]; then "$RUNTIME" "$@"; exit 1; fi ;;
  *'/test-record.wasm --pages '*) echo siblings >>"$TRACE" ;;
  *'/test-record.wasm --save-fences '*) echo save >>"$TRACE" ;;
  *' --table --fences '*) echo fences >>"$TRACE" ;;
  *' --test-block tests '*' --candidate '*)
    echo proposal >>"$TRACE"
    if [[ -f $TRACE.replace ]]; then
      mv "$TRACE.replace" "$TRACE.lock"
      printf 'Replaced.\n' >"${TRACE%/*}/consumer/README.md"
    fi ;;
  *' --test-block tests '*) echo compile >>"$TRACE" ;;
esac
exec "$RUNTIME" "$@"
SH
chmod +x engine/wasmtime
set +C
export PATH="$work/engine:$PATH"
invoke 0 $'ok pages/sample.md · one\nok pages/sample.md · two\n2 passed, 0 failed, 0 file errors\n' test pages/sample.md
[[ ! -s err ]] || exit 1
invoke 0 $'ok pages/sample.md · one\nok pages/sample.md · two\nok pages/single.md · one\n3 passed, 0 failed, 0 file errors\n' \
  test pages/sample.md pages/single.md
[[ ! -s err && ! -e lib/test-record.wasm ]] || exit 1
printf '%s\n' page extract siblings | cmp - reader

# Each fence keeps its own declarations across the sixteen-slot batch boundary.
many=
set -C
for (( i=0; i<18; i++ )); do
  # Only the final fence needs the scalar evaluator.
  expr='(answer)'
  if (( i == 17 )); then expr='(compile (answer))'; fi
  printf '~~~dx\n(fn answer [] i32/T %s)\n(test "item %s" (= %s %s))\n~~~\n' "$i" "$i" "$expr" "$i"
  many+="ok pages/many.md · item $i"$'\n'
done >pages/many.md
set +C
many+=$'18 passed, 0 failed, 0 file errors\n'
invoke 0 "$many" test --jobs 1 --filter item pages/many.md
[[ ! -s err ]] || exit 1
invoke 0 "$many" test --jobs 1 --filter item pages/many.md
[[ ! -s err ]] || exit 1
invoke 0 "$many" test --jobs 2 pages/many.md
[[ ! -s err ]] || exit 1
printf '%s\n' page extract siblings page fences fences save compile page page fences fences save compile | cmp - reader

# Keep positions across empty pages, the 32-page boundary and a change of import directory.
mkdir -p tree/a tree/b
for (( i=0; i<32; i++ )); do printf 'Prose only.\n' >"tree/a/$i.md"; done
expected=
for side in a b; do
  value=1
  if [[ $side == b ]]; then value=2; fi
  echo "(export/fn value [] i32/T $value)" >"tree/$side/local.dx"
  printf 'No tests.\n' >"tree/$side/note.md"
  for leaf in first last; do
    printf '~~~dx\n(import local)\n(test "%s" (= (local/value) %s))\n~~~\n' "$leaf" "$value"
    expected+="ok tree/$side/page.md · $leaf"$'\n'
  done >"tree/$side/page.md"
done
expected+=$'4 passed, 0 failed, 0 file errors\n'
invoke 0 "$expected" test --markdown tree
[[ ! -s err ]] || exit 1
: > reader
invoke 0 "$expected" test --jobs 2 --markdown tree
[[ ! -s err ]] || exit 1
printf '%s\n' extract siblings extract siblings extract siblings | cmp - reader

# A failed group can leave directories and output files behind.
: > reader.interrupt
: > reader
invoke 0 $'ok pages/sample.md · one\nok pages/sample.md · two\nok pages/single.md · one\n3 passed, 0 failed, 0 file errors\n' \
  test --jobs 1 pages/sample.md pages/single.md
[[ ! -s err ]] || exit 1
printf '%s\n' extract page page | cmp - reader

# Replace both files during the first compilation and keep the original inputs for the second.
mkdir offer consumer
git init -q --template= offer
echo '(library "offer" (expose fee))' >offer/lib.dx
echo '(export/fn price [] i32/T 7) ; Returns the delivery fee.' >offer/fee.dx
git -C offer add lib.dx fee.dx
git -C offer -c user.name=Tests -c user.email=tests@example.invalid -c commit.gpgsign=false commit -qm offer
printf '(library "consumer" (depend ship (git "../offer" "%s")))\n' "$(git -C offer rev-parse HEAD)" >consumer/lib.dx
./dx fetch --print-lock consumer >reader.lock
for name in first second; do
  printf '~~~dx\n(import ship/fee)\n(test "%s" (= (fee/price) 7))\n~~~\n' "$name"
done >consumer/README.md
cp consumer/README.md original
echo broken >reader.replace
: > reader
invoke 0 $'ok consumer/README.md · first\nok consumer/README.md · second\n2 passed, 0 failed, 0 file errors\n' \
  test --jobs 1 --candidate reader.lock consumer/README.md
[[ ! -s err && ! -e consumer/dx.lock ]] || exit 1
printf '%s\n' proposal proposal | cmp - reader
printf 'Replaced.\n' | cmp - consumer/README.md
cp original consumer/README.md
invoke 1 '' test --list --candidate reader.lock consumer/README.md
grep -Fq 'candidate lock: dx.lock: invalid JSON' err
