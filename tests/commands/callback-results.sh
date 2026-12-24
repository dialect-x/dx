#!/usr/bin/env bash
# Checks returned closures and multi-result callbacks in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf '%s' '(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(fn/private make [(flag bool/T)] (-> i32/T :effects [read]) :effects [tick]
  (let x (tick)
    (if flag (return (lambda [] (+ x (read)))) (lambda [] x))))
(fn run [(flag bool/T)] i32/T :effects [tick read] (apply (make flag)))
(fn skip [] i32/T :effects [tick] (do (make true) 0))' >producer.dx

printf '%s' '(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))
(import/fn tick "env" "tick" [] i32/T)
(fn/private local [] (pair/T i32/T i32/T) (pair/make 42 7))
(fn/private make [(flag bool/T)] (FnRef [i32/T i32/T] :effects [fetch]) :effects [tick]
  (do (tick) (if flag (return (ref/values fetch)) (ref/values local))))
(fn run [(flag bool/T)] i32/T :effects [tick fetch]
  (let p (apply (make flag)) (- (get p first) (get p second))))
(fn skip [] i32/T :effects [tick] (do (make true) 0))' >native-producer.dx

printf '%s' '(import std/option)
(import std/pair)
(import/values fetch "env" "fetch" [] (pair/T i32/T i32/T))
(import/fn tick "env" "tick" [] i32/T)
(fn/private make [(flag bool/T)] (option/T (FnRef [i32/T i32/T] :effects [fetch])) :effects [tick]
  (if flag (return (variant _ Some (ref/values fetch))) (do (tick) (variant _ None))))
(fn run [(flag bool/T)] i32/T :effects [tick fetch]
  (match (make flag)
    ((Some f) (let p (apply f) (- (get p first) (get p second))))
    ((None) 0)))
(fn skip [] i32/T :effects [tick] (do (make true) 0))' >optional-producer.dx

for name in producer native-producer optional-producer; do
  sed 's/ :effects \[[^]]*\]//g' "$name.dx" >"plain-$name.dx"
  for variant in "$name" "plain-$name"; do
    printf stream | "$repo/dx" build --compiler "$compiler" --module "$variant.dx" -o "$variant.wasm" 2>&1 | cmp - /dev/null
  done
  cmp "$name.wasm" "plain-$name.wasm"
done

# A producer pays for construction once and the chosen callback runs only on demand.
{
  cat <<'WAST'
(module $events
  (global $trace (mut i32) (i32.const 0))
  (func $mark (param $digit i32)
    ;; A third event in any one invocation is always an error.
    (if (i32.ge_u (global.get $trace) (i32.const 10)) (then unreachable))
    (global.set $trace (i32.add (i32.mul (global.get $trace) (i32.const 10)) (local.get $digit))))
  (func (export "tick") (result i32) (call $mark (i32.const 1)) i32.const 11)
  (func (export "read") (result i32) (call $mark (i32.const 2)) i32.const 7)
  (func (export "fetch") (result i32 i32) (call $mark (i32.const 3)) i32.const 21 i32.const 4)
  (func (export "take") (result i32)
    global.get $trace
    (global.set $trace (i32.const 0))))
(register "env" $events)
WAST
  binary_module producer
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run" (i32.const 0)) (i32.const 11))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run" (i32.const 1)) (i32.const 18))
(assert_return (invoke $events "take") (i32.const 12))
WAST
  binary_module native-producer
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run" (i32.const 0)) (i32.const 35))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run" (i32.const 1)) (i32.const 17))
(assert_return (invoke $events "take") (i32.const 13))
WAST
  binary_module optional-producer
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "run" (i32.const 0)) (i32.const 0))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run" (i32.const 1)) (i32.const 17))
(assert_return (invoke $events "take") (i32.const 3))
WAST
} >results.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y results.wast
