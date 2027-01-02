#!/usr/bin/env bash
# Follows edits to a saved test project with the checkout and installed command.
set -euCo pipefail
source "$(dirname -- "$0")/test-fixture.sh" "$@"
work=$(scratch_directory test-watch)
watcher=
stop() {
  local status=0
  if [[ -n $watcher ]]; then
    kill -TERM "$watcher" 2>/dev/null || :
    wait "$watcher" || status=$?
    watcher=
    exec 9<&-
    [[ $status == 143 ]] || { echo "Watcher exited with status $status" >&2; return 1; }
  fi
}
trap 'stop || :; rm -rf -- "$work"' EXIT
export TMPDIR="$work/temp" DX_CACHE_DIR="$work/cache"
mkdir "$TMPDIR" "$work/two λ"
mkfifo "$work/console"
cd "$work/two λ"
start() {
  "$dx" test "$@" </dev/null >| "$work/console" 2>&1 &
  watcher=$!
  exec 9<"$work/console"
}
# Synchronize on the end of each cycle without guessing how long compilation takes.
expect() {
  local line
  : >| "$work/report"
  while IFS= read -r -t 30 line <&9; do
    if [[ $line == 'Watching for dX changes.'* ]]; then
      if grep -Fq -- "$1" "$work/report"; then return; fi
      break
    fi
    printf '%s\n' "$line" >> "$work/report"
  done
  cat "$work/report" >&2
  printf 'Expected a completed watch cycle containing %s\n' "$1" >&2
  exit 1
}
quiet() {
  local line
  if IFS= read -r -t 1 line <&9; then printf 'Unexpected cycle after %s: %s\n' "$1" "$line" >&2; exit 1; fi
  kill -0 "$watcher"
}
# Expose one complete revision per save, even when Git or a copy takes several scans.
save() {
  cat > "$1.tmp"
  if [[ $# == 2 ]]; then touch -r "$2" "$1.tmp"; fi
  mv "$1.tmp" "$1"
}
fixture_git init -q
mkdir app .deps
printf '%s\n' '(library "provider" (expose value))' > .deps/lib.dx
printf '%s\n' '(export/fn word [] i32/T 1)' > .deps/value.dx
printf '%s\n' '(library "main" (depend p (path "../.deps")))' > app/lib.dx
printf '%s\n' '(import p/value)' '(test "number" (= (value/word) 1))' > app/a.test.dx
fixture_git add .
fixture_git commit -qm first

start --workspace . --watch app
expect '1 passed, 0 failed'
cp -p .deps/value.dx "$work/old"
# Restoring both size and time must not make new bytes look like the previous version.
printf '%s\n' '(export/fn word [] i32/T 2)' | save .deps/value.dx "$work/old"
expect '0 passed, 1 failed'
save .deps/value.dx "$work/old" < "$work/old"
expect '1 passed, 0 failed'
printf '(library "broken"\n' | save app/lib.dx
expect 'lib.dx'
fixture_git show HEAD:app/lib.dx | save app/lib.dx
expect '1 passed, 0 failed'
printf '(bad\n' | save app/dx.lock
expect 'dx.lock'
rm app/dx.lock
expect '1 passed, 0 failed'
printf '%s\n' '(test "added" true)' | save app/new.test.dx
expect '2 passed, 0 failed'
rm app/new.test.dx
expect '1 passed, 0 failed'
mkdir _build .ignored node_modules
for dir in _build .ignored node_modules; do printf '(\n' > "$dir/extra.test.dx"; done
printf 'report\n' > app/note.txt
save .deps/value.dx < "$work/old"
quiet "replacing a dependency with identical bytes"
stop
[[ -z $(ls -A "$TMPDIR") ]] || false

# The selected preview follows a sibling change and drops it on a clean tree.
start --workspace . --list --changed --watch --explain --inline app
expect 'No affected tests'
printf '\n' >> .deps/value.dx
expect 'app/a.test.dx: input .deps/value.dx'
grep -Fq 'number' "$work/report"
printf '%s\n' '(test "in source" true)' | save app/helper.dx
expect 'in source'
rm app/helper.dx
expect 'app/a.test.dx: input .deps/value.dx'
if grep -Fq 'in source' "$work/report"; then exit 1; fi
save .deps/value.dx < "$work/old"
expect 'No affected tests'
printf '\n' >> .deps/value.dx
expect 'app/a.test.dx: input .deps/value.dx'
fixture_git add .deps/value.dx
fixture_git commit -qm update
expect 'No affected tests'
stop

# Move the comparison branch without changing any workspace files.
fixture_git branch dx-watch-base HEAD^
start --workspace . --watch --changed --base dx-watch-base --list --explain app
expect 'app/a.test.dx: input .deps/value.dx'
fixture_git branch -f dx-watch-base HEAD
expect 'No affected tests'
fixture_git branch -D dx-watch-base >/dev/null
expect 'Cannot resolve test base commit: dx-watch-base'
fixture_git branch dx-watch-base HEAD^
expect 'app/a.test.dx: input .deps/value.dx'
stop

# Both data files sort before their importers and a sibling keeps an unrelated copy.
mkdir orders orders/store archived
printf '%s\n' '{"price":2}' > orders/store/prices.json
printf '%s\n' name berry > orders/stock.csv
printf '%s\n' '(import "store/prices.json" :as cfg)' '(test "price" (= (cfg/price) 2))' > orders/total.test.dx
cat > orders/warehouse.dx <<'DX'
; @module
; @example
; ```dx
; (import "stock.csv" :as stock)
; (import std/text)
; (test "stock" (text/= (immutable-array/get (stock/name) 0) "berry"))
; ```
DX
start --workspace . --watch --inline orders
expect '2 passed, 0 failed'
printf '%s\n' '{"price":3}' | save orders/store/prices.json
expect 'FAIL price'
printf '%s\n' '{"price":2}' | save orders/store/prices.json
expect '2 passed, 0 failed'
rm orders/stock.csv
expect 'stock.csv'
# The next directory listing should agree with the missing file even if the last read raced the removal.
quiet 'deleting the imported CSV'
printf '%s\n' name apple | save orders/stock.csv
expect 'FAIL stock'
printf '%s\n' name berry | save orders/stock.csv
expect '2 passed, 0 failed'
cp orders/stock.csv archived/stock.csv
printf '%s\n' '{}' > orders/other.json
quiet 'adding unrelated data files'
stop

# Replacing the root must switch the observer to the new directory.
mkdir solo
printf '%s\n' '(test "original" true)' > solo/one.test.dx
start --watch --list solo
expect 'original'
mkdir replacement
printf '%s\n' '(test "replacement" true)' > replacement/two.test.dx
mv solo previous
mv replacement solo
expect 'replacement'
printf '%s\n' '(test "third" true)' | save solo/two.test.dx
expect 'third'
stop
[[ -z $(ls -A "$TMPDIR") ]] || false

reject() {
  local status=0
  "$dx" test --watch "$@" </dev/null >| "$work/out" 2>| "$work/err" || status=$?
  [[ $status == 2 && ! -s $work/out && -s $work/err ]] || false
}
reject --watch
reject --stdio app/a.test.dx
reject --stdin-file app/a.test.dx
reject --stdin-import .deps/value.dx app
reject --markdown
reject --files0-from -
reject --affected0-from -
echo 'Watch recovered after edits, refreshed the Git preview and released the worker on exit'
