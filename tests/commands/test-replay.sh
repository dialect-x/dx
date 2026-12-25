#!/usr/bin/env bash
# Checks seed boundaries, generated properties and replay of reduced counterexamples.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
temp=${TMPDIR:-/tmp}
if [[ $temp != /* ]]; then temp=$PWD/$temp; fi
work=$(mktemp -d "$temp/dx replay tests.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/suite"
cd -P "$work/suite"
export DX_COMPILER=$compiler DX_CACHE_DIR="$work/cache"

request() {
  local expected=$1 status=0
  shift
  # Capture stdout and stderr through pipes and give the test immediate EOF.
  printf '' | { "$repo/dx" test "$@" 2>&1 >&3 | cat >|../err; } 3>&1 | cat >|../out || status=$?
  if [[ $status != "$expected" ]]; then cat ../out ../err >&2; exit 1; fi
  if (( !status )); then [[ ! -s ../err ]]; fi
}

replay() {
  local seed=$1
  grep -Fxq "  case 1 of 100, replay with --seed $seed --cases 1" ../err
  sed 's/case 1 of 100/case 1 of 1/' ../err >|../expected
  request 1 --seed "$seed" --cases 1 a.test.dx
  cmp ../expected ../err
}

# Seed arithmetic wraps at the signed boundary and every case gets fresh globals.
printf '%s' '(global (mut seen) i32/T 0)
(test "isolated" [n] (do (global/set seen (+ (global/get seen) 1)) (= (global/get seen) 1)))
(test "outside" [seed]
  (= seed 2147483647))
(test "throws" [seed] (if (= seed 3) (trap) true))
(test "single" true)' >a.test.dx
request 1 --cases 5 --seed 2147483647 a.test.dx
printf '%s\n' 'ok a.test.dx · isolated (5 cases)' 'ok a.test.dx · throws (5 cases)' 'ok a.test.dx · single' \
  '3 passed, 1 failed, 0 file errors' | cmp - ../out
printf '%s\n' 'a.test.dx:4:3: FAIL outside (returned false)' '  (= seed 2147483647)' \
  '  expected: 2147483647' '    actual: -2147483648' \
  '  case 2 of 5, replay with --seed -2147483648 --cases 1' | cmp - ../err
sed 's/case 2 of 5/case 1 of 1/' ../err >../expected
request 1 --filter outside --seed -2147483648 --cases 1 a.test.dx
cmp ../expected ../err
request 0 --filter outside --seed 2147483647 --cases 1 a.test.dx
printf 'ok a.test.dx · outside (1 case)\n1 passed, 0 failed, 0 file errors\n' | cmp - ../out
request 1 --filter throws a.test.dx
grep -Fxq '  case 4 of 100, replay with --seed 3 --cases 1' ../err
request 0 --list --filter outside a.test.dx
printf 'a.test.dx:4:3 outside\n' | cmp - ../out
invalid() {
  local min=1
  if [[ $1 == --seed ]]; then min=-2147483648; fi
  request 2 "$@"
  [[ ! -s ../out ]]
  printf '%s expects an integer in %s..2147483647\n' "$1" "$min" | cmp - ../err
}
invalid --seed 2147483648
invalid --seed -2147483649
invalid --seed
invalid --cases 0
invalid --cases 1.5
invalid --jobs 0
invalid --jobs 1.5
invalid --jobs

printf '%s' '(import std/gen)
(import std/equal)
(import std/text)
(test "generated" [seed]
  (equal/same (gen/sample (gen/array (gen/below 8) 4) seed) (array/literal i32/T)))' >|a.test.dx
request 1 a.test.dx
grep -Eq 'actual: "\[4 [0-7] [0-7]\]"' ../err
replay 0

printf '%s' '(import std/array)
(import std/byte-array)
(import std/equal)
(import std/gen)
(import std/iter)
(import std/shrink)
(import std/text)

(fn/private round-trip [(items (array/T i32/T))] (array/T i32/T)
  (array/of-iter (iter/of-byte-array (byte-array/of-array items))))

(fn/private lossless [(items (array/T i32/T))] bool/T
  (equal/same (round-trip items) items))

(test "byte round trip" [seed]
  (let items (get (shrink/sample (gen/array (gen/integer 0 1024) 16) seed
    (shrink/array shrink/integer) lossless) value)
    (equal/same (round-trip items) items)))' >|a.test.dx
request 1 a.test.dx
IFS= read -r -d '' diagnostic <../err || :
[[ $diagnostic == *$'expected: "[256]"\n    actual: "[0]"'* ]]
replay 0

printf '%s' '(import std/array)
(import std/equal)
(import std/gen)
(import std/shrink)
(import std/text)

(fn/private empty [] i32/T -1)
(fn/private step [(stored i32/T) (op i32/T)] (shrink/Step i32/T text/T)
  (if (>= op 0) (variant _ Next op)
    (if (< stored 0) (variant _ Invalid)
      (if (= stored (i32/& stored 255)) (variant _ Next stored)
        (variant _ Fail "byte loss")))))

(test "store and load" [seed]
  (let/* [
    (ops (array/literal _ 7 (gen/sample (gen/integer 256 4096) seed) -1 4))
    (r (shrink/trace ops empty step shrink/integer))
    (failure (match (get r outcome)
      ((Passed) (array/literal i32/T))
      (_ (get r value))))]
    (equal/same failure (array/literal i32/T))))' >|a.test.dx
request 1 --seed 37 a.test.dx
IFS= read -r -d '' diagnostic <../err || :
[[ $diagnostic == *$'expected: "[]"\n    actual: "[256 -1]"'* ]]
replay 37
