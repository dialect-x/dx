#!/usr/bin/env bash
# Exercises the packaged table adapter under the release project's Node blocker.
set -euCo pipefail
unset DX_COMPILER CDPATH
root=$(cd -- "$1" && pwd -P)
[[ ! -e $root/lib/test-host ]] || exit 1
source "$(dirname -- "$0")/../tools/scratch.sh"
work=$(scratch_directory portable-test)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
dx=$root/dx
cat > first.test.dx <<'DX'
(global (mut seen) i32/T 0)
(test "quote \" 🌍" (= 42 (compile (* 6 7))))
(test "isolated" [seed] (do (global/set seen (+ (global/get seen) 1)) (= (global/get seen) 1)))
DX
cat > second.test.dx <<'DX'
(import std/text)
(test "failure" (= 42 41))
(test "wide" (i64/= (i64/literal "-9007199254740993") (i64/literal "0")))
(test "single" (f32/= (f32/literal "0.5") (f32/literal "1.5")))
(test "double" (f64/= (f64/literal 2.5) (f64/literal 3.5)))
(test "diff" (text/= "🌍a" "🌍b"))
(test "trap" (= (i32/div 1 0) 0))
(test "replay" [seed] (= seed 2147483647))
DX
"$dx" test --filter quote > out 2> err
[[ ! -s err ]] || { cat err >&2; exit 1; }
grep -Fx 'ok first.test.dx · quote " 🌍' out
grep -Fx '1 passed, 0 failed, 0 file errors' out
# A test run can use private storage when the shared cache is unavailable.
mkdir scratch
TMPDIR="$work/scratch" DX_CACHE_DIR="$work/scratch/../unused" "$dx" test --filter quote > discovered
cmp out discovered
[[ ! -e unused ]] || exit 1
TMPDIR="$work/scratch" DX_CACHE_DIR="$work/out/cache" "$dx" test --filter quote first.test.dx > focused
cmp out focused
[[ -z $(ls -A scratch) ]] || exit 1
"$dx" test --list --filter isolated > filtered-list
[[ $(wc -l < filtered-list) -eq 1 ]] || exit 1
reject() {
  local status=0
  "$dx" test "$@" >| out 2>| err || status=$?
  [[ $status == 1 ]] || exit 1
}
reject --jobs 1 --seed 2147483647 --cases 3
grep -Fx 'ok first.test.dx · isolated (3 cases)' out
grep -Fx '2 passed, 7 failed, 0 file errors' out
grep -Fx '  expected: 41' err
grep -Fx '    actual: 42' err
grep -Fx '    actual: -9007199254740993' err
grep -Fx '    actual: 0.5' err
grep -Fx '  expected: 3.5' err
grep -Fx '  first difference at UTF-16 offset 2' err
grep -F 'FAIL trap (divide by zero)' err
grep -Fx '  case 2 of 3, replay with --seed -2147483648 --cases 1' err
cp out serial.out
cp err serial.err
reject --jobs 2 --seed 2147483647 --cases 3
cmp serial.out out
cmp serial.err err
reject --filter missing
grep -Fx 'No tests match "missing"' err
printf '%s\n' '(test "edited" true)' >| second.test.dx
"$dx" test second.test.dx >| out
grep -Fx 'ok second.test.dx · edited' out
printf '%s\n' '(test "bad" 1)' >| first.test.dx
reject
grep -Fx 'ok second.test.dx · edited' out
grep -Fx '1 passed, 0 failed, 1 file error' out
grep -F 'test expects bool/T, got i32/T' err

# A portable install needs no native test host to report missing files.
reject 'missing suite.dx'
[[ ! -s out && $(<err) == 'Missing test input: missing suite.dx' ]] || exit 1
reject --list second.test.dx 'missing page.md'
[[ ! -s out && $(<err) == 'Missing test input: missing page.md' ]] || exit 1

mkdir imports
printf '%s\n' '(import/global seed "theme" "seed" i32/T)' '(test "reads" (= (global/get seed) 42))' \
  > imports/a.test.dx
printf '%s\n' '(import/fn pulse "wasi_snapshot_preview1" "missing" [] i32/T)' \
  '(test "calls" (= (pulse) 42))' '(test "pure" true)' > imports/b.test.dx
echo '(test "after" true)' > imports/c.test.dx
reject --filter absent imports/a.test.dx
[[ ! -s out && $(<err) == 'No tests match "absent"' ]] || exit 1
reject imports/a.test.dx
[[ ! -s out && $(<err) == 'imports/a.test.dx: Missing test host global "theme" "seed"' ]] || exit 1
"$dx" test --filter pure imports/b.test.dx >| out
grep -Fx 'ok imports/b.test.dx · pure' out
reject imports
grep -Fx 'imports/a.test.dx: Missing test host global "theme" "seed"' err
grep -Fx 'imports/b.test.dx: Missing test host function "wasi_snapshot_preview1" "missing"' err
grep -Fx 'ok imports/c.test.dx · after' out
grep -Fx '1 passed, 0 failed, 2 file errors' out

for file in imports/*.test.dx; do
  printf '```dx\n'
  cat "$file"
  printf '```\n'
done > imports.md
reject imports.md
grep -Fx 'imports.md: Missing test host global "theme" "seed"' err
grep -Fx 'imports.md: Missing test host function "wasi_snapshot_preview1" "missing"' err
grep -Fx 'ok imports.md · after' out
grep -Fx '1 passed, 0 failed, 1 file error' out

# An anonymous input cannot import a sibling until the caller supplies a workspace.
printf '%s\n' '(export/fn value [] i32/T 42)' > neighbor.dx
source='(import neighbor) (test "import" (= 42 (compile (neighbor/value))))
; Returns the neighboring value.
; @example
; ```dx
; (test "example" (= (read-value) 42))
; ```
(fn read-value [] i32/T (neighbor/value))'
reject - <<< "$source"
grep -F '<stdin>:1:1: neighbor.dx: not found' err
"$dx" test --workspace . - <<< "$source" >| out
grep -Fx 'ok <stdin> · import' out
grep -Fx 'ok <stdin> · example' out
printf '%s\n' '(test "disk" false)' > current.test.dx
"$dx" test --workspace . --stdin-file current.test.dx <<< "$source" >| out
grep -Fx 'ok current.test.dx · import' out
grep -Fx 'ok current.test.dx · example' out
"$dx" test --workspace . --list --stdin-file current.test.dx <<< "$source" >| out
grep -Fx 'current.test.dx:5:19 example' out
grep -Fx '(test "disk" false)' current.test.dx
reject --stdin-file current.test.dx <<< '(test "bad" 1)'
grep -F 'current.test.dx:1:13: test expects bool/T, got i32/T' err
reject - <<< '(test "trap" (= (compile (i32/div 1 0)) 0))'
grep -Fx '<stdin>:1:18: compile-time expression trapped' err

# A cached wide grant must never widen the next single-file request.
mkdir consumer provider
echo '(library "app" (depend dep (path "../provider")))' > consumer/lib.dx
echo '(library "numbers" (expose api))' > provider/lib.dx
echo '(export/fn answer [] i32/T 42)' > provider/api.dx
echo '(import dep/api) (test "dependency" (= (compile (api/answer)) 42))' > consumer/use.test.dx
"$dx" test --workspace . consumer/use.test.dx >| out
grep -Fx 'ok consumer/use.test.dx · dependency' out
reject consumer/use.test.dx
grep -F 'outside the granted directory' err
"$dx" test --workspace . consumer >| out
grep -Fx 'ok consumer/use.test.dx · dependency' out

# Hold the first suite until a second worker has moved on to the fourth.
mkdir workers bin
printf '%s\n' '(test "earlier" true)' > workers/a.test.dx
printf '%s\n' '(test "second" true)' > workers/b.test.dx
printf '%s\n' '(test "third" true)' > workers/c.test.dx
printf '%s\n' '(test "later" true)' > workers/d.test.dx
"$dx" test --jobs 1 workers > order
grep -Fx '4 passed, 0 failed, 0 file errors' order
export DX_ENGINE=$(type -P wasmtime) DX_BARRIER=$work
printf '%s\n' '#!/bin/sh' 'echo 2' > bin/nproc
cp bin/nproc bin/sysctl
# Each test listing and import diagnostic is a single JSON value.
export DX_CAT=$(type -P cat) DX_CHECK_OS=$OSTYPE
cat > bin/cat <<'SH'
#!/bin/sh
case " $* " in
  *' listing '*|*' missing '*) echo external-read >> "$DX_BARRIER/events" ;;
esac
exec "$DX_CAT" "$@"
SH
cat > bin/wasmtime <<'SH'
#!/bin/sh
case " $* " in
  *'/test-wrapper.wasm '*|*'/test-files.wasm '*|*'/test-record.wasm '*|*'/test-output.wasm '*)
    case "$DX_CHECK_OS $* " in
      darwin*' -C native-unwind-info=n '*) ;;
      darwin*|*' native-unwind-info=n '*) echo helper-options >> "$DX_BARRIER/events" ;;
    esac ;;
  *' --invoke run case.wat '*)
    case " $* " in *' native-unwind-info=n '*) echo guest-options >> "$DX_BARRIER/events" ;; esac ;;
esac
case " $* " in
  *'/test-wrapper.wasm --tables '*)
    echo group >> "$DX_BARRIER/events"
    if test -f "$DX_BARRIER/interrupt"; then
      echo 1
      exit 1
    fi ;;
  *'/test-wrapper.wasm '*) echo single >> "$DX_BARRIER/events" ;;
  *' wast '*'/case.wast '*)
    echo scripts >> "$DX_BARRIER/events"
    if test -f "$DX_BARRIER/individual"; then exit 1; fi
    "$DX_ENGINE" "$@" || exit 1
    echo checked >> "$DX_BARRIER/events"
    exit 0 ;;
  *' --invoke run case.wat '*)
    echo run >> "$DX_BARRIER/events"
    if test -f "$DX_BARRIER/interrupt"; then exec "$DX_ENGINE" "$@"; fi
    if grep -q earlier listing; then
      i=0
      while [ "$i" -lt 100 ]; do
        i=$((i + 1))
        if test -f "$DX_BARRIER/later"; then
          : > "$DX_BARRIER/earlier"
          exec "$DX_ENGINE" "$@"
        fi
        sleep .05
      done
      exit 1
    fi
    "$DX_ENGINE" "$@" || exit 1
    if grep -q later listing; then : > "$DX_BARRIER/later"; fi
    exit 0 ;;
esac
exec "$DX_ENGINE" "$@"
SH
chmod +x bin/*
PATH=$work/bin:$PATH "$dx" test --jobs 2 workers > parallel 2>| err
[[ -f earlier && -f later && ! -s err ]] || exit 1
cmp order parallel
printf '%s\n' group run run run run | cmp - events

# A partial plan must fall back before any test runs.
: > interrupt
: >| events
PATH=$work/bin:$PATH "$dx" test --jobs 1 workers > recovered 2>| err
[[ ! -s err ]] || exit 1
cmp order recovered
printf '%s\n' group single run single run single run single run | cmp - events

# Check independent scripts and keep a suite with captured output out of the replay.
rm interrupt
mkdir scripts
for (( i=10; i<30; i++ )); do
  printf '(test "item %s" true)\n' "$i" >"scripts/$i.test.dx"
done
printf '%s\n' '(import std/cli)' '(test "writes" (do (cli/println "from test") true))' >| scripts/10.test.dx
echo '(memory heap 1 2) (test "linear" (= (memory/size heap) 1))' >| scripts/11.test.dx
echo '(table slots funcref 1) (test "grow" (= (table/grow slots (ref/null-func) 4) 1))' >| scripts/14.test.dx
: >| events
PATH=$work/bin:$PATH "$dx" test --jobs 1 scripts > success 2>| err
grep -Fxq '20 passed, 0 failed, 0 file errors' success
[[ ! -s err && $(grep -Fxc 'from test' success) == 1 ]] || exit 1
printf '%s\n' group scripts checked scripts checked run run run | cmp - events

# A strided worker can finish first without changing the report order.
: >| events
PATH=$work/bin:$PATH "$dx" test --jobs 2 scripts >| out 2>| err
cmp success out
[[ ! -s err ]] || exit 1
printf '%s\n' checked checked group run run run scripts scripts > expected
LC_ALL=C sort events | cmp - expected

# The second script group contains a property that fails on its second seed.
printf '%s\n' '(test "step" [seed] (= seed 2147483647))' >| scripts/29.test.dx
: >| events
PATH=$work/bin:$PATH reject --jobs 1 --seed 2147483647 --cases 3 scripts
grep -Fxq '19 passed, 1 failed, 0 file errors' out
grep -Fxq '  case 2 of 3, replay with --seed -2147483648 --cases 1' err
printf '%s\n' group scripts checked scripts run run run run run run run run | cmp - events
cp out grouped
cp err diagnostics
: > individual
: >| events
PATH=$work/bin:$PATH reject --jobs 2 --seed 2147483647 --cases 3 scripts
cmp grouped out
cmp diagnostics err
[[ $(grep -c '^run$' events) == 21 ]] || exit 1

# A false assertion and a trap must each trigger a replay of their group.
rm individual
echo '(test "no" false)' >| scripts/12.test.dx
echo '(test "divide" (= (i32/div 1 0) 0))' >| scripts/29.test.dx
: >| events
PATH=$work/bin:$PATH reject --jobs 2 scripts
grep -Fxq '18 passed, 2 failed, 0 file errors' out
grep -Fq 'FAIL no (returned false)' err
grep -Fq 'FAIL divide (divide by zero)' err
[[ $(grep -c '^scripts$' events) == 2 && $(grep -c '^run$' events) == 20 ]] || exit 1
cp out failed
cp err trapped
: > individual
PATH=$work/bin:$PATH reject --jobs 1 scripts
cmp failed out
cmp trapped err
