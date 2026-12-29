# Exercise the standalone compiler and the launcher against the same source graph.
[[ $kind == --compiler ]] || exit 2
repo=$PWD
work=$(cd -P "$work" && pwd)
if [[ $selected != /* ]]; then selected=$PWD/$selected; fi
build_checker
root=$work/'source project'
mkdir -p "$root"/{one,two,common,std}
cd -P "$root"
root=$PWD
main='(import one/math :as a) (import two/math :as b) (export/fn answer [] i32/T (+ (a/n) (b/n)))'
first='(import common/base :as c) (export/fn n [] i32/T (c/identity 20))'
printf %s "$main" >main.dx
printf %s "$first" >one/math.dx
printf %s '(import common/base :as c) (export/fn n [] i32/T (c/identity 22))' >two/math.dx
printf %s '(import std/order) (export/fn identity [(n i32/T)] i32/T (order/min n n))' >common/base.dx
printf %s 'this would fail if the embedded module were shadowed' >std/order.dx
printf %s '(' >unreachable.dx

query() {
  "${engine[@]}" --dir "$root::." --dir "$repo/std::std" "$selected" --std-preopen --entry "$1" "$2"
}
answer() {
  query main.dx module >|out.wasm
  "${engine[@]}" --preload "project=$root/out.wasm" "$work/check.wasm" "$1"
}
answer 42
printf %s "$main" >|main.dx
answer 42
printf %s '(export/fn n [] i32/T 11)' >|one/math.dx
answer 33
printf %s "$first" >|one/math.dx
printf %s '(import std/cli) (fn main [] unit/T (cli/exit 23))' >script.dx

expect_status() {
  local expected=$1 status=0
  shift
  "$@" >|"$work/out" 2>|"$work/err" || status=$?
  if [[ $status != "$expected" || -s $work/out ]]; then cat "$work/err" >&2; exit 1; fi
}
check=("$repo/dx" check --compiler "$selected")
shopt -s dotglob
printf '%s\0' * >"$work/before"
for file in main.dx script.dx; do
  expect_status 0 "${check[@]}" "$file"
  [[ ! -s $work/err ]] || exit 1
done
printf '%s\0' * | cmp - "$work/before"
expect_status 2 "${check[@]}" main.dx extra

invalid() {
  printf %s "$1" >|invalid-check.dx
  expect_status 1 query invalid-check.dx module
  printf 'invalid-check.dx:1:%s\n' "$2" | cmp - "$work/err"
  expect_status 1 "${check[@]}" invalid-check.dx
  printf '%s/invalid-check.dx:1:%s\n' "$root" "$2" | cmp - "$work/err"
}
invalid '(fn unused [] i32/T missing)' "21: unbound name 'missing'"
invalid '(fn f [] i32/T 0) (export "other" missing)' '35: unknown function missing'
invalid '(memory heap 1) (data heap 0 [(:i16 65536)])' '37: integer data outside the literal range'
invalid '(passive-data bytes [256])' '22: expected a byte in 0 through 255'

reject() {
  expect_status 1 query "$1" "${3-check}"
  printf '%s\n' "$2" | cmp - "$work/err"
}
printf %s '(import absent/target) (export/fn n [] i32/T 0)' >|one/math.dx
reject main.dx 'one/math.dx:1:1: absent/target.dx: not found'
reject missing.dx 'missing.dx: not found'
printf '\xff' >|one/math.dx
reject main.dx 'main.dx:1:1: one/math.dx: invalid UTF-8 at byte 0'
printf '; heading\r\n"🙂" )' >|one/math.dx
broken='one/math.dx:2:5: unexpected closing delimiter )'
reject main.dx "$broken"
expect_status 1 "${check[@]}" main.dx
printf '%s/%s\n' "$root" "$broken" | cmp - "$work/err"
reject main.dx "$broken" module
printf '; heading\r\n  "🙂\\u1G34"' >bad-escape.dx
reject bad-escape.dx 'bad-escape.dx:2:8: invalid string literal'
printf '\n  (fn' >open.dx
reject open.dx 'open.dx:2:3: unclosed delimiter, expected )'
printf '\n:' >|one/math.dx
reject main.dx "one/math.dx:2:1: expected a name after ':'"
printf %s '(import ../outside)' >invalid.dx
reject invalid.dx 'invalid.dx:1:1: invalid import'
