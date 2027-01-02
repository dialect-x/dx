#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-display.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > display.dx <<'DX'
(import std/cli)
(import std/text :as t)
(struct Count [(value i32/T)])
(fn describe [(count Count)] text/T
  (t/join (array/literal text/T "count" (t/of (get count value))) "="))
(impl t/Display Count (display describe))
(fn main [] unit/T
  (cli/println (t/join (array/literal text/T
    (t/of true) (t/of false) (t/of -2147483648) (t/of 2147483647)
    (t/of (i64/literal "-9223372036854775808")) (t/of (i64/literal "9223372036854775807"))
    (t/of "λ") (t/of (new Count 42)) (t/of (f64/literal 0.1))) "|")))
DX
"$repo/dx" run display.dx > out
printf '%s\n' 'true|false|-2147483648|2147483647|-9223372036854775808|9223372036854775807|λ|count=42|0.1' > expected-display
cmp expected-display out
cat > print.dx <<'DX'
(import std/cli)
(import std/text)
(import std/option)
(import std/result)
(struct Item [(label text/T)])
(global (mut calls) i32/T 0)
(fn render [(item Item)] text/T
  (do (global/set calls (+ (global/get calls) 1))
    (text/join (array/literal text/T (get item label) (text/of (global/get calls))) "")))
(impl text/Display Item (display render))
(fn some [(item Item)] (result/T (option/T Item) bool/T)
  (variant result/T Ok (variant option/T Some item)))
(fn main [] unit/T
  (do
    (cli/print (new Item "a"))
    (cli/eprint (new Item "b"))
    (cli/println (new Item "c"))
    (cli/eprintln (new Item "d"))
    (cli/println (global/get calls))
    (cli/eprint false)
    (cli/println (some (new Item "λ")))
    (cli/println (variant (option/T Item) None))
    (cli/eprintln (variant (result/T bool/T Item) Err (new Item "err")))
    (cli/println (array/literal (array/T Item)
      (array/literal Item)
      (array/literal Item (new Item "first") (new Item "second"))))
    (cli/println (global/get calls))))
DX
"$repo/dx" run print.dx > out 2> err
printf 'a1c3\n4\n(Ok (Some λ5))\nNone\n[[] [first7 second8]]\n8\n' > expected-print
printf 'b2d4\nfalse(Err err6)\n' > expected-eprint
cmp expected-print out
cmp expected-eprint err
cat > packed-display.dx <<'DX'
(import std/cli)
(import std/display)
(import std/text)
(struct Counter [(mut n i32/T)])
(global (mut renders) i32/T 0)
(fn render [(c Counter)] text/T
  (do (global/set renders (+ 1 (global/get renders))) (text/of (get c n))))
(impl text/Display Counter (display render))
(fn main [] unit/T
  (let/* [(c (new Counter 1))
    (values (array/literal display/T (display/of true) (display/of c) (display/of "λ")))]
    (do
      (cli/println (global/get renders))
      (set c n 42)
      (cli/println values)
      (set c n -7)
      (cli/println values)
      (cli/println (global/get renders)))))
DX
"$repo/dx" run packed-display.dx > out
printf '0\n[true 42 λ]\n[true -7 λ]\n2\n' > expected-packed-display
cmp expected-packed-display out
cat > numbers.dx <<'DX'
(import std/array)
(import std/cli)
(import std/result)
(import std/text)
(fn parse [(arg text/T)] (result/T i32/T text/T)
  (match (text/parse-i32 arg)
    ((None) (variant result/T Err arg))
    ((Some n) (variant result/T Ok n))))
(fn main [] unit/T
  (match (result/collect (array/map (cli/args) parse))
    ((Ok numbers) (cli/println (text/join (array/map numbers text/of-i32) ",")))
    ((Err arg) (do (cli/eprint arg) (cli/exit 1)))))
DX
"$repo/dx" build numbers.dx -o numbers.wasm
numbers=(wasmtime run -W gc=y,function-references=y,tail-call=y numbers.wasm)
"${numbers[@]}" > out
printf '\n' > expected-numbers
cmp expected-numbers out
[[ $("${numbers[@]}" 8 -3 8 0) == "8,-3,8,0" ]] || false
check_first_error() {
  local expected_error=$1 status=0
  shift
  "${numbers[@]}" "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || false
  [[ $(cat err) == "$expected_error" ]] || false
}
check_first_error first first bad
check_first_error bad 10 bad worse
cat > model.dx <<'DX'
(import std/text :as fmt)
(struct Details [(n i32/T)] :derive [fmt/Display])
(export/struct/opaque (Box A) [(item A)] :derive [fmt/Display])
(export/enum (Event A) (Stop) (Send text/T (Box A)) :derive [fmt/Display])
(export/fn message [] (Event i32/T)
  (variant _ Send "λ" (new Box 42)))
(export/fn describe [] text/T
  (fmt/of (new Details 7)))
DX
cat > derived.dx <<'DX'
(import std/cli)
(import model :as m)
(import std/list)
(import std/vector)
(fn main [] unit/T
  (do (cli/println (m/message))
    (cli/println (variant (m/Event i32/T) Stop))
    (cli/println (m/describe))
    (let values ((vector/create (list/T (m/Event i32/T))))
      (do (vector/push values (list/prepend (m/message) (list/empty)))
        (cli/println values)))))
DX
"$repo/dx" run derived.dx > out
printf '%s\n' '(Send λ (Box {item 42}))' 'Stop' '(Details {n 7})' '(vector (list (Send λ (Box {item 42}))))' > expected-derived
cmp expected-derived out
