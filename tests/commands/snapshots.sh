#!/usr/bin/env bash
# Checks the command's snapshots against the dX analysis library and original source bytes.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx snapshots.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd -P "$work" && pwd)
cd "$repo"
for name in calls bindings; do
  ./dx build --compiler "$compiler" --workspace . "tests/fixtures/snapshot/$name.dx" -o "$work/$name.wasm"
done
cd "$work"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y)
run() {
  local name=$1 expected=$2 command=$3 status=0
  shift 3
  "$repo/dx" "$command" --compiler "$compiler" "$@" >"$name.out" 2>"$name.err" || status=$?
  if [[ $status != "$expected" ]]; then cat "$name.err" >&2; exit 1; fi
  if (( expected )); then
    [[ ! -s $name.out ]] || false
  else
    [[ ! -s $name.err ]] || { cat "$name.err" >&2; exit 1; }
  fi
}
"${engine[@]}" calls.wasm schedule >schedule.dx
"${engine[@]}" calls.wasm timer >timer.dx
run sites 0 calls "$work/schedule.dx"
"${engine[@]}" calls.wasm check <sites.out
printf '\n(fn broken [] i32/T missing)' >>timer.dx
run broken 1 calls "$work/schedule.dx"
printf "%s:3:21: unbound name 'missing'\n" "$work/timer.dx" | cmp - broken.err
run extra 2 calls "$work/schedule.dx" extra
grep -q '^Usage: dx calls ' extra.err

"${engine[@]}" bindings.wasm locals >locals.dx
run bindings 0 bindings "$work/locals.dx"
"${engine[@]}" bindings.wasm check <bindings.out
run detailed 0 bindings --origins "$work/locals.dx"
"${engine[@]}" bindings.wasm origins <detailed.out
run twice 2 bindings --origins --origins "$work/locals.dx"
grep -q '^Usage: dx bindings ' twice.err
run simple 0 calls "$work/locals.dx"
run combined 0 calls --bindings "$work/locals.dx"
simple=$(<simple.out)
[[ $simple == *')' ]] || false
printf '%s %s)\n' "${simple%)}" "$(<bindings.out)" | cmp - combined.out
run missing 2 calls --bindings
cmp extra.err missing.err

printf '\n(fn broken [] i32/T missing)' >>locals.dx
run invalid 1 bindings "$work/locals.dx"
printf "%s:10:21: unbound name 'missing'\n" "$work/locals.dx" | cmp - invalid.err
run surplus 2 bindings "$work/locals.dx" extra
grep -q '^Usage: dx bindings ' surplus.err
"${engine[@]}" bindings.wasm shorthand >|locals.dx
run shorthand 0 bindings "$work/locals.dx"
"${engine[@]}" bindings.wasm fields <shorthand.out

# A named export can use a built-in spelling while a command must still reject it.
mkdir -p shop/src/ui shop/bin
echo '(library "shop" (source "src"))' >shop/lib.dx
echo '(export/fn select [] i32/T (let spare 0 (select 42 0 true)))' >shop/src/ui/menu.dx
cp shop/src/ui/menu.dx shop/bin/main.dx
menu=shop/src/ui/menu.dx
run imported 0 bindings --workspace . --as-module --origins "$menu"
run discovered 0 bindings --workspace . --find-library --origins "$menu"
cmp imported.out discovered.out
run external 1 bindings --workspace . --find-library shop/bin/main.dx
grep -Fq "'select' is reserved" external.err
printf '%s\n' check bindings 'calls --bindings' 'bindings --origins' check calls bindings |
  "$repo/dx" check --compiler "$compiler" --workspace . --find-library --stdio "$menu" >mixed
sed -n '1p;5p' mixed >checks
[[ $(grep -c "'select' is reserved" checks) == 2 ]] || false
sed '1d;5d' mixed >analyses
printf '%s\n' bindings 'calls --bindings' 'bindings --origins' calls bindings |
  "$repo/dx" check --compiler "$compiler" --workspace . --as-module --stdio "$menu" >named
[[ $(grep -c '"ok":true' named) == 5 ]] || false
cmp named analyses

# A directory change can add a second loose caller without touching any previously read file.
source "$repo/tests/stdio-session.sh"
mkdir -p loose/app/shared loose/shared
echo '(import shared/price)' >loose/app/main.dx
echo '(import shared/value) (export/fn price [] i32/T (value/amount))' >loose/app/shared/price.dx
echo '(export/fn amount [] i32/T 3)' >loose/app/shared/value.dx
echo '(export/fn amount [] i32/T 9)' >loose/shared/value.dx
start_timed_session 45 "$repo/dx" check --compiler "$compiler" --workspace loose --find-library --stdio loose/app/shared/price.dx
printf '%s\n' bindings >&3
IFS= read -r -t 15 initial <&4
[[ $initial == '{"ok":true,"bindings":'* ]] || false
echo '(import app/shared/price)' >loose/other.dx
printf '%s\n' bindings >&3
IFS= read -r -t 15 conflict <&4
[[ $conflict == '{"ok":false,'*'different import roots'* ]] || false
mv loose/other.dx loose/other.off
printf '%s\n' bindings >&3
expect_line "$initial" 15
mv loose/app/main.dx loose/app/main.off
printf '%s\n' bindings >&3
IFS= read -r -t 15 missing <&4
[[ $missing == '{"ok":false,'*'not found'* ]] || false
stop_session
