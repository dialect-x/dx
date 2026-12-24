#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset DX_COMPILER
mode=full
case ${1-} in
  --abi|--runtime|--modules) mode=${1#--}; shift ;;
esac
compiler=
selection=()
usage() {
  echo 'Usage: tests/run-wasm.sh [--compiler FILE.wasm] [--list | [--jobs N] [GROUP ...]]' >&2
  echo '       tests/run-wasm.sh (--modules | --runtime) [--compiler FILE.wasm]' >&2
  echo '       tests/run-wasm.sh --abi [--compiler FILE.wasm] [--optimized]' >&2
  echo '       tests/run-wasm.sh --adapter FILE.wasm (--list | [--jobs N] GROUP ...)' >&2
  echo '       tests/run-wasm.sh --runtime --adapter FILE.wasm' >&2
  exit 2
}
case ${1-} in
  --compiler)
    [[ -n ${2-} && -f $2 ]] || usage
    compiler=$2
    shift 2 ;;
  --adapter)
    [[ -f ${2-} && ( ( $mode == runtime && $# == 2 ) || ( $mode == full && $# -gt 2 ) ) ]] || usage
    selection=(--adapter "$2")
    shift 2 ;;
  --list) ;;
  *)
    compiler=$(node tools/local-compiler.mjs) ;;
esac
if [[ -n $compiler ]]; then selection=(--compiler "$compiler"); fi
jobs=
case ${1-} in
  --jobs)
    [[ $mode == full && ${2-} =~ ^[1-9][0-9]*$ && ( -n $compiler || $# -gt 2 ) && ${3-} != --* ]] || usage
    jobs=$2
    shift 2 ;;
  --list)
    [[ $mode == full && $# == 1 ]] || usage
    exec node tests/focused.mjs "${selection[@]}" --list ;;
  --optimized)
    [[ $mode == abi && $# == 1 ]] || usage ;;
  --*) usage ;;
esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
verify_abi() {
  local suite
  for suite in nominal-records nominal-enums generic-records native-callbacks scalar-arrays; do
    node --disable-warning=ExperimentalWarning "verify/$suite.mjs" "$@"
  done
}
case $mode in
  abi) verify_abi "${selection[@]}" "$@"; exit 0 ;;
  runtime) node --disable-warning=ExperimentalWarning tests/runtime.mjs "$work" "${selection[@]}" "$@"; exit 0 ;;
  modules) (( $# == 0 )) || usage ;;
  full)
    if (( $# )); then
      if [[ -n $jobs ]]; then set -- --jobs "$jobs" "$@"; fi
      node --disable-warning=ExperimentalWarning tests/focused.mjs "${selection[@]}" "$@"
      exit 0
    fi
    # Build both checks together in the fresh test workspace.
    if ! wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728 \
        --dir pkg::. --dir std::std "$compiler" --std-preopen --entry check-source.dx --library build \
        >"$work/check.wasm" 2>"$work/build-error"; then
      # Report a malformed dependency before a failure in the checker itself.
      ./dx fmt "${selection[@]}" --check .
      DX_COMPILER="$compiler" tools/check-docs.sh >/dev/null
      cat "$work/build-error" >&2
      exit 1
    fi
    checker=(wasmtime run -W gc=y,function-references=y,tail-call=y --dir)
    status=0
    "${checker[@]}" . "$work/check.wasm" || status=$?
    case $status in
      0)
        mkdir -p "$work/sample/.claude" "$work/sample/_build" "$work/sample/node_modules"
        printf '(do\n1)\n' >"$work/sample/.claude/Bad_Name.dx"
        printf '\377' >"$work/sample/.claude/invalid.dx"
        printf '~~~dx\n(do\n1)\n~~~\n' >"$work/sample/.claude/skill.md"
        printf ']' >"$work/sample/_build/skip.dx"
        printf ']' >"$work/sample/node_modules/skip.dx"
        printf ']' >"$work/sample/last.dx"
        "${checker[@]}" "$work/sample::." "$work/check.wasm" >"$work/issues" 2>&1 || status=$?
        [[ $status == 1 ]]
        cmp - "$work/issues" <<'EXPECTED'
.claude/Bad_Name.dx must use lowercase words separated by hyphens
.claude/Bad_Name.dx
.claude/invalid.dx: The encoded data was not valid for encoding utf-8
.claude/skill.md
last.dx:1:1: unexpected ']'
EXPECTED
        ;;
      2)
        # Report unreadable paths with the directory formatter.
        ./dx fmt "${selection[@]}" --check .
        DX_COMPILER="$compiler" tools/check-docs.sh ;;
      *) exit "$status" ;;
    esac ;;
esac
# Stage the sibling sources for one framed compiler request.
fixtures=()
fixture_source() {
  printf '%s' "$2" > "$work/$1.dx"
  fixtures+=("$1")
}

# A library may expose only data and may reserve its full public interface explicitly.
fixture_source data-only '
(memory heap 1)
(global value i32/T 42)
(export "heap" (memory heap))
(export "answer" (global value))'
fixture_source explicit '
(module/exports explicit)
(fn hidden [] i32/T 17)
(fn/private answer [] i32/T 42)
(export "one" answer)
(export "two" answer)'

# Wasmtime executes stack switching, which the Node suite cannot instantiate.
fixture_source cont '
(fn/private identity [(x i32/T)] i32/T x)
(struct Trace [(mut value i32/T)])
(fn/private mark [(trace Trace) (digit i32/T)] i32/T
  (do (set trace value (+ (* (get trace value) 10) digit)) digit))
(fn order [] i32/T
  (let trace (new Trace 0)
    (do
      (cont/resume (do (mark trace 1) (cont/new (ref/func identity)))
        (mark trace 2))
      (get trace value))))
(fn echo [(x i32/T)] i32/T (cont/resume (cont/new (ref/func identity)) x))
(tag saved [(cont/T i32/T i32/T)])
(global (mut slot) (Nullable (cont/T i32/T i32/T)) (ref/null (cont/T i32/T i32/T)))
(fn through-global [] i32/T
  (do
    (global/set slot (ref/nullable (cont/new (ref/func identity))))
    (cont/resume (global/get slot) 42)))
(fn/private digits [(a i32/T) (b i32/T) (c i32/T)] i32/T
  (+ (* a 100) (+ (* b 10) c)))
(fn bound [] i32/T
  (let trace (new Trace 0)
    (let/*
      [(k
        (cont/bind (do (mark trace 1) (cont/new (ref/func digits)))
          (mark trace 2) (mark trace 3)))
        (ready (cont/bind k 4))]
      (+ (* (get trace value) 1000) (cont/resume ready)))))
(fn bind-consumes [] i32/T
  (let k (cont/new (ref/func identity))
    (do (cont/bind k) (cont/resume k 1))))
(fn twice [] i32/T
  (let k (cont/new (ref/func identity))
    (do (cont/resume k 1) (cont/resume k 2))))'
fixture_source void '
(global (mut count) i32/T 0)
(fn/private work [(x i32/T)] unit/T (global/set count x))
(global worker (FnRef i32/T []) (ref/values work))
(table jobs (FnRef i32/T []) 1 :init (ref/values work))
(tag pause [])
(fn/private wait [] unit/T (do (cont/suspend pause) (global/set count 42)))
(fn start-job [] i32/T
  (let k (cont/bind (cont/new (global/get worker)) 42)
    (do (cont/resume k) (global/get count))))
(fn direct [] i32/T (do (apply (ref/values work) 42) (global/get count)))
(fn indirect [] i32/T (do (table/call jobs 0 [i32/T] unit/T 42) (global/get count)))
(fn handler [] i32/T
  (do (cont/resume (cont/new (ref/values wait))
    (:on pause [rest] (cont/resume rest))) (global/get count)))'
fixture_source suspend '
(tag pause [])
(tag values [i32/T i64/T])
(global (mut visits) i32/T 0)
(fn/private step [(pause-now bool/T)] i32/T
  (do
    (global/set visits (+ 1 (global/get visits)))
    (if pause-now (cont/suspend pause) ())
    (global/set visits (+ 10 (global/get visits)))
    (global/get visits)))
(fn run [(flag bool/T)] i32/T
  (cont/resume (cont/new (ref/func step)) flag
    (:on pause [rest] (+ (* 100 (global/get visits)) (cont/resume rest)))))
(fn abandon [] i32/T
  (cont/resume (cont/new (ref/func step)) true
    (:on pause [_] (global/get visits))))
(fn/private payload [] i32/T
  (do (cont/suspend values 20 (i64/literal "21")) 1))
(fn/private forward [] i32/T
  (cont/resume (cont/new (ref/func payload))
    (:on pause [_] -1)))
(fn nested [] i32/T
  (cont/resume (cont/new (ref/func forward))
    (:on values [a b rest] (+ (+ a (i64/low-bits b)) (cont/resume rest)))))'
# The peer gets the outgoing stack as its final parameter.
# Returning from the peer directly and resuming that stack take different paths.
fixture_source switch '
(import std/pair)
(tag handoff [] i32/T)
(tag unused [])
(fn/private peer [(reply bool/T) (n i32/T) (back (cont/T i64/T i32/T))] i32/T
  (if reply (cont/resume back (i64/from-i32 n)) n))
(fn/private work [(reply bool/T)] i32/T
  (+ 2 (i64/low-bits (cont/switch (cont/new (ref/func peer)) handoff reply 40))))
(fn transfer [(reply bool/T)] i32/T
  (cont/resume (cont/new (ref/func work)) reply
    (:on unused [_] -1)
    (:on handoff :switch)))
(fn/private wake [(back (Nullable (cont/T i32/T)))] i32/T (cont/resume back))
(fn/private pause [] i32/T
  (do (cont/switch (cont/new (ref/func wake)) handoff) 9))
(fn no-reply [] i32/T
  (cont/resume (cont/new (ref/func pause)) (:on handoff :switch)))
(fn/private send-three [(back (cont/T i64/T bool/T i32/T i32/T))] i32/T
  (cont/resume back (i64/literal "30") true 12))
(fn/private receive [] i32/T
  (let [a [flag b]] (cont/switch (cont/new (ref/func send-three)) handoff)
    (if flag (+ (i64/low-bits a) b) 0)))
(fn multiple [] i32/T
  (cont/resume (cont/new (ref/func receive)) (:on handoff :switch)))
(fn/private whole [] (pair/T i64/T (pair/T bool/T i32/T))
  (cont/switch (cont/new (ref/func send-three)) handoff))
(fn/private suffix [] (pair/T bool/T i32/T)
  (let [_ tail] (cont/switch (cont/new (ref/func send-three)) handoff) tail))
(fn/private keep [] i32/T
  (let/* [([a [flag b]] (whole))
    ([ok n] (suffix))]
    (if (and flag ok (= b n)) (+ (i64/low-bits a) n) 0)))
(fn escaping [] i32/T
  (cont/resume (cont/new (ref/func keep)) (:on handoff :switch)))'
# Check definite initialization of a non-null reply.
# Wasmtime 48.0.11 panics even on a minimal handwritten switch returning a typed function.
fixture_source switch-ref '
(import std/pair)
(tag move [] i32/T)
(fn/private twice [(n i32/T)] i32/T (+ n n))
(fn/private peer [(back (cont/T (FnRef i32/T i32/T) i32/T i32/T))] i32/T
  (cont/resume back (ref/func twice) 21))
(fn/private receive [] i32/T
  (let [f n] (cont/switch (cont/new (ref/func peer)) move)
    (apply f n)))
(fn run [] i32/T
  (cont/resume (cont/new (ref/func receive)) (:on move :switch)))'
fixture_source replies '
(import std/pair)
(tag ask [i32/T] [i64/T i32/T])
(fn work [] i32/T
  (let [a b] (cont/suspend ask 40)
    (- (i64/low-bits a) b)))
(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 4)) 2))))'
# Both instances use the same tag.
# The payload, reply and final return are checked at their respective boundaries.
fixture_source worker '
(tag ask [i32/T] i64/T)
(export "ask" (tag ask))
(fn work [] i32/T
  (+ 1 (i64/low-bits (cont/suspend ask 40))))'
fixture_source client '
(import/tag request "worker" "ask" [i32/T] i64/T)
(import/fn work "worker" "work" [] i32/T)
(fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on request [n rest] (cont/resume rest (i64/from-i32 (+ n 1))))))'
# A record holding its own continuation forms one recursive Wasm type group.
fixture_source cont-recursive '
(struct Frame [(k (Nullable (cont/T Frame i32/T)))])
(fn/private step [(frame Frame)] i32/T 42)
(fn run [] i32/T
  (cont/resume (cont/new (ref/func step))
    (new Frame (ref/null (cont/T Frame i32/T)))))'
fixture_source test '
(import std/list)
(import std/array)
(import std/option)
(fn shortCircuit [(c Counter)] bool/T
  (and (and) (or (or) true (do (bump c) false))
    (if (and false (do (bump c) true)) false true)))
(fn sliceText [(s text/T) (a i32/T) (b i32/T)] text/T (text/slice s a b))
(fn buildText [(s (array/T i32/T)) (a i32/T) (b i32/T)] text/T (text/from-code-units s a b))
(fn quotient [(a i32/T) (b i32/T)] i32/T (i32/div a b))
(fn remainder [(a i32/T) (b i32/T)] i32/T (i32/rem a b))
(fn widen [(a i32/T)] f64/T (f64/from-i32 a))
(fn/private boxed [(n i32/T)] i31/T (i31/from-i32 n))
(fn signed31 [(n i32/T)] i32/T (i32/from-i31 (boxed n)))
(fn unsigned31 [(n i32/T)] i32/T (i32/from-i31-unsigned (boxed n)))
(fn same31 [(a i32/T) (b i32/T)] bool/T (ref/same (boxed a) (boxed b)))
(fn nullable31 [(n i32/T)] i32/T
  (let values (array/new-default (Nullable i31/T) 2)
    (do
      (array/set values 1 (ref/nullable (boxed n)))
      (match (array/get values 1) (null 0) ((non-null value) (i32/from-i31 value))))))
(fn negativeZero [] f64/T (f64/literal -0))
(fn subnormal [] f64/T (f64/literal 5e-324))
(fn maxFinite [] f64/T (f64/literal 1.7976931348623157e308))
(fn overflowFloat [] f64/T (f64/literal -1e999))
(fn roundedInteger [] f64/T (f64/literal 9007199254740993))
(fn assembleFloat [(high i32/T) (low i32/T)] f64/T (f64/from-bits high low))
(fn floatArray [(v f64/T)] f64/T (array/get (array/literal f64/T v) 0))
(fn emptyText [] text/T "")
(fn sampleText [] text/T "A\n\"\\\u0000🙂\uffff")
(fn escapedSmile [] text/T "\ud83d\ude42")
(fn literalSmile [] text/T "🙂")
(fn textLength [(s text/T)] i32/T (text/code-unit-length s))
(fn unitAt [(s text/T) (n i32/T)] i32/T (text/code-unit-at s n))
(fn (at T) [(items (array/T T)) (i i32/T)] T (array/get items i))
(fn numbers [(n i32/T) (v i32/T)] (array/T i32/T) (array/repeat v n))
(fn numberAt [(items (array/T i32/T)) (i i32/T)] i32/T (at items i))
(fn size [(items (array/T i32/T))] i32/T (array/length items))
(fn numberOr [(xs (array/T i32/T)) (index i32/T) (fallback i32/T)] i32/T
  (option/value-or (array/maybe-get xs index) fallback))
(fn cloneNumbers [(xs (array/T i32/T))] (array/T i32/T) (array/clone xs))
(fn putNumber [(items (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set items i v))
(fn fillNumbers [(items (array/T i32/T)) (start i32/T) (v i32/T) (count i32/T)] unit/T
  (array/fill items start v count))
(fn moveNumbers [(xs (array/T i32/T)) (to i32/T) (from i32/T) (count i32/T)] unit/T
  (array/copy xs to xs from count))
(fn counterArray [(n i32/T) (value Counter)] (array/T Counter) (array/repeat value n))
(fn counterAt [(items (array/T Counter)) (i i32/T)] Counter (at items i))
(fn storeCounter [(items (array/T Counter)) (i i32/T) (v Counter)] unit/T (array/set items i v))
(fn literalOrder [(c Counter)] (array/T i32/T)
  (array/literal i32/T (do (bump c) (readCounter c)) (do (bump c) (readCounter c))))
(fn buildList [(size i32/T) (items (list/T i32/T))] (list/T i32/T)
  (if (< size 1) items (buildList (- size 1) (list/prepend size items))))
(fn countMapped [(size i32/T)] i32/T
  (let items (buildList size ((list/empty i32/T)))
    (list/fold (list/map items (lambda [(n i32/T)] bool/T (< 0 n))) 0
      (lambda [(count i32/T) (positive bool/T)] i32/T (if positive (+ count 1) count)))))
(fn decimalFold [] i32/T
  (let items (buildList 3 ((list/empty i32/T)))
    (list/fold items 9 (lambda [(acc i32/T) (digit i32/T)] i32/T (+ (* 10 acc) digit)))))
(fn bounce [(remaining i32/T)] i32/T
  (if (< remaining 1) 42 (apply (lambda [] i32/T (bounce (- remaining 1))))))
(fn secondOr [(a i32/T) (b i32/T)] i32/T
  (let items (list/prepend a (list/prepend b ((list/empty i32/T))))
    (option/value-or (list/head (list/tail items)) -1)))
(fn emptyOr [] i32/T (option/value-or (list/head (list/tail ((list/empty i32/T)))) 99))
(fn adder [(offset i32/T)] (-> i32/T i32/T)
  (lambda [(value i32/T)] i32/T (+ value offset)))
(fn invoke [(f (-> i32/T i32/T)) (n i32/T)] i32/T (apply f n))
(fn threeLevels [(a i32/T)] (-> i32/T (-> i32/T i32/T))
  (lambda [(b i32/T)] (-> i32/T i32/T) (lambda [(c i32/T)] i32/T (+ (+ a b) c))))
(fn nested [] i32/T (apply (apply (threeLevels 20) 21) 1))
(fn inferAcrossBindings [(x i32/T)] i32/T
  (let/* [(pick (lambda [flag] (if flag x 0)))
    (x true)]
    (apply pick x)))
(fn inferViaAlias [(x i32/T)] i32/T
  (let/* [(pick (lambda [flag] (if flag x 0)))
    (step pick)
    (x true)
    (run step)]
    (run x)))
(fn shadowClosure [(x i32/T)] i32/T
  (let f (let x (+ x 2) (lambda [] i32/T x))
    (let x 100 (apply f))))
(fn mapFlags [(limit i32/T) (xs (list/T i32/T))] (list/T bool/T)
  (list/map xs (lambda [(n i32/T)] bool/T (< n limit))))
(fn mapped [] bool/T
  (let nums (list/prepend 9 (list/prepend 1 ((list/empty i32/T))))
    (let flags (mapFlags 3 nums)
      (if (option/value-or (list/head flags) true) false
        (option/value-or (list/head (list/tail flags)) false)))))
(fn emptyMap [] bool/T
  (option/value-or (list/head (mapFlags 0 ((list/empty i32/T)))) true))
(fn evaluationOrder [(c Counter)] i32/T
  (apply (do (set c value 10) (lambda [(n i32/T)] i32/T (+ (get c value) n)))
    (do (bump c) (get c value))))
(trait Eq (equal [Self Self] bool/T))
(impl Eq i32/T (equal intEq))
(impl Eq Point (equal pointEq))
(fn intEq [(a i32/T) (b i32/T)] bool/T (= a b))
(fn pointEq [(a Point) (b Point)] bool/T
  (if (= (get a x) (get b x)) (= (get a y) (get b y)) false))
(fn (same (T Eq)) [(a T) (b T)] bool/T (method Eq equal a b))
(fn (bothSame (T Eq)) [(a T) (b T)] bool/T (same a b))
(fn sameInts [(a i32/T) (b i32/T)] bool/T (bothSame a b))
(fn samePoints [(a Point) (b Point)] bool/T (bothSame a b))
(fn (identity T) [(x T)] T x)
(fn (none T) [] (Option T) (variant (Option T) None))
(fn (unwrap T) [(v (Option T)) (fallback T)] T
  (match v ((None) fallback) ((Some x) (identity x))))
(fn fallbackInt [(x i32/T)] i32/T (unwrap ((none i32/T)) x))
(fn actualBool [(x bool/T)] bool/T (unwrap (variant (Option bool/T) Some x) true))
(fn (lastOr T) [(xs (List T)) (fallback T)] T
  (match xs ((End) fallback) ((Link h t) (lastOr t h))))
(fn lastInt [] i32/T
  (lastOr (variant (List i32/T) Link 1 (variant (List i32/T) Link 42 (variant (List i32/T) End))) 0))
(enum (Option T) (None) (Some T))
(enum (List T) (End) (Link T (List T)))
(fn integer [(v i32/T)] (Option i32/T) (variant (Option i32/T) Some v))
(fn flag [(v bool/T)] (Option bool/T) (variant (Option bool/T) Some v))
(fn unwrapInt [(v (Option i32/T))] i32/T (match v ((Some x) x) ((None) -1)))
(fn unwrapFlag [(v (Option bool/T))] bool/T (match v ((Some x) x) ((None) false)))
(fn optionList [] (List (Option i32/T))
  (variant (List (Option i32/T)) Link (integer 17) (variant (List (Option i32/T)) End)))
(fn sumOptions [(xs (List (Option i32/T)))] i32/T
  (match xs ((End) 0) ((Link h t) (+ (unwrapInt h) (sumOptions t)))))
(fn bodyOnly [] i32/T
  (match (variant (Option (Option bool/T)) Some (flag true))
    ((None) 0) ((Some x) (if (unwrapFlag x) 42 -1))))
(enum IntList (Nil) (Cons i32/T IntList))
(fn nil [] IntList (variant IntList Nil))
(fn cons [(head i32/T) (tail IntList)] IntList (variant IntList Cons head tail))
(fn sum [(xs IntList)] i32/T
  (match xs ((Cons head tail) (+ head (sum tail))) ((Nil) 0)))
(fn inspectOnce [(c Counter) (xs IntList)] i32/T
  (match (do (bump c) xs) ((Nil) 99) ((Cons _ _) (readCounter c))))
(struct Counter [(mut value i32/T)])
(fn makeCounter [(start i32/T)] Counter (new Counter start))
(fn bump [(c Counter)] unit/T (set c value (+ (get c value) 1)))
(fn readCounter [(c Counter)] i32/T (get c value))
(fn twice [(start i32/T)] i32/T
  (let c (makeCounter start)
    (let alias c (do (bump alias) (bump c) (readCounter alias)))))
(fn resetOrSkip [(c Counter) (reset bool/T)] unit/T (if reset (set c value 0) ()))
(fn advance [(c Counter) (limit i32/T)] unit/T
  (while (< (get c value) limit) (bump c)))
(struct Line [(start Point) (end Point)])
(struct Point [(x i32/T) (y i32/T)])
(fn point [(x i32/T) (y i32/T)] Point (new Point x y))
(fn y [(p Point)] i32/T (get p y))
(fn endpoint [(end bool/T)] i32/T
  (let line (new Line (point 1 2) (point 3 4))
    (y (if end (get line end) (get line start)))))
(fn shadow [(x i32/T)] i32/T (+ (let x (- x 2) x) x))
(fn factorial [(n i32/T)] i32/T (if (< n 2) 1 (* n (factorial (- n 1)))))
(fn choose [(flag bool/T) (a i32/T) (b i32/T)] i32/T (if flag a b))
(fn difference [(a i32/T) (b i32/T)] i32/T (- a b))
'

# Decode the complete batch in the private fixture directory before loading any module.
run_compiler=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
"${run_compiler[@]}" --dir tools::. --dir std::std "$compiler" --std-preopen --entry unpack-builds.dx build > "$work/unpack.wasm"
entries=("${fixtures[@]/%/.dx}")
"${run_compiler[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "${entries[0]}" module -- --batch "${entries[@]:1}" |
  "${run_compiler[@]}" --dir "$work::." "$work/unpack.wasm" "${fixtures[@]/%/.wasm}"

node --input-type=module - "$work" <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const work = process.argv[2]
function load(name) {
  const bytes = readFileSync(work + '/' + name + '.wasm')
  return new WebAssembly.Instance(new WebAssembly.Module(bytes))
}
const data = load('data-only').exports
assert.deepEqual(Object.keys(data).sort(), ['answer', 'heap'])
assert.equal(data.answer.value, 42)
assert.equal(data.heap.buffer.byteLength, 65536)
const api = load('explicit').exports
assert.deepEqual(Object.keys(api).sort(), ['one', 'two'])
assert.equal(api.one, api.two)
assert.equal(api.one(), 42)
const instance = load('test')
const {emptyText, sampleText, escapedSmile, literalSmile, textLength, unitAt} = instance.exports
const {negativeZero, subnormal, maxFinite, overflowFloat, roundedInteger, assembleFloat, floatArray} = instance.exports
const {quotient, remainder, widen} = instance.exports
for (const [input, signed, unsigned] of [[-1, -1, 2147483647],
  [1073741824, -1073741824, 1073741824], [-2147483648, 0, 0], [42, 42, 42]]) {
  assert.equal(instance.exports.signed31(input), signed)
  assert.equal(instance.exports.unsigned31(input), unsigned)
  assert.equal(instance.exports.nullable31(input), signed)
}
assert.equal(instance.exports.same31(-1, 2147483647), 1)
assert.equal(instance.exports.same31(0, 1), 0)
assert.equal(quotient(-7, 3), -2)
assert.equal(remainder(-7, 3), -1)
assert.equal(remainder(-2147483648, -1), 0)
assert.throws(() => quotient(-2147483648, -1), WebAssembly.RuntimeError)
assert.throws(() => quotient(7, 0), WebAssembly.RuntimeError)
assert.throws(() => remainder(7, 0), WebAssembly.RuntimeError)
assert.equal(widen(-2147483648), -2147483648)
assert.ok(Object.is(negativeZero(), -0))
assert.equal(subnormal(), Number.MIN_VALUE)
assert.equal(maxFinite(), Number.MAX_VALUE)
assert.equal(overflowFloat(), -Infinity)
assert.equal(roundedInteger(), 2 ** 53)
assert.equal(assembleFloat(0x3ff80000, 0), 1.5)
assert.equal(assembleFloat(0, -1), 0xffffffff * Number.MIN_VALUE)
assert.ok(Object.is(floatArray(assembleFloat(-2147483648, 0)), -0))
const sample = sampleText()
const units = [65, 10, 34, 92, 0, 0xd83d, 0xde42, 0xffff]
assert.equal(textLength(sample), units.length)
assert.deepEqual(units.map((_, i) => unitAt(sample, i)), units)
assert.equal(textLength(emptyText()), 0)
assert.throws(() => unitAt(emptyText(), 0), WebAssembly.RuntimeError)
assert.throws(() => unitAt(sample, -1), WebAssembly.RuntimeError)
assert.throws(() => unitAt(sample, units.length), WebAssembly.RuntimeError)
assert.strictEqual(escapedSmile(), literalSmile())
assert.strictEqual(sampleText(), sample)
const { factorial, choose, difference } = instance.exports
assert.equal(instance.exports.y(instance.exports.point(8, 21)), 21)
assert.equal(instance.exports.endpoint(0), 2)
assert.equal(instance.exports.endpoint(1), 4)
assert.equal(instance.exports.shadow(7), 12)
const { makeCounter, bump, readCounter, twice, resetOrSkip } = instance.exports
const {integer, flag, unwrapInt, unwrapFlag, optionList, sumOptions, bodyOnly} = instance.exports
assert.equal(unwrapInt(integer(9)), 9)
assert.equal(unwrapFlag(flag(1)), 1)
assert.equal(unwrapFlag(flag(0)), 0)
assert.equal(sumOptions(optionList()), 17)
assert.equal(bodyOnly(), 42)
assert.equal(instance.exports.countMapped(0), 0)
assert.equal(instance.exports.decimalFold(), 9123)
assert.equal(instance.exports.countMapped(100000), 100000)
assert.equal(instance.exports.bounce(100000), 42)
const { adder, invoke, nested, shadowClosure, mapped, emptyMap } = instance.exports
const add4 = adder(4)
const add7 = adder(7)
assert.equal(invoke(add4, 38), 42)
assert.equal(invoke(add7, 38), 45)
assert.equal(nested(), 42)
assert.equal(shadowClosure(40), 42)
assert.equal(instance.exports.inferAcrossBindings(42), 42)
assert.equal(instance.exports.inferViaAlias(42), 42)
assert.equal(mapped(), 1)
assert.equal(emptyMap(), 1)
assert.equal(instance.exports.secondOr(8, 42), 42)
assert.equal(instance.exports.emptyOr(), 99)
assert.equal(instance.exports.fallbackInt(17), 17)
assert.equal(instance.exports.actualBool(0), 0)
assert.equal(instance.exports.lastInt(), 42)
assert.equal(instance.exports.identity, undefined)
const {nil, cons, sum, inspectOnce} = instance.exports
const list = cons(5, cons(-1, cons(38, nil())))
assert.equal(sum(nil()), 0)
assert.equal(sum(list), 42)
const {sameInts, samePoints, point} = instance.exports
assert.equal(sameInts(-3, -3), 1)
assert.equal(sameInts(3, -3), 0)
assert.equal(samePoints(point(2, 3), point(2, 3)), 1)
assert.equal(samePoints(point(2, 3), point(2, 4)), 0)
const observations = makeCounter(0)
assert.equal(inspectOnce(observations, list), 1)
assert.equal(readCounter(observations), 1)
const {numbers, numberAt, putNumber, size, fillNumbers, moveNumbers, counterArray, counterAt, storeCounter, literalOrder} = instance.exports
const {sliceText, buildText} = instance.exports
const pair = sliceText(sample, 5, 7)
assert.deepEqual([unitAt(pair, 0), unitAt(pair, 1)], [0xd83d, 0xde42])
assert.equal(textLength(sliceText(sample, 6, 6)), 0)
for (const [a, b] of [[0,6], [6,7], [-1,1], [0,9], [3,2]])
  assert.throws(() => sliceText(sample, a, b), WebAssembly.RuntimeError)
const scratch = numbers(3, 65)
const snapshot = buildText(scratch, 1, 3)
for (const invalid of [-1, 65536, 0xd800, 0xdc00]) {
  putNumber(scratch, 1, invalid)
  assert.throws(() => buildText(scratch, 1, 3), WebAssembly.RuntimeError)
}
assert.deepEqual([unitAt(snapshot, 0), unitAt(snapshot, 1)], [65, 65])
const xs = numbers(5, -7)
assert.equal(size(xs), 5)
assert.equal(numberAt(xs, 3), -7)
putNumber(xs, 0, 8)
fillNumbers(xs, 1, 12, 2)
moveNumbers(xs, 1, 0, 4)
assert.deepEqual(Array.from({length: 5}, (_, i) => numberAt(xs, i)), [8, 8, 12, 12, -7])
assert.throws(() => numberAt(xs, -1), WebAssembly.RuntimeError)
assert.throws(() => putNumber(xs, 5, 1), WebAssembly.RuntimeError)
assert.throws(() => fillNumbers(xs, 4, 0, 2), WebAssembly.RuntimeError)
assert.equal(numberAt(xs, 4), -7)
assert.equal(instance.exports.numberOr(xs, 0, 99), 8)
assert.equal(instance.exports.numberOr(xs, -1, 99), 99)
assert.equal(instance.exports.numberOr(xs, 5, 99), 99)
const cloned = instance.exports.cloneNumbers(xs)
putNumber(cloned, 0, -3)
assert.equal(numberAt(xs, 0), 8)
assert.equal(numberAt(cloned, 0), -3)
const zero = numbers(0, 0)
assert.equal(size(instance.exports.cloneNumbers(zero)), 0)
assert.equal(size(zero), 0)
moveNumbers(zero, 0, 0, 0)
const shared = makeCounter(10)
const counters = counterArray(2, shared)
bump(counterAt(counters, 0))
assert.equal(readCounter(counterAt(counters, 1)), 11)
storeCounter(counters, 1, makeCounter(42))
assert.equal(readCounter(counterAt(counters, 1)), 42)
assert.equal(readCounter(shared), 11)
const literal = literalOrder(shared)
assert.equal(numberAt(literal, 0), 12)
assert.equal(numberAt(literal, 1), 13)
const orderCounter = makeCounter(0)
assert.equal(instance.exports.shortCircuit(orderCounter), 1)
assert.equal(readCounter(orderCounter), 0)
assert.equal(instance.exports.evaluationOrder(orderCounter), 22)
assert.equal(readCounter(orderCounter), 11)
const counter = makeCounter(9)
assert.equal(bump(counter), 0)
assert.equal(readCounter(counter), 10)
resetOrSkip(counter, 0)
assert.equal(readCounter(counter), 10)
resetOrSkip(counter, 1)
assert.equal(readCounter(counter), 0)
assert.equal(twice(40), 42)
assert.equal(instance.exports.advance(counter, 5), 0)
assert.equal(readCounter(counter), 5)
instance.exports.advance(counter, 2)
assert.equal(readCounter(counter), 5)
assert.equal(factorial(6), 720)
assert.equal(choose(1, 13, 4), 13)
assert.equal(choose(0, 13, 4), 4)
assert.equal(difference(7, 2), 5)
assert.equal(difference(-2147483648, 1), 2147483647)
JS
for fixture in "${fixtures[@]}"; do
  wasm-tools validate --features all "$work/$fixture.wasm"
done
resume=(wasmtime run -W stack-switching=y --invoke)
for entry in start-job direct indirect handler; do
  [[ $("${resume[@]}" "$entry" "$work/void.wasm") == 42 ]]
done
[[ $("${resume[@]}" echo "$work/cont.wasm" 42) == 42 ]]
[[ $("${resume[@]}" through-global "$work/cont.wasm") == 42 ]]
[[ $("${resume[@]}" order "$work/cont.wasm") == 12 ]]
[[ $("${resume[@]}" bound "$work/cont.wasm") == 123234 ]]
for export_name in twice bind-consumes; do
  if "${resume[@]}" "$export_name" "$work/cont.wasm" 2> "$work/cont-trap"; then
    exit 1
  fi
  grep -q 'continuation already consumed' "$work/cont-trap"
done
[[ $("${resume[@]}" run "$work/suspend.wasm" 1) == 111 ]]
[[ $("${resume[@]}" run "$work/suspend.wasm" 0) == 11 ]]
[[ $("${resume[@]}" abandon "$work/suspend.wasm") == 1 ]]
[[ $("${resume[@]}" nested "$work/suspend.wasm") == 42 ]]
[[ $("${resume[@]}" transfer "$work/switch.wasm" 0) == 40 ]]
[[ $("${resume[@]}" transfer "$work/switch.wasm" 1) == 42 ]]
[[ $("${resume[@]}" no-reply "$work/switch.wasm") == 9 ]]
[[ $("${resume[@]}" multiple "$work/switch.wasm") == 42 ]]
[[ $("${resume[@]}" escaping "$work/switch.wasm") == 42 ]]
[[ $(wasmtime run -W stack-switching=y --invoke run "$work/replies.wasm") == 42 ]]
[[ $(wasmtime run -W stack-switching=y --preload "worker=$work/worker.wasm" --invoke run "$work/client.wasm") == 42 ]]
if [[ $mode == modules ]]; then
  echo 'Wasm module fixtures passed'
  exit 0
fi

# Bound all independent checks together so a serial run also serializes CLI fixtures.
node tests/cli-files.mjs "$work" "${selection[@]}" --full ${jobs:+"$jobs"}
