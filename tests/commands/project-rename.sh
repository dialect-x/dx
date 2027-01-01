#!/usr/bin/env bash
# Compares project references with saved rename previews and interrupts publication at controlled boundaries.
set -EeuCo pipefail
unset CDPATH
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx rename.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
work=$PWD
failure() {
  trap - ERR
  printf 'Project rename check failed at line %s (%s)\n' "$1" "$2" >&2
  if [[ -n ${reason-} ]]; then printf 'Fault case %s\n' "$reason" >&2; fi
  if [[ -n ${a_info-} && -n ${b_info-} ]]; then
    printf 'Original metadata %s and %s\n' "$a_info" "$b_info" >&2
    info "$a" >&2 || :
    info "$b" >&2 || :
  fi
  if [[ -s events ]]; then printf 'Injected operations\n' >&2; cat events >&2; fi
  if [[ -s err ]]; then printf 'Last captured diagnostic\n' >&2; cat err >&2; fi
  exit 1
}
trap 'failure "$LINENO" "$BASH_COMMAND"' ERR
export DX_CACHE_DIR="$work/cache"
project="$work/my project"
sources="$project/café shop"
mkdir -p "$sources" bin
printf '; 😀 cost\r\n(export/fn cost [] i32/T 4)\r\n(module/exports explicit)\r\n(export "cost" cost)\r\n' > original-a
printf '(import a)\n(test "cost" (= (a/cost) 4))' > original-b
printf '; 😀 cost\r\n(export/fn invoice [] i32/T 4)\r\n(module/exports explicit)\r\n(export "cost" invoice)\r\n' > expected-a
printf '(import a)\n(test "cost" (= (a/invoice) 4))' > expected-b
a="$sources/a.dx" b="$sources/b.test.dx"
cp original-a "$a"
cp original-b "$b"
chmod 750 "$a"
chmod 640 "$b"
echo '(fn spare [] i32/T 1)' > "$project/spare.dx"
dx=("$BASH" "$repo/dx" rename --workspace "$project")
"${dx[@]}" --all "$b" --select '(atom a/cost)' invoice > review.json
grep -Fq '"implicitWasmExport":false' review.json
grep -Fq '"path":"café shop/b.test.dx"' review.json
info() {
  if [[ $OSTYPE == darwin* ]]; then stat -f '%d:%i:%Lp:%l' "$1"
  else stat -c '%d:%i:%a:%h' -- "$1"
  fi
}
a_info=$(info "$a")
b_info=$(info "$b")
unchanged() {
  cmp original-a "$a"
  cmp original-b "$b"
  [[ $(info "$a") == "$a_info" && $(info "$b") == "$b_info" ]] || failure "$LINENO" "original file identities"
  [[ -z $(find "$project" -name '.dx-rename-*') ]] || failure "$LINENO" "original staging directories"
}
reject() {
  local wanted=$1 status=0
  shift
  "${dx[@]}" "$@" >|out 2>|err || status=$?
  if [[ $status != "$wanted" || -s out || ! -s err ]]; then
    echo "Unexpected status $status for ${dx[*]} $*" >&2
    cat out err >&2
    exit 1
  fi
}

# A local reference covers the whole qualified symbol and a project search covers just the member.
references() {
  local -a dx=("$BASH" "$repo/dx" references --workspace "$project")
  "$BASH" "$repo/dx" references "$b" --select '(atom a/cost)' > local.json
  printf '[{"start":28,"end":34,"definition":"%s:2:12"}]\n' "$a" | cmp - local.json
  "${dx[@]}" --all "$a" 2 12 > references.json
  "${dx[@]}" --all "$b" --select '(atom a/cost)' | cmp - references.json
  sed -e 's/"original":"cost","replacement":"invoice","implicitWasmExport":false/"name":"cost"/' \
    -e 's/,"reviewSha256":"[0-9a-f]*"//g' review.json | cmp - references.json
  printf '(import a :as s)\n(test "draft" (= (s/cost) (s/cost)))' |
    "${dx[@]}" --all --stdin-file "$b" --offset 37 > draft.json
  grep -Fq '"spans":[[37,41],[46,50]]' draft.json
  reject 2 --all "$a" 2 12 extra
  reject 2 --find-library --all "$a" 2 12
  reject 1 --all "$a" --select '(atom cost)'
  grep -Fq 'expected exactly one reference anchor' err
  reject 1 --all "$project/spare.dx" 1 5
  grep -Fq 'expected an exported dX function' err
  echo '(fn broken [] i32/T false)' > "$project/z.dx"
  reject 1 --all "$a" 2 12
  grep -Fq 'z.dx:' err
  rm "$project/z.dx"
}
references
cat > expected-review <<'REVIEW'
Rename cost to invoice
3 edits in 2 files

café shop/a.dx:2:12
- (export/fn cost [] i32/T 4)
+ (export/fn invoice [] i32/T 4)

café shop/a.dx:4:16
- (export "cost" cost)
+ (export "cost" invoice)

café shop/b.test.dx:2:20
- (test "cost" (= (a/cost) 4))
+ (test "cost" (= (a/invoice) 4))
REVIEW
"${dx[@]}" --review review.json | cmp - expected-review
"${dx[@]}" --review - < review.json | cmp - expected-review
unchanged
reject 2 --review
reject 2 --review review.json extra
reject 2 --find-library --review review.json
reject 1 --review references.json
reject 1 --apply references.json
reject 2 --apply
reject 2 --apply review.json extra
reject 2 --find-library --apply review.json
reject 1 --apply - </dev/null
reject 1 --apply missing.json
# A preview from v0.40.0 has the same edits and no digest of the complete review.
sed 's/,"reviewSha256":"[0-9a-f]*"//' review.json > earlier.json
for operation in --review --apply; do
  reject 1 "$operation" earlier.json
  grep -Fxq 'regenerate this preview with dx rename --all to include reviewSha256' err
  unchanged
done
reject 1 --all "$a" 2 12 café
grep -Fq 'invalid declaration name' err
sed 's/invoice/total/' review.json > changed.json
reject 1 --review changed.json
grep -Fq 'review a new rename preview' err
reject 1 --apply changed.json
grep -Fq 'review a new rename preview' err
printf '\377' > invalid.json
reject 1 --apply invalid.json
echo '(import a) (fn later [] i32/T (a/cost))' > "$sources/later.dx"
reject 1 --apply review.json
rm "$sources/later.dx"
echo '; changed comment' >> "$b"
reject 1 --review review.json
reject 1 --apply review.json
cat original-b >| "$b"
ln "$b" other-name
reject 1 --apply review.json
rm other-name
unchanged
mv "$b" outside
ln -s "$work/outside" "$b"
reject 1 --apply review.json
[[ -L $b ]] || failure "$LINENO" "linked file"
rm "$b"
mv outside "$b"
chmod 444 "$b"
reject 1 --apply review.json
chmod 640 "$b"
unchanged
mv "$sources" elsewhere
ln -s "$work/elsewhere" "$sources"
reject 1 --apply review.json
[[ -L $sources ]] || failure "$LINENO" "linked directory"
rm "$sources"
mv elsewhere "$sources"
unchanged

# Both macOS Perl and the Linux utilities end their argument list with the source and destination.
cat > inject <<'SH'
#!/bin/bash
set -eu
op=${0##*/}
last=${!#}
previous=$(($#-1))
from=${!previous}
fault() { echo "$FAULT" >> "$FIXTURE/events"; }
# A staging directory can gain links as regular files appear inside it.
if [[ $op == stat ]]; then
  attributes=$("$STAT" "$@")
  if [[ -d $last && -f $last/new && $attributes == *:*:*:* ]]; then
    # An unexpected mode change must still block publication.
    if [[ $FAULT == directory && ! -s $FIXTURE/events ]]; then
      fault
      attributes=${attributes%:*}:777
    fi
    printf '%s:99:%s\n' "${attributes%:*:*}" "${attributes##*:}"
  else
    printf '%s\n' "$attributes"
  fi
  exit
elif [[ $op == chmod && $from == 640 && $last == */new && $FAULT == stage ]]; then
  fault
  exit 1
elif [[ $last == */old && $from == ./b.test.dx ]]; then
  case $FAULT in
    withdraw|save|delete)
      fault
      if [[ $FAULT == delete ]]; then rm ./a.dx; fi
      exit 1 ;;
    interrupt)
      fault
      command -p "$op" "$@"
      kill -TERM "$PPID"
      exit ;;
  esac
elif [[ $last == ./b.test.dx && $from == */new ]]; then
  case $FAULT in
    publish) fault; exit 1 ;;
    competing) fault; command -p mv "$FIXTURE/competing" ./b.test.dx ;;
    caller) fault; echo '(import a) (fn extra [] i32/T (a/cost))' > ./extra.dx ;;
    input) fault; echo '(fn spare [] i32/T 2)' > ../spare.dx ;;
  esac
elif [[ $last == */withdrawn && $from == ./a.dx && $FAULT == save ]]; then
  fault
  command -p mv -f "$FIXTURE/editor" ./a.dx
fi
command -p "$op" "$@"
SH
chmod +x inject
for op in mv ln perl chmod stat; do ln -s ../inject "bin/$op"; done
STAT=$(command -v stat)
export FIXTURE=$work STAT
interrupted() {
  reason=$1
  : >|events
  FAULT=$1 PATH="$work/bin:$PATH" reject 1 --apply review.json
  grep -Fxq "$1" events || failure "$LINENO" "missing operation"
}
for reason in stage directory withdraw publish interrupt caller input; do
  interrupted "$reason"
  if [[ $reason == caller ]]; then rm "$sources/extra.dx"; fi
  if [[ $reason == input ]]; then
    grep -Fq 'spare.dx: changed during rename' err
    grep -Fxq '(fn spare [] i32/T 2)' "$project/spare.dx"
    echo '(fn spare [] i32/T 1)' >| "$project/spare.dx"
  fi
  unchanged
done

recover() {
  local dirs=("$sources"/.dx-rename-*)
  [[ ${#dirs[@]} == 1 ]] || failure "$LINENO" "recovery path"
  grep -Fq "Recovery directory: ${dirs[0]}" err
  cmp "$1" "${dirs[0]}/old"
  mv -f "${dirs[0]}/old" "$2"
  rm -rf -- "${dirs[0]}"
  unchanged
}

# A save that fills a vacant destination must survive the failed exclusive install.
echo '; competing file' > competing
competing_info=$(info competing)
interrupted competing
[[ $(info "$b") == "$competing_info" && $(info "$a") == "$a_info" ]] || failure "$LINENO" "competing file"
grep -Fxq '; competing file' "$b"
recover original-b "$b"

# Compare the editor's exact inode after a save between rollback's check and move.
echo '; saved by editor' > editor
editor_info=$(info editor)
interrupted save
[[ $(info "$a") == "$editor_info" && $(info "$b") == "$b_info" ]] || failure "$LINENO" "editor save"
grep -Fxq '; saved by editor' "$a"
cmp original-b "$b"
recover original-a "$a"
interrupted delete
[[ ! -e $a && $(info "$b") == "$b_info" ]] || failure "$LINENO" "editor deletion"
recover original-a "$a"
unset reason

# Compare the real Wasm export and its result on either side of a dX rename.
build_module() {
  "$BASH" "$repo/dx" build --module "$a" -o "$1"
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --invoke cost "$1" 2>|warnings | grep -Fx 4
}
build_module original.wasm
"${dx[@]}" --apply - < review.json | grep -Fx 'Updated 2 files.'
cmp expected-a "$a"
cmp expected-b "$b"
build_module updated.wasm
cmp original.wasm updated.wasm
[[ $(info "$a") == *:750:1 && $(info "$b") == *:640:1 ]] || failure "$LINENO" "installed metadata"
reject 1 --apply review.json
cmp expected-a "$a"
cmp expected-b "$b"
"${dx[@]}" --all "$a" --offset 23 cost > undo.json
"${dx[@]}" --apply undo.json | grep -Fx 'Updated 2 files.'
cmp original-a "$a"
cmp original-b "$b"
[[ -z $(find "$project" -name '.dx-rename-*') ]] || failure "$LINENO" "leftover staging directories"

# Review example-only imports from the original comment text and reject either stale file.
marked_examples() {
  local -a dx=("$BASH" "$repo/dx" rename --workspace .)
  local path
  local -a refs=("$BASH" "$repo/dx" references --workspace . --all)
  mkdir marked
  cd marked
  cat > rack.dx <<'DX'
; @example
; ```dx
; (test "unit" (= (add-one 2) 3))
; ```
(export/fn add-one [(n i32/T)] i32/T (+ n 1))
DX
  cat > cart.dx <<'DX'
; @example
; ```dx
; (import rack :as bins)
; (test "pair" (= (bins/add-one 4) 5))
; ```
(fn idle [] unit/T ())
DX
  "$BASH" "$repo/dx" test rack.dx cart.dx | grep -Fx '2 passed, 0 failed, 0 file errors'
  printf '%s\n' '(import rack :as bins)' '(fn item [] i32/T (bins/add-one 4))' > order.dx
  "${dx[@]}" --all rack.dx 5 12 increment > plan.json
  "${refs[@]}" rack.dx 5 12 > refs.json
  "${dx[@]}" --all order.dx 2 25 increment | cmp - plan.json
  "${refs[@]}" order.dx 2 25 | cmp - refs.json
  "${dx[@]}" --all cart.dx 4 20 increment | cmp - plan.json
  "${refs[@]}" cart.dx --offset 68 | cmp - refs.json
  "${dx[@]}" --all rack.dx --offset 38 increment | cmp - plan.json
  "${refs[@]}" rack.dx 3 20 | cmp - refs.json
  "${dx[@]}" --review plan.json > reviewed
  grep -Fxq '4 edits in 3 files' reviewed
  grep -Fxq '+ (fn item [] i32/T (bins/increment 4))' reviewed
  grep -Fxq '+ ; (test "pair" (= (bins/increment 4) 5))' reviewed
  grep -Fxq '+ ; (test "unit" (= (increment 2) 3))' reviewed
  cp rack.dx saved-rack
  cp cart.dx saved-cart
  for path in rack cart; do
    sed 's/(test /(test  /' "saved-$path" >| "$path.dx"
    reject 1 --review plan.json
    reject 1 --apply plan.json
    sed 's/(test /(test  /' "saved-$path" | cmp - "$path.dx"
    cp "saved-$path" "$path.dx"
    cmp saved-rack rack.dx
    cmp saved-cart cart.dx
  done
  "${dx[@]}" --apply plan.json | grep -Fx 'Updated 3 files.'
  "$BASH" "$repo/dx" test rack.dx cart.dx | grep -Fx '2 passed, 0 failed, 0 file errors'

  # A nested loose module can work as an import without a runnable standalone example.
  mkdir sub
  printf '%s\n' '(import sub/demo)' '(fn show [] i32/T (demo/value))' > main.dx
  printf '%s\n' '(import rack)' '; @example' '; ```dx' '; (test "nested" (= (rack/increment 2) 3))' \
    '; ```' '(export/fn value [] i32/T (rack/increment 3))' > sub/demo.dx
  reject 1 --all rack.dx 5 12 add-one
  grep -Fq 'sub/demo.dx: cannot check marked examples' err
  cd "$work"
}
marked_examples

# A label and its argument can have the same spelling while only the label follows the parameter.
named_arguments() {
  local -a dx=("$BASH" "$repo/dx" rename --workspace .)
  local -a refs=("$BASH" "$repo/dx" references --workspace . --all)
  mkdir named
  cd named
  cat > offer.dx <<'DX'
; Returns the supplied value.
; @param x the original x
(export/fn echo [(x i32/T)] i32/T x)
(export "x" echo)
DX
  cat > main.dx <<'DX'
(import offer :as api)
(import std/cli)
(import std/text)
(fn main [] unit/T
  (let x 1 (let y 2 (cli/println (text/format (api/echo :x x))))))
DX
  cp offer.dx saved-offer
  cp main.dx saved-main
  "$BASH" "$repo/dx" run main.dx > before
  printf '1\n' | cmp - before
  "${refs[@]}" offer.dx 3 19 > refs.json
  "${refs[@]}" main.dx --select '(atom :x)' | cmp - refs.json
  grep -Fq '"parameterOf":"echo","name":"x"' refs.json
  "${dx[@]}" --all offer.dx 3 35 y > plan.json
  "${dx[@]}" --all main.dx --select '(atom :x)' y | cmp - plan.json
  "${dx[@]}" --review plan.json > reviewed
  grep -Fxq 'Rename parameter x of echo to y' reviewed
  grep -Fxq '4 edits in 2 files' reviewed
  grep -Fxq '+ ; @param y the original x' reviewed
  grep -Fq '(api/echo :y x)' reviewed
  if grep -Fq 'Automatic Wasm export' reviewed; then exit 1; fi
  sed 's/"parameterOf":"echo"/"parameterOf":"other"/' plan.json > stale.json
  reject 1 --apply stale.json
  cmp saved-offer offer.dx
  cmp saved-main main.dx
  "${dx[@]}" --apply plan.json | grep -Fx 'Updated 2 files.'
  sed 's/@param x/@param y/; s/(x i32\/T)/(y i32\/T)/; s/i32\/T x)/i32\/T y)/' saved-offer | cmp - offer.dx
  sed 's/:x x/:y x/' saved-main | cmp - main.dx
  "$BASH" "$repo/dx" run main.dx | cmp - before
  cd "$work"
}
named_arguments
