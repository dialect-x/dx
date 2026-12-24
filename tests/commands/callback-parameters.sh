#!/usr/bin/env bash
# Checks bounded callback parameters and higher-order arguments in an external project.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/callback-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

printf '%s' '(fn/private invoke [(f (-> i32/T :effects []))] i32/T :effects [] (f))
(fn run [(n i32/T)] i32/T (invoke (lambda [] (+ n 1))))' >constrained.dx
printf '%s' '(fn/private invoke [(f (-> i32/T :effects []))] i32/T (f))
(fn/private pass [(k (-> (-> i32/T :effects []) i32/T)) (n i32/T)] i32/T
  (apply k (lambda [] (+ n 1))))
(fn run [(n i32/T)] i32/T (pass invoke n))' >higher.dx

sed 's/ :effects \[\]//g' constrained.dx >ordinary.dx
sed 's/(invoke (lambda \[\] (+ n 1)))/(let local invoke (apply local (lambda [] (+ n 1))))/' constrained.dx >alias.dx
sed 's|(invoke (lambda \[\] (+ n 1)))|(let (local (-> (-> i32/T :effects []) i32/T)) invoke (local (lambda [] (+ n 1))))|' ordinary.dx >strengthened.dx
if grep -Fq ':effects' ordinary.dx; then
  echo 'Expected the ordinary callback to have no effect annotations' >&2
  exit 1
fi
grep -Fq '(let local invoke (apply local ' alias.dx
grep -Fq '(let (local (-> (-> i32/T :effects []) i32/T)) invoke ' strengthened.dx
build_callback constrained
for name in ordinary alias strengthened; do
  build_callback "$name"
  cmp constrained.wasm "$name.wasm"
done
check_erasure higher

bounded='cannot export a function requiring a bounded callback'
{ cat higher.dx; printf '\n(export "pass" pass)'; } >export-helper.dx
reject_callback export-helper 5:16 check "$bounded"
sed 's|fn/private|fn|' constrained.dx >public.dx
reject_callback public 1:5 module "$bounded"
{ cat constrained.dx; printf '\n(export "call" invoke)'; } >explicit.dx
reject_callback explicit 3:16 check "$bounded"
{
  printf '%s\n' '(import/fn read "env" "read" [] i32/T)'
  cat constrained.dx
  printf '\n(test "unsafe" (= (invoke read) 42))'
} >bad-callback.test.dx
reject_callback bad-callback.test 4:27 check \
  "callback argument 'f' must be host-independent: cannot verify :effects []: dx.test:unsafe -> read -> env.read"

permitted() {
  local mode=$1 name=$2 kind=$3 argument=$4 call=$5 position=4:15
  local modifier=:optional supplied=$argument
  if [[ $mode == required ]]; then
    printf '%s' "(import/fn read \"env\" \"read\" [] i32/T)
(fn/private use [(f ($kind i32/T :effects [read]))] i32/T :effects [read] $call)
(fn run [] i32/T :effects [read] (use $argument))" >"$name.dx"
  else
    name=$mode-$name
    position=6:15
    if [[ $mode == default ]]; then
      modifier=':default (variant _ None)'
      supplied="(variant option/T Some $argument)"
    fi
    printf '%s' "(import std/option)
(import/fn read \"env\" \"read\" [] i32/T)
(fn/private use [(callback (option/T ($kind i32/T :effects [read])) $modifier)] i32/T :effects [read]
  (match callback ((Some f) $call) ((None) 0)))
(fn run [] i32/T :effects [read] (+ (use) (use :callback $supplied)))" >"$name.dx"
  fi
  if [[ $mode == default ]]; then
    # Pass None explicitly to compare the default with its expansion.
    sed 's/ :effects \[read\]//g;s/ :default (variant _ None)//;s|(use)|(use (variant option/T None))|' "$name.dx" >"plain-$name.dx"
    grep -Fq '(use (variant option/T None))' "plain-$name.dx"
    build_callback "$name"
    build_callback "plain-$name"
    cmp "$name.wasm" "plain-$name.wasm"
  else
    check_erasure "$name"
  fi
  { cat "$name.dx"; printf '\n(export "use" use)'; } >"export-$name.dx"
  reject_callback "export-$name" "$position" check "$bounded"
  binary_module "$name"
  cat <<'WAST'
(assert_return (invoke "run") (i32.const 42))
(assert_return (invoke $events "take") (i32.const 2))
WAST
}

{
  for name in constrained higher; do
    binary_module "$name"
    echo '(assert_return (invoke "run" (i32.const 41)) (i32.const 42))'
  done
  callback_events 42
  for mode in required optional default; do
    permitted "$mode" permitted '->' read '(f)'
  done
  for mode in required optional default; do
    permitted "$mode" native-permitted FnRef '(ref/func read)' '(apply f)'
  done
} >parameters.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y parameters.wast
