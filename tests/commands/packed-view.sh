#!/usr/bin/env bash
# Checks packed views, method calls and their source locations.
set -euo pipefail
source "$(dirname -- "$0")/project-fixture.sh"
fixtures=$repo/tests/fixtures
client=$work/main.dx
cp "$fixtures/packed-method/"*.dx "$work/"

invoke() {
  local expected=$1 mode=$2 status=0
  shift 2
  "$repo/dx" "$mode" --compiler "$compiler" "$@" </dev/null > "$work/out" 2> "$work/err" || status=$?
  if [[ $status != "$expected" ]]; then
    cat "$work/out" "$work/err" >&2
    echo "$mode $* returned $status, expected $expected" >&2
    exit 1
  fi
}

invoke 0 test "$fixtures"/{packed-view,bound-method,method-reference,persistent-cursor}.dx
grep -Fq '42 passed, 0 failed' "$work/out"
grep -Fq 'explicit method arguments select a result without context and preserve receiver inference' "$work/out"
invoke 0 test "$client"
grep -Fq '13 passed, 0 failed' "$work/out"
grep -Fq 'a method specialization keeps distinct type aliases across imports' "$work/out"
invoke 0 effects "$client" pick
printf '%s\n' '(effects' '  (method/ref "c/Select" "first" "S" (types "i32/T" "bool/T") (path "pick")))' | cmp - "$work/out"

source "$repo/tests/release-loop.sh"
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
PATH="$repo:$PATH" DX_COMPILER="$compiler" check_order_example
PATH="$repo:$PATH" DX_COMPILER="$compiler" check_outbox_example

# Keep each session open while only the imported method implementation changes.
check_order_edits() (
  cd -P -- "$work/order example"
  work=$PWD
  source "$repo/tests/stdio-session.sh"
  cat > client.dx <<'DX'
(import std/cli)
(import order)

; Reads the sequence of store operations.
(import/fn history "shop" "history" [] i32/T)

; Confirms a purchase through the imported implementation.
(export/fn submit [] i32/T (order/commit))

; Leaves one order open and confirms a second one.
(fn main [] unit/T
  (do
    (order/begin-order)
    (submit)
    (cli/println (history))))
DX
  # Pad the shorter name so both edits preserve the length and modification time.
  sed 's/(do (record) /(do (record ) /' order.dx > original
  sed 's/(do (record ) /(do (reserve) /' original > changed
  sed 's/^    (reserve)$/    (record )/' original > invalid
  edit_order() {
    cat "$1" >| order.dx
    [[ $(wc -c < order.dx) -eq $(wc -c < original) ]] || exit 1
    touch -r original order.dx
  }
  request() {
    printf '%s\n' "$1" >&3
    expect_line "$2" 20
  }
  denied='{"ok":false,"diagnostic":"'"$PWD"'/order.dx:44:34: cannot verify :effects [reserve]: begin-order -> order -> purchase -> record -> shop.record"}'
  # Changing only the delayed call changes both the imports and the shortest path to reserve.
  start_timed_session 90 "$repo/dx" check --compiler "$compiler" --stdio client.dx
  for version in original changed invalid original; do
    edit_order "$version"
    if [[ $version == invalid ]]; then
      request 'effects submit' "$denied"
      continue
    fi
    request 'type 8 34' '{"ok":true,"type":"(-> i32/T)"}'
    request 'definition 8 34' '{"ok":true,"definition":"'"$PWD"'/order.dx:48:12"}'
    if [[ $version == changed ]]; then
      request 'effects submit' '{"ok":true,"effects":"(effects\n  (import/fn \"shop\" \"reserve\" (path \"submit\" \"order/commit\" \"order/reserve\")))"}'
    else
      request 'effects submit' '{"ok":true,"effects":"(effects\n  (import/fn \"shop\" \"record\" (path \"submit\" \"order/commit\" \"order/record\"))\n  (import/fn \"shop\" \"reserve\" (path \"submit\" \"order/commit\" \"order/order\" \"order/purchase\" \"order/reserve\")))"}'
    fi
  done
  stop_session

  # The build worker must keep the last good output on error and recover on the same pipes.
  start_timed_session 90 "$repo/dx" build --compiler "$compiler" --stdio client.dx -o client.wasm
  for version in original changed invalid original; do
    edit_order "$version"
    if [[ $version == invalid ]]; then
      request build "$denied"
      cmp saved.wasm client.wasm
      continue
    fi
    request build '{"ok":true}'
    if [[ $version == changed ]]; then
      cp client.wasm saved.wasm
      events=111
    else
      events=112
    fi
    expect "$events" wasmtime run --preload shop=shop.wasm client.wasm
  done
  stop_session
)
check_order_edits

query() {
  invoke 0 "$1" "$client" "$2" "$3"
  printf '%s\n' "$4" | cmp - "$work/out"
}

# The CLI counts offsets in UTF-16 code units.
factory=$(python3 -I -c 'import pathlib, sys
source = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
print(len(source[:source.index("maybe-parse _)")].encode("utf-16-le")) // 2)' "$client")
method='maybe-parse '
query type --offset "$((factory + ${#method}))" 'i32/T'
query definition --offset "$factory" "$work/api.dx:7:22"
query type 60 32 '(-> (view/Cursor i32/T) (result/T (maybe/T (pair/T i32/T (view/Cursor i32/T))) bool/T))'
query type 51 32 '(-> (view/Cursor i32/T) (maybe/T (pair/T i32/T (view/Cursor i32/T))))'
query type 41 38 '(-> (view/Cursor i32/T) (maybe/T (view/Cursor i32/T)))'
query definition 41 38 "$work/trail.dx:2:22"
query type 7 8 '(c/Cursor i32/T)'
query type 7 29 '(-> (c/Cursor i32/T) (c/Cursor i32/T))'
query definition 7 29 "$work/api.dx:1:21"
query type 10 8 '(-> (c/Cursor i32/T))'
query type 10 36 '(-> (c/Cursor i32/T))'
query definition 10 36 "$work/api.dx:1:21"
query type 15 8 i32/T
query type 15 42 '(-> i32/T i32/T)'
query definition 15 42 "$work/api.dx:4:22"
query type 18 8 '(-> i32/T i32/T)'
query type 18 34 '(-> i32/T i32/T)'
query definition 18 34 "$work/api.dx:4:22"
query type 21 40 i32/T
query type 21 35 '(-> i32/T i32/T)'
query definition 21 35 "$work/api.dx:1:21"
query type 24 37 i32/T
query type 24 32 '(-> i32/T i32/T i32/T)'
query definition 24 32 "$work/api.dx:4:22"
query type 28 45 '(-> i32/T)'
query type 28 50 i32/T
query definition 28 45 "$work/api.dx:5:21"

# The grant and the call name the inherited method and resolve each argument in the client.
query type 77 13 '(-> i32/T :effects [(call (method/ref c/Select (first i32/T bool/T) S))])'
for site in '77 79' '78 28'; do
  read -r line column <<< "$site"
  query type "$line" "$column" '(-> i32/T bool/T i32/T)'
  query definition "$line" "$column" "$work/api.dx:10:24"
  query type "$line" "$((column + 6))" i32/T
  query definition "$line" "$((column + 6))" "$client:71:14"
  query type "$line" "$((column + 12))" bool/T
  query definition "$line" "$((column + 12))" "$work/api.dx:9:14"
done
query type 81 34 '(-> i32/T i32/T)'
query definition 81 34 "$work/api.dx:4:22"
query type 81 39 i32/T
query definition 81 39 "$client:71:14"

reject() {
  local file=$work/$1.dx
  (set -C; printf '%s' "$3" > "$file")
  invoke 1 check "$file"
  if ! grep -Eq -- "$2" "$work/err"; then
    echo "Expected $2 for $1" >&2
    cat "$work/err" >&2
    exit 1
  fi
}

reject imported-grant 'cannot verify :effects .*pick -> trait method \(first i32/T bool/T\) on S in c/Select' \
  '(import api :as c)
(type/alias Count i32/T)
(fn (pick (S c/Choose)) [] Count :effects [(call (method/ref c/Choose (first Count Count) S))]
  (method/static c/Choose (first Count c/Count) S 42 true))'
reject imported-call "argument 2 of 'first' expects i32/T, got bool/T" \
  '(import api :as c)
(type/alias Count i32/T)
(fn (pick (S c/Choose)) [] Count
  (method/static c/Choose (first Count Count) S 42 true))'
reject receiver-annotation ":3:17: expected bool/T in type argument, got i32/T" \
  '(import std/order)
(fn bad [] i32/T
  (let (f (-> _ bool/T i32/T)) (method/ref order/Ord min _)
    (f 42 17)))'
reject receiver-static "method make requires i32/T to implement Make" \
  '(trait Make (make [i32/T] Self :static))
(fn bad [] i32/T (apply (method/ref Make make _) 42))'
reject factory-no-context "cannot infer method receiver type" \
  '(trait Make (make [i32/T] Self :static))
(fn wrap [(n i32/T)] i32/T n)
(impl Make i32/T (make wrap))
(fn bad [] unit/T (let value (apply (method/ref Make make _) 42) ()))'
reject factory-wrong-wrapper "cannot infer method receiver type" \
  '(import api)
(import other :as o)
(fn bad [] (-> i32/T (o/T i32/T)) (method/ref api/Child maybe-parse _))'
reject factory-missing-result "cannot infer method receiver type" \
  '(import api)
(fn bad [] unit/T (let parse (method/ref api/Child maybe-parse _) ()))'
reject factory-conflicting-results "function result expects .*bool/T.*got .*i32/T i32/T" \
  '(import std/pair)
(trait Make (make [] (pair/T Self Self) :static))
(fn twice [] (pair/T i32/T i32/T) (pair/make 1 2))
(impl Make i32/T (make twice))
(fn bad [] (-> (pair/T i32/T bool/T)) (method/ref Make make _))'
reject static-wrong-wrapper "cannot infer method receiver type" \
  '(import api)
(import other :as o)
(fn bad [] (o/T i32/T) (method/static api/Child maybe-parse _ 42))'
reject static-instance-hole "use method to call 'step'" \
  '(trait Step (step [Self] Self))
(fn bad [] i32/T (method/static Step step _ 42))'
reject factory-fixed-result "static method without Self in its result requires an explicit type" \
  '(trait Make (make [i32/T] i32/T :static))
(fn bad [] (-> i32/T i32/T) (method/ref Make make _))'
reject factory-arity "'apply' expects 1 argument, got 0" \
  '(trait Make (make [i32/T] Self :static))
(fn bad [] i32/T (apply (method/ref Make make _)))'
reject factory-argument "argument 1 of 'apply' expects i32/T, got bool/T" \
  '(trait Make (make [i32/T] Self :static))
(fn wrap [(n i32/T)] i32/T n)
(impl Make i32/T (make wrap))
(fn bad [] i32/T (apply (method/ref Make make _) true))'
reject receiver-unused "cannot infer method receiver type" \
  '(trait Step (step [Self] Self))
(fn bad [] unit/T (let advance (method/ref Step step _) ()))'
reject receiver-exit "cannot infer method receiver type" \
  '(trait Step (step [Self] Self))
(fn bad [] unit/T (apply (method/ref Step step _) (trap)))'
reject receiver-arity "'apply' expects 1 argument, got 0" \
  '(trait Step (step [Self] Self))
(fn bad [] unit/T (apply (method/ref Step step _)))'
reject receiver-bound "requires i32/T to implement Step" \
  '(trait Step (step [Self] Self))
(fn bad [] i32/T (apply (method/ref Step step _) 42))'
reject receiver-conflict "argument 2 of 'apply' expects i32/T, got bool/T" \
  '(import std/order)
(fn bad [] i32/T (apply (method/ref order/Ord min _) 42 false))'
reject receiver-reuse "argument 1 of 'smaller' expects i32/T, got bool/T" \
  '(import std/order)
(fn bad [] bool/T
  (let smaller (method/ref order/Ord min _)
    (do (smaller 17 18) (smaller true false))))'
reject reference-arity "'apply' expects 2 arguments, got 1" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] i32/T (apply (method/ref Keep keep T) x))'
reject reference-static "'apply' expects 0 arguments, got 1" \
  '(trait Zero (zero [] Self :static))
(fn (bad (T Zero)) [(x T)] T (apply (method/ref Zero zero T) x))'
reject reference-extra "'method/ref' expects 3 arguments, got 4" \
  '(trait Zero (zero [] Self :static))
(fn (bad (T Zero)) [] (-> T) (method/ref Zero zero T T))'
reject reference-unresolved "cannot infer method type argument 'A'" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [] unit/T (do (method/ref Keep keep T) ()))'
reject reference-missing "requires i32/T to implement Keep" \
  '(trait Keep (keep [Self] Self))
(fn bad [] (-> i32/T i32/T) (method/ref Keep keep i32/T))'
reject reference-bound "'convert' requires bool/T to implement Read" \
  '(trait Read (read [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [] (-> T bool/T i32/T) (method/ref Convert convert T))'
reject generic ":2:57: cannot infer method type argument 'A'" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T (do (method/bind Keep keep x) ()))'
reject static ":2:53: use method/static to call 'make'" \
  '(trait Make (make [] Self :static))
(fn (bad (T Make)) [(x T)] (-> T) (method/bind Make make x))'
reject extra "'method/bind' expects 3 arguments, got 4" \
  '(trait Keep (keep [Self] Self))
(fn (bad (T Keep)) [(x T)] (-> T) (method/bind Keep keep x x))'
reject bounds ":3:70: 'convert' requires bool/T to implement Read" \
  '(trait Read (value [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [(x T)] (-> bool/T i32/T) (method/bind Convert convert x))'
reject apply-bounds ":3:65: 'convert' requires bool/T to implement Read" \
  '(trait Read (value [Self] i32/T))
(trait Convert ((convert (A Read)) [Self A] i32/T))
(fn (bad (T Convert)) [(x T)] i32/T (apply (method/bind Convert convert x) false))'
reject apply-static ":2:55: use method/static to call 'make'" \
  '(trait Make (make [] Self :static))
(fn (bad (T Make)) [(x T)] T (apply (method/bind Make make x)))'
reject apply-arity ":2:35: 'apply' expects 1 argument, got 0" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] i32/T (apply (method/bind Keep keep x)))'
reject apply-conflict ":2:75: argument 2 of 'apply' expects i32/T, got bool/T" \
  '(trait Choose ((choose A) [Self A A] A))
(fn (bad (T Choose)) [(x T)] i32/T (apply (method/bind Choose choose x) 1 false))'
reject local-conflict ":3:59: argument 1 of 'save' expects i32/T, got bool/T" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T
  (let save (method/bind Keep keep x) (do (save 42) (save true) ())))'
reject unused ":3:31: cannot infer method type argument 'A'" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T
  (let save (method/bind Keep keep x) ()))'
reject exit ":3:31: cannot infer method type argument 'A'" \
  '(trait Keep ((keep A) [Self A] A))
(fn (bad (T Keep)) [(x T)] unit/T
  (let save (method/bind Keep keep x) (do (save (trap)) ())))'
reject local-annotation ":5:29: expected i32/T in type argument, got bool/T" \
  '(trait First ((fst A B) [Self A B] A))
(fn (first A B) [(n i32/T) (a A) (b B)] A a)
(impl First i32/T (fst first))
(fn f [] bool/T
  (let (choose (-> bool/T _ i32/T)) (method/bind First fst 0)
    (do (choose true 9) true)))'
reject hidden "function result expects i32/T, got Cursor" \
  '(trait/object Step :type Cursor :pack cursor (step [Self] Self))
(fn increment [(n i32/T)] i32/T (+ n 1))
(impl Step i32/T (step increment))
(fn leak [] i32/T (step (cursor 0)))'
reject lookalike "Self is only allowed" \
  '(import other :as option)
(import std/option :as actual)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T Self)))'
reject optional-argument "Self is only allowed" \
  '(import std/option)
(trait/object Step :type Cursor :pack cursor (next [Self (option/T Self)] Self))'
reject hidden-error "Self is only allowed" \
  '(import std/result)
(trait/object Step :type Cursor :pack cursor (next [Self] (result/T Self Self)))'
reject nested-option "Self is only allowed" \
  '(import std/option)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T (array/T Self))))'
reject pair-lookalike "Self is only allowed" \
  '(import std/option)
(import tuple :as pair)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T (pair/T i32/T Self))))'
fallible() {
  reject "fallible-$1" "Self is only allowed" "(import std/option)
(import std/pair)
(import std/result)
(import tuple)
(trait/object Step :type Cursor :pack cursor (next [Self] $2))"
}
fallible error '(result/T (option/T (pair/T i32/T Self)) Self)'
fallible item '(result/T (option/T (pair/T Self Self)) bool/T)'
fallible wrapper '(tuple/T (option/T (pair/T i32/T Self)) bool/T)'
fallible nested '(result/T (option/T Self) bool/T)'

step() {
  reject "step-$1" "Self is only allowed" "(import std/option)
(import std/pair)
(trait/object Step :type Cursor :pack cursor (next [Self] (option/T $2)))"
}
step first '(pair/T Self i32/T)'
step both '(pair/T Self Self)'
step mutable '(pair/T (array/T Self) Self)'

inherited() {
  reject "$1" "Self is only allowed as the first object method parameter.*successor in an optional pair" "(trait Base $2)
(trait Child :extends Base)
(trait/view Packed :of Child :pack pack)"
}
inherited argument '(combine [Self Self] Self)'
inherited nested '(copies [Self] (array/T Self))'
