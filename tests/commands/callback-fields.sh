#!/usr/bin/env bash
# Checks callback fields, enum payloads and constructor aliases in an external project.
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
(struct Hooks [(run (-> i32/T :effects [read]))])
(fn/private make [] Hooks :effects [tick]
  (let x (tick) (new Hooks (lambda [] (+ x (read))))))
(fn/private invoke [(h Hooks)] i32/T :effects [read]
  (let {run f} h (f)))
(fn skip [] i32/T :effects [tick] (do (make) 0))
(fn run [] i32/T :effects [read tick] (invoke (make)))
(fn replace [] i32/T :effects [read tick] (invoke (with (make) {run read})))' >field-producer.dx

printf '%s' '(import std/option)
(import/fn read "env" "read" [] i32/T)
(struct Hooks [(run (option/T (-> i32/T :effects [read])) :optional)
  (native (option/T (FnRef i32/T :effects [read])) :default (variant _ None))])
(fn/private make [(n i32/T)] Hooks :effects []
  (new Hooks {run (lambda [] (+ n (read)))}))
(fn/private invoke [(h Hooks)] i32/T :effects [read]
  (+ (match (get h run) ((Some f) (f)) ((None) 0))
    (match (get h native) ((Some g) (apply g)) ((None) 0))))
(fn skip [] i32/T :effects [] (do (make 9) 0))
(fn absent [] i32/T :effects [read] (invoke (new Hooks {})))
(fn run [] i32/T :effects [read] (invoke (make 9)))
(fn replace [] i32/T :effects [read]
  (invoke (with (make 9) {run (variant _ None) native (variant _ Some (ref/func read))})))' >optional-fields.dx

printf '%s' '(import std/option)
(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(struct Hooks [(mut run (-> i32/T :effects [read]))
  (mut native (option/T (FnRef i32/T :effects [tick])) :optional)])
(fn/private install [(h Hooks) (n i32/T)] unit/T :effects []
  (let alias h
    (do
      (set alias run (lambda [] (+ n (read))))
      (set alias native (variant _ Some (ref/func tick))))))
(fn run [] i32/T :effects [read tick]
  (let h (new Hooks {run (lambda [] 1)})
    (do
      (install h 3)
      (let {run f native opt} h
        (do
          (set h run (lambda [] 4))
          (set h native (variant _ None))
          (+ (f) (+ (apply (get h run)) (match opt ((Some g) (apply g)) ((None) 0)))))))))
(fn skip [] i32/T :effects []
  (do (install (new Hooks {run (lambda [] 1)}) 2) 0))' >field-writes.dx

printf '%s' '(import/fn read "env" "read" [] i32/T)
(import/fn tick "env" "tick" [] i32/T)
(enum Event (Run (-> i32/T :effects [read]) (FnRef i32/T :effects [tick])) (Idle))
(fn/private make [(n i32/T)] Event :effects []
  (variant _ Run (lambda [] (+ n (read))) (ref/func tick)))
(fn/private pass [(k (-> (-> i32/T :effects [read]) (FnRef i32/T :effects [tick]) Event))] Event
  (k read (ref/func tick)))
(fn/private use [(e Event)] i32/T :effects [read tick]
  (match e
    ((Run f g) (+ (f) (apply g)))
    ((Idle) 0)))
(fn skip [] i32/T :effects [] (do (make 3) 0))
(fn run [] i32/T :effects [read tick] (use (make 3)))
(fn forward [] i32/T :effects [read tick] (use (pass (variant/fn Event Run))))' >payload.dx

printf '%s' '(import/fn read "env" "read" [] i32/T)
(enum (Event A) (Run A (-> i32/T :effects [read])) (Idle))
(fn/private (use A) [(e (Event A))] i32/T :effects [read]
  (match e ((Run _ f) (f)) ((Idle) 0)))
(fn/private pass [(k (-> i32/T (-> i32/T :effects [read]) (Event i32/T)))] (Event i32/T)
  (k 3 read))
(fn skip [] i32/T :effects []
  (let make (variant/fn (Event i32/T) Run)
    (do (make 1 (lambda [] (read))) 0)))
(fn run [] i32/T :effects [read]
  (let/* [
    (make (variant/fn Event Run))
    (alias make)
    (first (make true (lambda [] 2)))
    (second (apply alias 1 read))
    (third (pass alias))]
    (+ (use first) (+ (use second) (use third)))))' >constructor-aliases.dx

printf '%s' '(import std/option :as o)
(import/fn read "env" "read" [] i32/T)
(type/alias Hook (o/T (o/T (o/T (FnRef i32/T :effects [read])))))
(struct State [(mut hook Hook)])
(enum Action (Set Hook))
(fn/private make [] Hook :effects []
  (variant _ Some (variant _ Some (variant _ Some (ref/func read)))))
(fn/private invoke [(state State)] i32/T :effects [read]
  (match (get state hook)
    ((Some (Some (Some f))) (apply f))
    (_ 0)))
(fn/private update [(state State) (action Action)] unit/T :effects []
  (match action ((Set value) (set state hook value))))
(fn root [] i32/T :effects [read]
  (let/* [
    (state (new State (variant _ None)))
    (alias state)
    (_ (update state (variant Action Set (make))))
    (n (invoke alias))
    (_ (update alias (variant Action Set (variant _ Some (variant _ None)))))]
    (+ n (invoke state))))' >nested-hook.dx

for name in field-producer optional-fields field-writes payload constructor-aliases nested-hook; do
  check_erasure "$name"
done

reject_export() {
  local name=$1 position=$2 status=0
  local args=(check --compiler "$compiler" "$name.dx")
  if [[ $3 == module ]]; then
    args=(build --compiler "$compiler" --module "$name.dx" -o "$name.wasm")
  fi
  "$repo/dx" "${args[@]}" </dev/null >"$name.out" 2>"$name.err" || status=$?
  [[ $status == 1 && ! -s $name.out ]]
  printf '%s:%s: cannot export a function with checked callback fields or payloads\n' "$PWD/$name.dx" "$position" | cmp - "$name.err"
}

explicit_export() {
  local name=$1 source=$2 function=$3
  { cat "$source.dx"; printf '\n(export "%s" %s)' "$function" "$function"; } >"$name.dx"
  reject_export "$name" "$4" check
}

explicit_export export-field field-producer invoke 11:18
explicit_export export-payload payload use 15:15
explicit_export export-nested nested-hook update 22:18
sed 's|fn/private invoke|fn invoke|' field-producer.dx >public-field.dx
sed 's|fn/private use|fn use|' payload.dx >public-payload.dx
{
  cat field-producer.dx
  printf '%s' '
(fn inspect [(data byte-array/T) (hooks Hooks)] i32/T :effects [read]
  (+ (byte-array/length data) (invoke hooks)))'
} >byte-field.dx
reject_export public-field 6:5 module
reject_export public-payload 8:5 module
reject_export byte-field 11:5 module

{
  callback_events 7
  binary_module field-producer
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 1))
(assert_return (invoke "run") (i32.const 18))
(assert_return (invoke $events "take") (i32.const 12))
(assert_return (invoke "replace") (i32.const 7))
(assert_return (invoke $events "take") (i32.const 12))
WAST
  binary_module optional-fields
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "absent") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "run") (i32.const 16))
(assert_return (invoke $events "take") (i32.const 2))
(assert_return (invoke "replace") (i32.const 7))
(assert_return (invoke $events "take") (i32.const 2))
WAST
  binary_module field-writes
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "run") (i32.const 25))
(assert_return (invoke $events "take") (i32.const 21))
WAST
  binary_module payload
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "run") (i32.const 21))
(assert_return (invoke $events "take") (i32.const 21))
(assert_return (invoke "forward") (i32.const 18))
(assert_return (invoke $events "take") (i32.const 21))
WAST
  binary_module constructor-aliases
  cat <<'WAST'
(assert_return (invoke "skip") (i32.const 0))
(assert_return (invoke $events "take") (i32.const 0))
(assert_return (invoke "run") (i32.const 16))
(assert_return (invoke $events "take") (i32.const 22))
WAST
} >fields.wast

{
  callback_events 42
  binary_module nested-hook
  cat <<'WAST'
(assert_return (invoke "root") (i32.const 42))
(assert_return (invoke $events "take") (i32.const 2))
WAST
} >nested.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y fields.wast nested.wast
