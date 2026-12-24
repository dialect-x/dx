#!/usr/bin/env bash
# Checks returned closures and multi-result callbacks in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/callback-fixture.sh"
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
  check_erasure "$name"
done

# A producer pays for construction once and the chosen callback runs only on demand.
{
  callback_events 7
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
