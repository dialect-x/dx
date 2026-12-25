#!/usr/bin/env bash
# Checks iterator, ordering and forwarded effects in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf stream >stdin

check_output() {
  local expected=$1 mode=$2
  shift 2
  "$repo/dx" "$mode" --compiler "$compiler" "$@" <stdin 2>diagnostic | cmp - <(printf '%s' "$expected")
  cmp diagnostic /dev/null
  rm diagnostic
}

compare_builds() {
  local name=$1 variant
  shift
  sed 's/ :effects \[[^]]*\]//g' "$name.dx" >"plain-$name.dx"
  grep -Fq ' :effects [' "$name.dx"
  for variant in "$name" "plain-$name"; do
    check_output '' build "$@" "$variant.dx" -o "$variant.wasm"
  done
  cmp "$name.wasm" "plain-$name.wasm"
}

reject_effect() {
  local name=$1 position=$2 path=$3 mode status
  shift 3
  for mode in "$@"; do
    status=0
    "$repo/dx" "$mode" --compiler "$compiler" "$name.dx" </dev/null >"$name.$mode.out" 2>"$name.$mode.err" || status=$?
    [[ $status == 1 && ! -s $name.$mode.out ]]
    printf '%s:%s: cannot verify :effects []: %s\n' "$PWD/$name.dx" "$position" "$path" | cmp - "$name.$mode.err"
  done
}

printf '%s' '(import std/iter)
(fn sum [] i32/T :effects []
  (iter/fold (iter/range 0 10) 0 (lambda [total item] (+ total item))))' >range.dx
printf '%s' '(import std/iter)
(fn sum [] i32/T :effects []
  (let items (iter/scan (iter/range 1 5) 0 (lambda [total n] (+ total n)))
    (iter/fold items 0 (lambda [total n] (+ total n)))))' >scan.dx
(cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/function-imports.dx -o "$work/imports.wasm")
for name in range scan; do
  compare_builds "$name" --module
  wasmtime run imports.wasm <"$name.wasm" | cmp - /dev/null
  check_output $'(effects)\n' effects "plain-$name.dx" sum
done
{
  binary_module range
  echo '(assert_return (invoke "sum") (i32.const 45))'
  binary_module scan
  echo '(assert_return (invoke "sum") (i32.const 20))'
} >iterators.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y iterators.wast

printf '%s' '(import std/array)
(import std/cli)
(import std/order)
(import std/datetime)
(import std/tzif)
(import std/zoned)
(import std/timestamp)
(import std/result)
(fn resolve [(zone tzif/T) (wall datetime/T)] (result/T text/T zoned/Error) :effects []
  (result/map (zoned/try-resolve zone wall) timestamp/format))
(fn search [(xs (array/T i32/T))] i32/T :effects []
  (array/upper-bound xs 3))
(fn main [] unit/T (cli/print (search (array/literal i32/T 1 3 3 4))))' >ordered.dx
check_output 3 run ordered.dx
{
  printf '%s' '(import std/equal)
'
  cat ordered.dx
  printf '%s' '
(struct Item [(value i32/T)] :derive [equal/Eq])
(import/fn signal "host" "signal" [] unit/T)
(fn compare [(a Item) (b Item)] order/T
  (do (signal) (order/compare (get a value) (get b value))))
(impl order/Ord Item (compare compare))
(fn bad [(xs (array/T Item))] i32/T :effects []
  (array/upper-bound xs (new Item 3)))'
} >ordered-host.dx
reject_effect ordered-host 20:37 \
  'bad -> array/upper-bound -> array/upper-bound-with -> array/bound-range -> order/compare -> compare -> signal -> host.signal' check build

printf '%s' '(import std/cli)
(fn (invoke A) [(f (-> A A)) (x A)] A :effects [(call f)]
  (let alias f (alias x)))
(fn (forward A) [(g (-> A A)) (x A)] A :effects [(call g)]
  (invoke g x))
(fn inc [(x i32/T)] i32/T (+ x 1))
(fn edit [] i32/T :effects [] (forward inc 41))
(fn main [] unit/T (cli/print (edit)))' >delegation.dx
check_output $'(-> A A)\n' type delegation.dx 2 55
check_output "$PWD/delegation.dx:2:18"$'\n' definition delegation.dx 2 55
check_output 42 run delegation.dx
compare_builds delegation

printf '%s' '(import std/cli)
(struct (Hooks A) [(run (-> A A)) (unused (-> A A))])
(fn (invoke A) [(h (Hooks A)) (x A)] A :effects [(call (get h run))]
  (apply (get h run) x))
(fn inc [(n i32/T)] i32/T (+ n 1))
(fn edit [] i32/T :effects [] (invoke (new Hooks inc inc) 41))
(fn main [] unit/T (cli/print (edit)))' >projection.dx
check_output '(effects
  (callback "h" "run" (path "invoke")))
' effects projection.dx invoke
check_output 42 run projection.dx
compare_builds projection

printf '%s' '(import std/cli)
(fn invoke [(f (-> text/T text/T)) (s text/T)] text/T :effects [(call f)] (f s))
(fn forward [(g (-> text/T text/T)) (s text/T)] text/T :effects [(call g)] (invoke g s))
(fn read [(path text/T)] text/T
  (match (cli/read-file-text path) ((Ok s) s) (_ "")))
(fn edit [] text/T :effects [] (forward read "input"))
(fn main [] unit/T ())' >forward.dx
read_path='cli/read-file-text -> cli/read-file-text-at -> cli/open-file -> cli/path-open -> wasi_snapshot_preview1.path_open'
reject_effect forward 6:20 "edit -> forward -> invoke -> read -> $read_path" check build

printf '%s' '(import std/cli)
(import std/text)
(trait Edit (edit [Self] text/T))
(impl Edit text/T (edit change))
(fn change [(s text/T)] text/T (text/replace s "a" "b"))
(fn run [(s text/T)] text/T :effects [] (method Edit edit s))
(fn main [] unit/T (cli/print (run "abc")))' >trait-edit.dx
check_output bbc run trait-edit.dx
sed 's|(text/replace s "a" "b")|(match (cli/read-file-text s) ((Ok value) value) (_ ""))|' trait-edit.dx >trait-read.dx
reject_effect trait-read 6:29 "run -> change -> $read_path" check
