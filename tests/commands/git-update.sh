#!/usr/bin/env bash
# Verifies both sides of an offline package update, including the first and last Git pin.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx package update XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{app,local,store,blocked}
cd "$work/app"
# Distinguish the caller's creation mask from the private one used while staging.
umask 027
review='../review copy'
project() {
  check "$1" fetch --workspace .. "${@:2}"
  [[ ! -s ../out && ! -e ../blocked/called ]] || false
}
original() {
  cmp lib.dx ../original
  [[ ! -e dx.lock && ! -e .dx-update ]] || false
}
installed() {
  cmp lib.dx "$review/lib.dx"
  cmp dx.lock "$review/dx.lock"
  [[ ! -e .dx-update && -z $(find lib.dx dx.lock ! -perm 640) ]] || false
}

printf '(library "shop" (depend rates (path "../local")))\r\n' >lib.dx
cp lib.dx ../original
printf '(import rates/price)\n(export/fn total [] i32/T (price/value)) ; Returns a quote.\n' >quote.dx
for name in local store; do
  echo '(library "rates" (expose price))' >"../$name/lib.dx"
done
echo '(export/fn value [] i32/T 4) ; Quotes the local rate.' >../local/price.dx
echo '(export/fn value [] i32/T 7) ; Quotes the pinned rate.' >../store/price.dx
fixture_git -C ../store init -q
fixture_git -C ../store add .
fixture_git -C ../store commit -qm Rate
pin=$(git -C ../store rev-parse HEAD)
project 0 --registry ../store "$pin" --name rates --exposes price --propose archived ../root-review
grep -Fq "(depend archived (git \"../store\" \"$pin\"))" ../root-review/lib.dx
[[ ! -e ../root-review/dx.lock && ! -e _build ]] || false
original
project 2 --accept-update
project 2 --prepare-update "$review" . .
project 2 --prepare-update "$review" --remove
project 2 --prepare-update "$review" --remove --pin
project 1 --prepare-update "$review" --remove missing
grep -Fq 'Expected a direct dependency named missing' ../err
project 1 --prepare-update "$review" --remove rates --add-path rates ../local
project 0 --prepare-update ../without --remove rates
cmp ../original ../without/base/lib.dx
printf '(library "shop")\r\n' | cmp - ../without/lib.dx
check 1 check --workspace .. --candidate ../without quote.dx
grep -Fq 'rates/price' ../err
original
project 2 --prepare-update "$review" --add-path name
project 2 --prepare-update "$review" --add-git n ../store "$pin" --directory
project 2 --prepare-update "$review" --add-git n ../store --pin rates "$pin"
project 2 --prepare-update "$review" --directory lib
project 1 --prepare-update "$review" --add-path rates ../local
project 1 --prepare-update "$review" --add-path words ../local --add-git books ../store "$pin" --directory ../bad
project 1 --prepare-update "$review" --add-git n ../store "$pin" --directory a --add-path 'bad nickname' ../local
[[ ! -e $review ]] || false
original
project 0 --prepare-update ../no-lock --add-git archived ../store "$pin"
project 1 --resolve-update ../no-lock --offline
grep -Fq 'Offline resolution needs an accepted dx.lock' ../err
[[ ! -e ../no-lock/dx.lock ]] || false
original
project 0 --prepare-update "$review"
cmp lib.dx "$review/lib.dx"
cmp lib.dx "$review/base/lib.dx"
[[ ! -e $review/dx.lock && ! -e $review/base/dx.lock ]] || false
project 1 --prepare-update "$review"
project 1 --accept-update .
grep -Fq 'separate from the project' ../err
project 1 --accept-update "$review" "$review/base"
grep -Fq 'base separate from the project' ../err
project 0 --accept-update "$review"
mv "$review/base" ../base
ln -s ../base "$review/base"
project 1 --accept-update "$review"
grep -Fq 'Expected a base directory' ../err
rm "$review/base"
mv ../base "$review/base"
ln "$review/lib.dx" ../linked
project 1 --accept-update "$review"
grep -Fq 'regular file' ../err
rm ../linked
original
printf '(library "shop" (depend rates (git "../store" "%s")))' "$pin" >"$review/lib.dx"
# Compare the resolved lock with the existing print command and preserve a saved draft on failure.
check 0 fetch --workspace .. --print-lock --candidate "$review"
cp ../out ../printed
project 0 --resolve-update "$review"
cmp ../printed "$review/dx.lock"
printf '\n' >>"$review/dx.lock"
cp "$review/dx.lock" ../saved
echo keep >"$review/dx.lock.dx-stage"
project 1 --resolve-update "$review"
grep -Fq 'Cannot save update dx.lock' ../err
grep -Fxq keep "$review/dx.lock.dx-stage"
rm "$review/dx.lock.dx-stage"
cmp ../saved "$review/dx.lock"

# A change during retrieval must survive even when the requested pins are valid.
mkdir ../during
# The git command on macOS chooses its tool by the name it was called with, so a link named real fails.
printf '#!/bin/sh\nexec %q "$@"\n' "$(command -v git)" >../during/real
chmod +x ../during/real
cat >../during/git <<'SH'
#!/bin/sh
bin=${0%/*}
if [ -f "$bin/edit" ]; then
  file=$(cat "$bin/edit")
  rm "$bin/edit"
  printf '\n' >>"$bin/../$file"
fi
exec "$bin/real" "$@"
SH
chmod +x ../during/git
echo 'review copy/dx.lock' >../during/edit
PATH="$work/during:$PATH" project 1 --resolve-update "$review"
grep -Fq 'Update files changed' ../err
{ cat ../saved; printf '\n'; } | cmp - "$review/dx.lock"
cp ../saved "$review/dx.lock"
echo app/lib.dx >../during/edit
PATH="$work/during:$PATH" project 1 --resolve-update "$review"
grep -Fq 'lib.dx changed' ../err
{ cat ../original; printf '\n'; } | cmp - lib.dx
cp ../original lib.dx
cmp ../saved "$review/dx.lock"
mv ../store ../offline
project 1 --resolve-update "$review"
cmp ../saved "$review/dx.lock"
original
printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/called"' 'exit 83' >../blocked/git
chmod +x ../blocked/git
export PATH="$work/blocked:$PATH"

# Compare saved and unsaved queries against the same library before and after accepting its pin.
inspect_quote() {
  local stage=$1
  shift
  local -a scope=(--workspace .. "$@")
  check 0 definition "${scope[@]}" quote.dx --select '(atom price/value)'
  grep -Fq '_build/dx-deps/' ../out
  cp ../out "../$stage/definition"
  check 0 type "${scope[@]}" --with-definition --stdin-file quote.dx --select '(atom price/value)' <../draft.dx
  grep -Fq '_build/dx-deps/' ../out
  cp ../out "../$stage/type"
  check 0 references "${scope[@]}" --stdin-file quote.dx --select '(atom price/value)' <../draft.dx
  cp ../out "../$stage/references"
  check 0 bindings "${scope[@]}" --origins --stdin-file quote.dx <../draft.dx
  cp ../out "../$stage/bindings"
  check 0 calls "${scope[@]}" --bindings quote.dx
  cp ../out "../$stage/calls"
  check 0 effects "${scope[@]}" --stdin-file quote.dx amount <../draft.dx
  cp ../out "../$stage/effects"
  [[ ! -e ../blocked/called ]] || false
}

mkdir ../proposed ../installed
printf '%s\n' '(import rates/price)' '(fn amount [] i32/T (let unit (price/value) (+ unit 1)))' > ../draft.dx
inspect_quote proposed --candidate "$review"
check 0 definition --workspace .. quote.dx --select '(atom price/value)'
grep -Fq '/local/price.dx:' ../out
check 2 type --candidate "$review" - --select '(atom price/value)' < ../draft.dx
check 2 references --candidate "$review" --all quote.dx --select '(atom price/value)'
check 2 rename --candidate "$review" quote.dx --select '(atom price/value)' cost
original

# Resolve relative to the live workspace and keep the old project usable through failures.
check 0 build --workspace .. --module --candidate "$review" quote.dx -o ../preview.wasm
check 0 build --workspace .. --module quote.dx -o ../before.wasm
if cmp -s ../before.wasm ../preview.wasm; then exit 1; fi
echo '; An unrelated edit.' >>lib.dx
cp lib.dx ../edited
project 1 --resolve-update "$review"
grep -Fq 'lib.dx changed' ../err
project 1 --accept-update "$review"
grep -Fq 'lib.dx changed' ../err
cmp lib.dx ../edited
cp ../original lib.dx
cp "$review/dx.lock" dx.lock
project 1 --accept-update "$review"
grep -Fq 'dx.lock changed' ../err
cmp dx.lock "$review/dx.lock"
rm dx.lock
mv "$review/dx.lock" ../pins
project 1 --accept-update "$review"
grep -Fq 'missing dx.lock' ../err
ln -s ../pins "$review/dx.lock"
project 1 --accept-update "$review"
grep -Fq 'regular file' ../err
rm "$review/dx.lock"
printf '{}\n' >"$review/dx.lock"
project 1 --accept-update "$review"
original
mv ../pins "$review/dx.lock"
snapshot=$(find _build/dx-deps -name price.dx)
mv "$snapshot" ../hidden
check 1 definition --workspace .. --candidate "$review" quote.dx --select '(atom price/value)'
grep -Fq price.dx ../err
[[ ! -s ../out ]] || false
project 1 --accept-update "$review"
grep -Fq price.dx ../err
mv ../hidden "$snapshot"
original
mkdir .dx-update
echo keep >.dx-update/previous
project 1 --accept-update "$review"
grep -Fxq keep .dx-update/previous
rm .dx-update/previous
rmdir .dx-update
original
# The first pin must have its own consumer observation even if the commit predates the review.
check 0 deps --workspace .. --compare-lock --candidate "$review" --api
grep -Fq 'rates' ../out
check 0 deps --workspace .. --compare-lock --candidate "$review" --observe-at 2026-12-01T03:00:00+01:00
cp ../out ../seen
grep -Fq "$pin" ../seen
wait_for_pin=(--accept-update "$review" --min-age 48h --as-of)
ready=2026-12-03T02:00:00Z
project 2 --accept-update "$review" --min-age 1d
project 2 --resolve-update "$review" --min-age 1d --as-of "$ready" --observations ../seen
project 1 "${wait_for_pin[@]}" "$ready" --observations - </dev/null
project 1 "${wait_for_pin[@]}" 2026-12-03T01:59:59.999999999Z --observations ../seen
grep -Fq "Wait until $ready." ../err
original
project 0 "${wait_for_pin[@]}" "$ready" --observations - <../seen
installed
check 0 build --workspace .. --module quote.dx -o ../after.wasm
cmp ../preview.wasm ../after.wasm
inspect_quote installed
diff -r ../proposed ../installed
project 1 --accept-update "$review"
installed
cmp ../original "$review/base/lib.dx"

# Changing only whitespace in the installed lock must invalidate the baseline.
project 0 --prepare-update ../undo
cmp lib.dx ../undo/base/lib.dx
cmp dx.lock ../undo/base/dx.lock
cmp dx.lock ../undo/dx.lock
printf '\n' >>dx.lock
project 1 --accept-update ../undo
grep -Fq 'dx.lock changed' ../err
if cmp -s dx.lock ../undo/base/dx.lock; then exit 1; fi
cp ../undo/base/dx.lock dx.lock
cp ../original ../undo/lib.dx
project 1 --accept-update ../undo
installed
mv ../local ../hidden
project 1 --resolve-update ../undo
cmp dx.lock ../undo/dx.lock
mv ../hidden ../local
project 0 --resolve-update ../undo
[[ ! -e ../undo/dx.lock ]] || false
installed
check 0 deps --workspace .. --compare-lock --candidate ../undo --observe-at "$ready"
grep -Fq '"pins":[]' ../out
project 0 --accept-update ../undo --min-age 365d --as-of "$ready" --observations - </dev/null
original
check 0 build --workspace .. --module quote.dx -o ../restored.wasm
cmp ../before.wasm ../restored.wasm
[[ ! -e ../blocked/called ]] || false
