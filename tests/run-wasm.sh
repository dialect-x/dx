#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
unset DX_COMPILER
mode=full
case ${1-} in
  --abi|--runtime|--modules|--shared|--exports) mode=${1#--}; shift ;;
esac
compiler=
selection=()
usage() {
  echo 'Usage: tests/run-wasm.sh [--compiler FILE.wasm] [--list | [--jobs N] [GROUP ...]]' >&2
  echo '       tests/run-wasm.sh [--compiler FILE.wasm | --adapter FILE.wasm] [--list] --changed [BASE]' >&2
  echo '       tests/run-wasm.sh --exports [--compiler FILE.wasm] [--list | --jobs N]' >&2
  echo '       tests/run-wasm.sh --shared [--compiler FILE.wasm | --adapter FILE.wasm] [--list | --jobs N]' >&2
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
    [[ -f ${2-} && ( $mode == shared || ( $mode == runtime && $# == 2 ) || ( $mode == full && $# -gt 2 ) ) ]] || usage
    selection=(--adapter "$2")
    shift 2 ;;
esac
if [[ -n $compiler ]]; then selection=(--compiler "$compiler"); fi
has_checker() {
  [[ $1 =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && -f tests/wasm/$1/check.dx && -f tests/wasm/$1/run.sh ]] || return 1
  # A standalone command fixture can have a dX checker without supporting the module adapter.
  if [[ ${selection[0]-} == --adapter && -f tests/wasm-groups.txt ]]; then
    ! grep -Eq "^$1[[:space:]]+command[[:space:]]*$" tests/wasm-groups.txt
  fi
}

preview=no
if [[ ${1-} == --list && ${2-} == --changed ]]; then
  [[ $mode == full ]] || usage
  preview=yes
  shift
fi

# The optional third column names the command build of the same fixture.
companions=()
read_inventory() {
  local name scope companion item seen=' '
  inventory=()
  while read -r name scope companion || [[ -n $name ]]; do
    for item in "$name" ${companion:+"$companion"}; do
      if [[ ! $item =~ ^[a-z0-9]+(-[a-z0-9]+)*$ || $seen == *" $item "* ]]; then
        echo "Invalid or duplicate Wasm group $item" >&2
        exit 1
      fi
      seen+="$item "
    done
    if [[ -n $companion ]]; then
      [[ $scope == module ]] || { echo "Expected module for export group $companion" >&2; exit 1; }
      companions+=("$name $companion")
    fi
    case $scope in
      module) ;;
      focused) if [[ $mode != full ]]; then continue; fi ;;
      command) if [[ $mode != full || ${selection[0]-} == --adapter ]]; then continue; fi ;;
      *) echo "Unknown Wasm group scope for $name" >&2; exit 1 ;;
    esac
    if [[ $mode == exports && -z $companion ]]; then continue; fi
    if [[ $mode != full ]] && ! has_checker "$name"; then
      echo "Missing check.dx or run.sh for shared Wasm group $name" >&2
      exit 1
    fi
    if [[ $mode == exports ]]; then name=$companion; fi
    inventory+=("$name")
  done < tests/wasm-groups.txt
  (( ${#inventory[@]} )) || { echo 'No Wasm groups selected' >&2; exit 1; }
}

# Validate the entire selection before starting any compiler or worker.
checked=no
if [[ $mode == shared || $mode == exports || ${1-} == --list ]]; then
  [[ $mode == shared || $mode == exports || $mode == full ]] || usage
  case ${1-} in
    --list) (( $# == 1 )) || usage ;;
    --jobs) (( $# == 2 )) || usage ;;
    *) (( $# == 0 )) || usage ;;
  esac
  read_inventory
  if [[ ${1-} == --list ]]; then
    printf '%s\n' "${inventory[@]}"
    exit 0
  fi
  set -- "$@" "${inventory[@]}"
  mode=full
  checked=yes
fi

jobs=
case ${1-} in
  --jobs)
    [[ $mode == full && ${2-} =~ ^[1-9][0-9]*$ && ( ${#selection[@]} == 0 || -n $compiler || $# -gt 2 ) && ${3-} != --* ]] || usage
    jobs=$2
    shift 2 ;;
  --changed)
    [[ $mode == full && $# -le 2 && ${2-HEAD} != -* ]] || usage ;;
  --optimized)
    [[ $mode == abi && $# == 1 ]] || usage ;;
  --*) usage ;;
esac
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-run-wasm.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
if [[ ${1-} == --changed ]]; then
  # Include both sides of moves, staged and unstaged edits and new fixtures.
  base=$(git rev-parse --verify "${2-HEAD}^{commit}")
  git diff --no-renames --name-only -z "$base" -- >"$work/changed"
  git ls-files --others --exclude-standard -z >>"$work/changed"
  read_inventory
  broad=no
  checked=yes
  set --
  while IFS= read -r -d '' path; do
    consumers=()
    case $path in
      tests/wasm/*/*)
        group=${path#tests/wasm/}
        group=${group%%/*}
        consumers=("$group") ;;
      spec.md|AGENTS.md|README.md|docs/*.md|.claude/skills/*.md) continue ;;
      *)
        while read -r -a row; do
          if [[ ${row[0]} == "$path" ]]; then consumers+=("${row[@]:1}"); fi
        done < tests/wasm/inputs.txt
        # Plugin edits only affect Wasm groups that list them as inputs.
        if (( ! ${#consumers[@]} )); then
          case $path in plugins/vscode/*|plugins/dx-language/*) continue ;; esac
        fi ;;
    esac
    if (( ${#consumers[@]} )); then
      complete=yes
      for group in "${consumers[@]}"; do
        if ! has_checker "$group"; then complete=no; break; fi
        case " $* " in *" $group "*) continue ;; esac
        set -- "$@" "$group"
        if [[ ${selection[0]-} != --adapter ]]; then
          for pair in ${companions[@]+"${companions[@]}"}; do
            if [[ ${pair%% *} == "$group" ]]; then set -- "$@" "${pair#* }"; fi
          done
        fi
      done
      if [[ $complete == yes ]]; then continue; fi
    fi
    printf 'Shared or unrecognized input %q requires the full suite\n' "$path" >&2
    broad=yes
    set --
    if [[ ${selection[0]-} == --adapter ]]; then mode=runtime; fi
    break
  done <"$work/changed"
  if [[ $preview == yes ]]; then
    # A full run also includes checks outside the focused group inventory.
    if [[ $broad == yes ]]; then
      printf '@%s\n' "$mode"
    elif (( $# )); then
      printf '%s\n' "$@"
    fi
    exit 0
  fi
  if [[ $broad == no && $# == 0 ]]; then
    echo 'No changed Wasm checks'
    exit 0
  fi
fi
if (( ! ${#selection[@]} )); then
  # Reuse the checkout build cache before isolating the fixture cache.
  compiler=$work/dx.wasm
  if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x lib/build-host ]]; then
    ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
  else
    tools/bootstrap.sh --command "$compiler" lib/dx.wasm
  fi
  selection=(--compiler "$compiler")
fi
export DX_CACHE_DIR="$work/cache"
case $mode in
  abi) verify/abi.sh all "${selection[@]}" "$@"; exit 0 ;;
  runtime) node --disable-warning=ExperimentalWarning tests/runtime.mjs "$work" "${selection[@]}" "$@"; exit 0 ;;
  modules) (( $# == 0 )) || usage ;;
  full)
    if (( $# )); then
      # Keep mixed requests in the shared scheduler until all groups have dX drivers.
      native=yes
      for group in "$@"; do
        if [[ $checked == no ]] && ! has_checker "$group"; then
          if [[ ${selection[0]} == --compiler && -f tests/wasm-groups.txt ]]; then
            if (( ! ${#companions[@]} )); then read_inventory; fi
            for pair in ${companions[@]+"${companions[@]}"}; do
              if [[ ${pair#* } == "$group" ]] && has_checker "${pair%% *}"; then continue 2; fi
            done
          fi
          native=no
          break
        fi
      done
      if [[ $native == yes ]]; then
        if (( $# == 1 )) && [[ $1 != cli-diagnostics ]]; then
          bash tests/wasm/group.sh "$1" "${selection[@]}"
          echo "$1 passed"
          exit 0
        fi
        names=()
        for name in "$@"; do
          names+=("$name")
          if [[ $name == cli-diagnostics ]]; then
            names+=(cli-diagnostics-traits cli-diagnostics-calls cli-diagnostics-patterns)
          fi
        done
        timings=false
        TIMEFORMAT=
        trap 'wait || true; rm -rf -- "$work"' EXIT
        run_group() {
          local name=${names[$1]}
          bash tests/wasm/group.sh "$name" "${selection[@]}" "$work" && echo "$name passed"
        }
        source tests/group-runner.sh
        run_groups
        exit "$failed"
      fi
      if [[ -n $jobs ]]; then set -- --jobs "$jobs" "$@"; fi
      node --disable-warning=ExperimentalWarning tests/focused.mjs "${selection[@]}" "$@"
      exit 0
    fi
    # Build both checks together in the fresh test workspace.
    if ! wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728 \
        --dir support::. --dir std::std "$compiler" --std-preopen --entry check-source.dx --library build \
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
        [[ $status == 1 ]] || { echo "Expected the source checker to reject the sample with status 1, got $status" >&2; exit 1; }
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
(export/fn hidden [] i32/T 17)
(fn answer [] i32/T 42)
(export "one" answer)
(export "two" answer)'

# Exercise stack switching in Wasmtime with the proposal enabled.
fixture_source cont '
(fn identity [(x i32/T)] i32/T x)
(export/struct Trace [(mut value i32/T)])
(fn mark [(trace Trace) (digit i32/T)] i32/T
  (do (set trace value (+ (* (get trace value) 10) digit)) digit))
(export/fn order [] i32/T
  (let trace (new Trace 0)
    (do
      (cont/resume (do (mark trace 1) (cont/new (ref/func identity)))
        (mark trace 2))
      (get trace value))))
(export/fn echo [(x i32/T)] i32/T (cont/resume (cont/new (ref/func identity)) x))
(tag saved [(cont/T i32/T i32/T)])
(global (mut slot) (Nullable (cont/T i32/T i32/T)) (ref/null (cont/T i32/T i32/T)))
(export/fn through-global [] i32/T
  (do
    (global/set slot (ref/nullable (cont/new (ref/func identity))))
    (cont/resume (global/get slot) 42)))
(fn digits [(a i32/T) (b i32/T) (c i32/T)] i32/T
  (+ (* a 100) (+ (* b 10) c)))
(export/fn bound [] i32/T
  (let trace (new Trace 0)
    (let/*
      [(k
        (cont/bind (do (mark trace 1) (cont/new (ref/func digits)))
          (mark trace 2) (mark trace 3)))
        (ready (cont/bind k 4))]
      (+ (* (get trace value) 1000) (cont/resume ready)))))
(export/fn bind-consumes [] i32/T
  (let k (cont/new (ref/func identity))
    (do (cont/bind k) (cont/resume k 1))))
(export/fn twice [] i32/T
  (let k (cont/new (ref/func identity))
    (do (cont/resume k 1) (cont/resume k 2))))'
fixture_source void '
(global (mut count) i32/T 0)
(fn work [(x i32/T)] unit/T (global/set count x))
(global worker (FnRef i32/T []) (ref/values work))
(table jobs (FnRef i32/T []) 1 :init (ref/values work))
(tag pause [])
(fn wait [] unit/T (do (cont/suspend pause) (global/set count 42)))
(export/fn start-job [] i32/T
  (let k (cont/bind (cont/new (global/get worker)) 42)
    (do (cont/resume k) (global/get count))))
(export/fn direct [] i32/T (do (apply (ref/values work) 42) (global/get count)))
(export/fn indirect [] i32/T (do (table/call jobs 0 [i32/T] unit/T 42) (global/get count)))
(export/fn handler [] i32/T
  (do (cont/resume (cont/new (ref/values wait))
    (:on pause [rest] (cont/resume rest))) (global/get count)))'
fixture_source suspend '
(tag pause [])
(tag values [i32/T i64/T])
(global (mut visits) i32/T 0)
(fn step [(pause-now bool/T)] i32/T
  (do
    (global/set visits (+ 1 (global/get visits)))
    (if pause-now (cont/suspend pause) ())
    (global/set visits (+ 10 (global/get visits)))
    (global/get visits)))
(export/fn run [(flag bool/T)] i32/T
  (cont/resume (cont/new (ref/func step)) flag
    (:on pause [rest] (+ (* 100 (global/get visits)) (cont/resume rest)))))
(export/fn abandon [] i32/T
  (cont/resume (cont/new (ref/func step)) true
    (:on pause [_] (global/get visits))))
(fn payload [] i32/T
  (do (cont/suspend values 20 (i64/literal "21")) 1))
(fn forward [] i32/T
  (cont/resume (cont/new (ref/func payload))
    (:on pause [_] -1)))
(export/fn nested [] i32/T
  (cont/resume (cont/new (ref/func forward))
    (:on values [a b rest] (+ (+ a (i64/low-bits b)) (cont/resume rest)))))'
# The peer gets the outgoing stack as its final parameter.
# Returning from the peer directly and resuming that stack take different paths.
fixture_source switch '
(import std/pair)
(tag handoff [] i32/T)
(tag unused [])
(fn peer [(reply bool/T) (n i32/T) (back (cont/T i64/T i32/T))] i32/T
  (if reply (cont/resume back (i64/from-i32 n)) n))
(fn work [(reply bool/T)] i32/T
  (+ 2 (i64/low-bits (cont/switch (cont/new (ref/func peer)) handoff reply 40))))
(export/fn transfer [(reply bool/T)] i32/T
  (cont/resume (cont/new (ref/func work)) reply
    (:on unused [_] -1)
    (:on handoff :switch)))
(fn wake [(back (Nullable (cont/T i32/T)))] i32/T (cont/resume back))
(fn pause [] i32/T
  (do (cont/switch (cont/new (ref/func wake)) handoff) 9))
(export/fn no-reply [] i32/T
  (cont/resume (cont/new (ref/func pause)) (:on handoff :switch)))
(fn send-three [(back (cont/T i64/T bool/T i32/T i32/T))] i32/T
  (cont/resume back (i64/literal "30") true 12))
(fn receive [] i32/T
  (let [a [flag b]] (cont/switch (cont/new (ref/func send-three)) handoff)
    (if flag (+ (i64/low-bits a) b) 0)))
(export/fn multiple [] i32/T
  (cont/resume (cont/new (ref/func receive)) (:on handoff :switch)))
(fn whole [] (pair/T i64/T (pair/T bool/T i32/T))
  (cont/switch (cont/new (ref/func send-three)) handoff))
(fn suffix [] (pair/T bool/T i32/T)
  (let [_ tail] (cont/switch (cont/new (ref/func send-three)) handoff) tail))
(fn keep [] i32/T
  (let/* [([a [flag b]] (whole))
    ([ok n] (suffix))]
    (if (and flag ok (= b n)) (+ (i64/low-bits a) n) 0)))
(export/fn escaping [] i32/T
  (cont/resume (cont/new (ref/func keep)) (:on handoff :switch)))'
# Check definite initialization of a non-null reply.
# Wasmtime 48.0.11 panics even on a minimal handwritten switch returning a typed function.
fixture_source switch-ref '
(import std/pair)
(tag move [] i32/T)
(fn twice [(n i32/T)] i32/T (+ n n))
(fn peer [(back (cont/T (FnRef i32/T i32/T) i32/T i32/T))] i32/T
  (cont/resume back (ref/func twice) 21))
(fn receive [] i32/T
  (let [f n] (cont/switch (cont/new (ref/func peer)) move)
    (apply f n)))
(export/fn run [] i32/T
  (cont/resume (cont/new (ref/func receive)) (:on move :switch)))'
fixture_source replies '
(import std/pair)
(tag ask [i32/T] [i64/T i32/T])
(export/fn work [] i32/T
  (let [a b] (cont/suspend ask 40)
    (- (i64/low-bits a) b)))
(export/fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on ask [n rest] (cont/resume rest (i64/from-i32 (+ n 4)) 2))))'
# Both instances use the same tag.
# The payload, reply and final return are checked at their respective boundaries.
fixture_source worker '
(tag ask [i32/T] i64/T)
(export "ask" (tag ask))
(export/fn work [] i32/T
  (+ 1 (i64/low-bits (cont/suspend ask 40))))'
fixture_source client '
(import/tag request "worker" "ask" [i32/T] i64/T)
(export/import/fn work "worker" "work" [] i32/T)
(export/fn run [] i32/T
  (cont/resume (cont/new (ref/func work))
    (:on request [n rest] (cont/resume rest (i64/from-i32 (+ n 1))))))'
# A record holding its own continuation forms one recursive Wasm type group.
fixture_source cont-recursive '
(export/struct Frame [(k (Nullable (cont/T Frame i32/T)))])
(fn step [(frame Frame)] i32/T 42)
(export/fn run [] i32/T
  (cont/resume (cont/new (ref/func step))
    (new Frame (ref/null (cont/T Frame i32/T)))))'
fixture_source test '
(import std/list)
(import std/array)
(import std/option)
(export/fn shortCircuit [(c Counter)] bool/T
  (and (and) (or (or) true (do (bump c) false))
    (if (and false (do (bump c) true)) false true)))
(export/fn sliceText [(s text/T) (a i32/T) (b i32/T)] text/T (text/slice s a b))
(export/fn buildText [(s (array/T i32/T)) (a i32/T) (b i32/T)] text/T (text/from-code-units s a b))
(export/fn quotient [(a i32/T) (b i32/T)] i32/T (i32/div a b))
(export/fn remainder [(a i32/T) (b i32/T)] i32/T (i32/rem a b))
(export/fn widen [(a i32/T)] f64/T (f64/from-i32 a))
(fn boxed [(n i32/T)] i31/T (i31/from-i32 n))
(export/fn signed31 [(n i32/T)] i32/T (i32/from-i31 (boxed n)))
(export/fn unsigned31 [(n i32/T)] i32/T (i32/from-i31-unsigned (boxed n)))
(export/fn same31 [(a i32/T) (b i32/T)] bool/T (ref/same (boxed a) (boxed b)))
(export/fn nullable31 [(n i32/T)] i32/T
  (let values (array/new-default (Nullable i31/T) 2)
    (do
      (array/set values 1 (ref/nullable (boxed n)))
      (match (array/get values 1) (null 0) ((non-null value) (i32/from-i31 value))))))
(export/fn negativeZero [] f64/T (f64/literal -0))
(export/fn subnormal [] f64/T (f64/literal 5e-324))
(export/fn maxFinite [] f64/T (f64/literal 1.7976931348623157e308))
(export/fn overflowFloat [] f64/T (f64/literal -1e999))
(export/fn roundedInteger [] f64/T (f64/literal 9007199254740993))
(export/fn assembleFloat [(high i32/T) (low i32/T)] f64/T (f64/from-bits high low))
(export/fn floatArray [(v f64/T)] f64/T (array/get (array/literal f64/T v) 0))
(export/fn emptyText [] text/T "")
(export/fn sampleText [] text/T "A\n\"\\\u0000🙂\uffff")
(export/fn escapedSmile [] text/T "\ud83d\ude42")
(export/fn literalSmile [] text/T "🙂")
(export/fn textLength [(s text/T)] i32/T (text/code-unit-length s))
(export/fn unitAt [(s text/T) (n i32/T)] i32/T (text/code-unit-at s n))
(export/fn (at T) [(items (array/T T)) (i i32/T)] T (array/get items i))
(export/fn numbers [(n i32/T) (v i32/T)] (array/T i32/T) (array/repeat v n))
(export/fn numberAt [(items (array/T i32/T)) (i i32/T)] i32/T (at items i))
(export/fn size [(items (array/T i32/T))] i32/T (array/length items))
(export/fn numberOr [(xs (array/T i32/T)) (index i32/T) (fallback i32/T)] i32/T
  (option/value-or (array/maybe-get xs index) fallback))
(export/fn cloneNumbers [(xs (array/T i32/T))] (array/T i32/T) (array/clone xs))
(export/fn putNumber [(items (array/T i32/T)) (i i32/T) (v i32/T)] unit/T (array/set items i v))
(export/fn fillNumbers [(items (array/T i32/T)) (start i32/T) (v i32/T) (count i32/T)] unit/T
  (array/fill items start v count))
(export/fn moveNumbers [(xs (array/T i32/T)) (to i32/T) (from i32/T) (count i32/T)] unit/T
  (array/copy xs to xs from count))
(export/fn counterArray [(n i32/T) (value Counter)] (array/T Counter) (array/repeat value n))
(export/fn counterAt [(items (array/T Counter)) (i i32/T)] Counter (at items i))
(export/fn storeCounter [(items (array/T Counter)) (i i32/T) (v Counter)] unit/T (array/set items i v))
(export/fn literalOrder [(c Counter)] (array/T i32/T)
  (array/literal i32/T (do (bump c) (readCounter c)) (do (bump c) (readCounter c))))
(export/fn buildList [(size i32/T) (items (list/T i32/T))] (list/T i32/T)
  (if (< size 1) items (buildList (- size 1) (list/prepend size items))))
(export/fn countMapped [(size i32/T)] i32/T
  (let items (buildList size ((list/empty i32/T)))
    (list/fold (list/map items (lambda [(n i32/T)] bool/T (< 0 n))) 0
      (lambda [(count i32/T) (positive bool/T)] i32/T (if positive (+ count 1) count)))))
(export/fn decimalFold [] i32/T
  (let items (buildList 3 ((list/empty i32/T)))
    (list/fold items 9 (lambda [(acc i32/T) (digit i32/T)] i32/T (+ (* 10 acc) digit)))))
(export/fn bounce [(remaining i32/T)] i32/T
  (if (< remaining 1) 42 (apply (lambda [] i32/T (bounce (- remaining 1))))))
(export/fn secondOr [(a i32/T) (b i32/T)] i32/T
  (let items (list/prepend a (list/prepend b ((list/empty i32/T))))
    (option/value-or (list/head (list/tail items)) -1)))
(export/fn emptyOr [] i32/T (option/value-or (list/head (list/tail ((list/empty i32/T)))) 99))
(export/fn adder [(offset i32/T)] (-> i32/T i32/T)
  (lambda [(value i32/T)] i32/T (+ value offset)))
(export/fn invoke [(f (-> i32/T i32/T)) (n i32/T)] i32/T (apply f n))
(export/fn threeLevels [(a i32/T)] (-> i32/T (-> i32/T i32/T))
  (lambda [(b i32/T)] (-> i32/T i32/T) (lambda [(c i32/T)] i32/T (+ (+ a b) c))))
(export/fn nested [] i32/T (apply (apply (threeLevels 20) 21) 1))
(export/fn inferAcrossBindings [(x i32/T)] i32/T
  (let/* [(pick (lambda [flag] (if flag x 0)))
    (x true)]
    (apply pick x)))
(export/fn inferViaAlias [(x i32/T)] i32/T
  (let/* [(pick (lambda [flag] (if flag x 0)))
    (step pick)
    (x true)
    (run step)]
    (run x)))
(export/fn shadowClosure [(x i32/T)] i32/T
  (let f (let x (+ x 2) (lambda [] i32/T x))
    (let x 100 (apply f))))
(export/fn mapFlags [(limit i32/T) (xs (list/T i32/T))] (list/T bool/T)
  (list/map xs (lambda [(n i32/T)] bool/T (< n limit))))
(export/fn mapped [] bool/T
  (let nums (list/prepend 9 (list/prepend 1 ((list/empty i32/T))))
    (let flags (mapFlags 3 nums)
      (if (option/value-or (list/head flags) true) false
        (option/value-or (list/head (list/tail flags)) false)))))
(export/fn emptyMap [] bool/T
  (option/value-or (list/head (mapFlags 0 ((list/empty i32/T)))) true))
(export/fn evaluationOrder [(c Counter)] i32/T
  (apply (do (set c value 10) (lambda [(n i32/T)] i32/T (+ (get c value) n)))
    (do (bump c) (get c value))))
(export/trait Eq (equal [Self Self] bool/T))
(impl Eq i32/T (equal intEq))
(impl Eq Point (equal pointEq))
(export/fn intEq [(a i32/T) (b i32/T)] bool/T (= a b))
(export/fn pointEq [(a Point) (b Point)] bool/T
  (if (= (get a x) (get b x)) (= (get a y) (get b y)) false))
(export/fn (same (T Eq)) [(a T) (b T)] bool/T (method Eq equal a b))
(export/fn (bothSame (T Eq)) [(a T) (b T)] bool/T (same a b))
(export/fn sameInts [(a i32/T) (b i32/T)] bool/T (bothSame a b))
(export/fn samePoints [(a Point) (b Point)] bool/T (bothSame a b))
(export/fn (identity T) [(x T)] T x)
(export/fn (none T) [] (Option T) (variant (Option T) None))
(export/fn (unwrap T) [(v (Option T)) (fallback T)] T
  (match v ((None) fallback) ((Some x) (identity x))))
(export/fn fallbackInt [(x i32/T)] i32/T (unwrap ((none i32/T)) x))
(export/fn actualBool [(x bool/T)] bool/T (unwrap (variant (Option bool/T) Some x) true))
(export/fn (lastOr T) [(xs (List T)) (fallback T)] T
  (match xs ((End) fallback) ((Link h t) (lastOr t h))))
(export/fn lastInt [] i32/T
  (lastOr (variant (List i32/T) Link 1 (variant (List i32/T) Link 42 (variant (List i32/T) End))) 0))
(export/enum (Option T) (None) (Some T))
(export/enum (List T) (End) (Link T (List T)))
(export/fn integer [(v i32/T)] (Option i32/T) (variant (Option i32/T) Some v))
(export/fn flag [(v bool/T)] (Option bool/T) (variant (Option bool/T) Some v))
(export/fn unwrapInt [(v (Option i32/T))] i32/T (match v ((Some x) x) ((None) -1)))
(export/fn unwrapFlag [(v (Option bool/T))] bool/T (match v ((Some x) x) ((None) false)))
(export/fn optionList [] (List (Option i32/T))
  (variant (List (Option i32/T)) Link (integer 17) (variant (List (Option i32/T)) End)))
(export/fn sumOptions [(xs (List (Option i32/T)))] i32/T
  (match xs ((End) 0) ((Link h t) (+ (unwrapInt h) (sumOptions t)))))
(export/fn bodyOnly [] i32/T
  (match (variant (Option (Option bool/T)) Some (flag true))
    ((None) 0) ((Some x) (if (unwrapFlag x) 42 -1))))
(export/enum IntList (Nil) (Cons i32/T IntList))
(export/fn nil [] IntList (variant IntList Nil))
(export/fn cons [(head i32/T) (tail IntList)] IntList (variant IntList Cons head tail))
(export/fn sum [(xs IntList)] i32/T
  (match xs ((Cons head tail) (+ head (sum tail))) ((Nil) 0)))
(export/fn inspectOnce [(c Counter) (xs IntList)] i32/T
  (match (do (bump c) xs) ((Nil) 99) ((Cons _ _) (readCounter c))))
(export/struct Counter [(mut value i32/T)])
(export/fn makeCounter [(start i32/T)] Counter (new Counter start))
(export/fn bump [(c Counter)] unit/T (set c value (+ (get c value) 1)))
(export/fn readCounter [(c Counter)] i32/T (get c value))
(export/fn twice [(start i32/T)] i32/T
  (let c (makeCounter start)
    (let alias c (do (bump alias) (bump c) (readCounter alias)))))
(export/fn resetOrSkip [(c Counter) (reset bool/T)] unit/T (if reset (set c value 0) ()))
(export/fn advance [(c Counter) (limit i32/T)] unit/T
  (while (< (get c value) limit) (bump c)))
(export/struct Line [(start Point) (end Point)])
(export/struct Point [(x i32/T) (y i32/T)])
(export/fn point [(x i32/T) (y i32/T)] Point (new Point x y))
(export/fn y [(p Point)] i32/T (get p y))
(export/fn endpoint [(end bool/T)] i32/T
  (let line (new Line (point 1 2) (point 3 4))
    (y (if end (get line end) (get line start)))))
(export/fn shadow [(x i32/T)] i32/T (+ (let x (- x 2) x) x))
(export/fn factorial [(n i32/T)] i32/T (if (< n 2) 1 (* n (factorial (- n 1)))))
(export/fn choose [(flag bool/T) (a i32/T) (b i32/T)] i32/T (if flag a b))
(export/fn difference [(a i32/T) (b i32/T)] i32/T (- a b))
'

# Decode the complete batch in the private fixture directory before loading any module.
run_compiler=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
"${run_compiler[@]}" --dir tools::. --dir std::std "$compiler" --std-preopen --entry unpack-builds.dx build > "$work/unpack.wasm"
entries=("${fixtures[@]/%/.dx}")
"${run_compiler[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "${entries[0]}" module -- --batch "${entries[@]:1}" |
  "${run_compiler[@]}" --dir "$work::." "$work/unpack.wasm" "${fixtures[@]/%/.wasm}"

# Use binary strings so the engine sees the emitted bytes without a text round trip.
source tests/commands/binary.sh
"${run_compiler[@]}" --dir tests/fixtures::. --dir std::std "$compiler" --std-preopen --entry module-client.dx build > "$work/check-exports.wasm"
"${run_compiler[@]}" --dir "$work::." "$work/check-exports.wasm" \
  < tests/fixtures/module-reference.wast > "$work/client.wast"
{
  binary_module "$work/data-only"
  echo '(register "data")'
  echo '(assert_return (get "answer") (i32.const 42))'
  echo '(module (import "data" "heap" (memory 1)) (func (export "pages") (result i32) (memory.size)))'
  echo '(assert_return (invoke "pages") (i32.const 1))'
  binary_module "$work/explicit"
  echo '(assert_return (invoke "one") (i32.const 42))'
  echo '(assert_return (invoke "two") (i32.const 42))'
  binary_module "$work/test"
  echo '(register "suite")'
  cat tests/fixtures/module-scalar.wast
  # Leave the type-only module open for the generated imports and client body.
  wasm-tools print "$work/types.wasm" | sed '$d'
  cat "$work/client.wast"
} > "$work/module.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/module.wast"

for fixture in "${fixtures[@]}"; do
  wasm-tools validate --features all "$work/$fixture.wasm"
done
# Reuse the engine but instantiate a fresh module for every call.
# Several entries update a global that starts at zero.
void_calls=$(binary_module "$work/void")
continuations=$(binary_module "$work/cont")
suspend=$(binary_module "$work/suspend")
switches=$(binary_module "$work/switch")
replies=$(binary_module "$work/replies")
cat > "$work/continuations.wast" <<WAST
$void_calls (assert_return (invoke "start-job") (i32.const 42))
$void_calls (assert_return (invoke "direct") (i32.const 42))
$void_calls (assert_return (invoke "indirect") (i32.const 42))
$void_calls (assert_return (invoke "handler") (i32.const 42))
$continuations (assert_return (invoke "echo" (i32.const 42)) (i32.const 42))
$continuations (assert_return (invoke "through-global") (i32.const 42))
$continuations (assert_return (invoke "order") (i32.const 12))
$continuations (assert_return (invoke "bound") (i32.const 123234))
$continuations (assert_trap (invoke "twice") "continuation already consumed")
$continuations (assert_trap (invoke "bind-consumes") "continuation already consumed")
$suspend (assert_return (invoke "run" (i32.const 1)) (i32.const 111))
$suspend (assert_return (invoke "run" (i32.const 0)) (i32.const 11))
$suspend (assert_return (invoke "abandon") (i32.const 1))
$suspend (assert_return (invoke "nested") (i32.const 42))
$switches (assert_return (invoke "transfer" (i32.const 0)) (i32.const 40))
$switches (assert_return (invoke "transfer" (i32.const 1)) (i32.const 42))
$switches (assert_return (invoke "no-reply") (i32.const 9))
$switches (assert_return (invoke "multiple") (i32.const 42))
$switches (assert_return (invoke "escaping") (i32.const 42))
$replies (assert_return (invoke "run") (i32.const 42))
WAST
run_continuations "$work/continuations.wast"
# Keep the imported worker on the CLI path and check the process status as well as its result.
if [[ $MACHTYPE != arm64-* && $MACHTYPE != aarch64-* ]]; then
  answer=$(wasmtime run -W stack-switching=y --preload "worker=$work/worker.wasm" --invoke run "$work/client.wasm")
  [[ $answer == 42 ]] || { echo "Expected the continuation client to return 42, got $answer" >&2; exit 1; }
fi
if [[ $mode == modules ]]; then
  echo 'Wasm module fixtures passed'
  exit 0
fi

# Bound all independent checks together so a serial run also serializes CLI fixtures.
node tests/cli-files.mjs "$work" "${selection[@]}" --full ${jobs:+"$jobs"}
