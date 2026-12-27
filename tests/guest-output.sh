#!/usr/bin/env bash
# Records portable test streams and compares them with a separate native run.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -- "$1" && pwd -P)
if [[ ${3-} == --compare ]]; then
  [[ -x $root/lib/test-host ]] || exit 1
  mode=native
else
  [[ ! -e $root/lib/test-host ]] || exit 1
  mode=portable
  mkdir -- "$2" "$2/streams" "$2/pages"
fi
cd -- "$2"
export DX_CACHE_DIR=$PWD/$mode
cd streams
input=$PWD/output.test.dx
if [[ $mode == portable ]]; then
  cat > output.test.dx <<'DX'
(import std/cli)
(import std/text)
(test "binary" (do
  (cli/write-bytes (byte-array/repeat 65 65523))
  (cli/print "\u0000🌱\nO41\nX00000001\n")
  (cli/eprint "partial")
  true))
(test "seeds" [seed] (do (cli/print (text/format seed)) (cli/eprint "!") (!= seed 1)))
(test "trap" (do (cli/print "before") (cli/eprint "oops") (trap)))
(test "exit" (do (cli/print "exit") (cli/exit 42) true))
(test "zero" (do (cli/exit 0) true))
(test "last" (do (cli/exit 125) true))
(test "invalid" (do (cli/exit 126) true))
(test "comparison" (do (cli/print "diff") (text/= "a" "b")))
(test "after" true)
DX
fi
exercise() {
  local name=$1 expected=$2 status=0
  shift 2
  "$root/dx" test --cases 3 "$@" < "$input" > "$mode-$name.out" 2> "$mode-$name.err" || status=$?
  [[ $status == "$expected" ]] || { cat "$mode-$name.err" >&2; exit 1; }
  if [[ $mode == native ]]; then
    cmp "portable-$name.out" "native-$name.out"
    cmp "portable-$name.err" "native-$name.err"
  fi
}
check() {
  local name=$1 label=$2
  shift 2
  exercise "$name" 1 "$@"
  {
    printf '%65523s' '' | tr ' ' A
    printf '\0🌱\nO41\nX00000001\nok %s · binary\n' "$label"
    printf '01beforeexitdiffok %s · after\n2 passed, 7 failed, 0 file errors\n' "$label"
  } | cmp - "$mode-$name.out"
  grep -Fq "partial!!$label:" "$mode-$name.err"
  grep -Fq 'case 2 of 3, replay with --seed 1 --cases 1' "$mode-$name.err"
  grep -Fq "oops$label:" "$mode-$name.err"
  grep -Fq 'FAIL trap (unreachable)' "$mode-$name.err"
  grep -Fq 'FAIL exit (exit 42)' "$mode-$name.err"
  grep -Fq 'FAIL zero (exit 0)' "$mode-$name.err"
  grep -Fq 'FAIL last (exit 125)' "$mode-$name.err"
  grep -Fq 'FAIL invalid (WebAssembly error)' "$mode-$name.err"
  grep -Fq 'first difference at UTF-16 offset 0' "$mode-$name.err"
}
check saved output.test.dx output.test.dx
check stdin '<stdin>' -
check labeled other.test.dx --stdin-file other.test.dx
check discovered output.test.dx .

if [[ $mode == portable ]]; then
  cat > files.dx <<'DX'
(import std/byte-array)
(import std/cli)
(import/fn close "wasi_snapshot_preview1" "fd_close" [i32/T] i32/T)
(import/fn write "wasi_snapshot_preview1" "fd_write" [i32/T i32/T i32/T i32/T] i32/T)
(test "paths" (and
  (match (cli/read-file-text "files.dx") ((Err _) true) (_ false))
  (match (cli/read-file-text "suite.wasm") ((Err _) true) (_ false))
  (match (cli/read-directory ".") ((Err _) true) (_ false))
  (match (cli/path-kind-at 3 "files.dx") ((Err _) true) (_ false))
  (match (cli/create-directory "new") ((Err _) true) (_ false))
  (match (cli/write-file "new" (byte-array/literal 42)) ((Err _) true) (_ false))
  (match (cli/replace-file "new" (byte-array/literal 42)) ((Err _) true) (_ false))
  (match (cli/rename "new" "other") ((Err _) true) (_ false))
  (match (cli/unlink "files.dx") ((Err _) true) (_ false))
  (match (cli/remove-directory "new") ((Err _) true) (_ false))
  (match (cli/symlink "files.dx" "alias") ((Err _) true) (_ false))
  (do (cli/println "denied") true)))
(test "close" (and
  (= (close 1) 0)
  (= (close 1) 8)
  (= (write 1 0 0 0) 8)
  (do (cli/eprintln "closed") true)
  (= (close 2) 0)
  (= (write 2 0 0 0) 8)))
(test "fresh" (do (cli/println "open") true))
DX
  cat > missing.dx <<'DX'
(import std/cli)
(import/fn pulse "démø" "line\n\"pulse" [] i32/T)
(test "foreign" (do (cli/println "never") (= (pulse) 42)))
(test "pure" true)
DX
  echo '(import/global seed "theme" "seed" i32/T) (test "reads" (= (global/get seed) 42))' > global.dx
  echo '(test "after" true)' > after.dx
  cat > clock.dx <<'DX'
(import/fn resolution "wasi_snapshot_preview1" "clock_res_get" [i32/T i32/T] i32/T)
(import/fn read-clock "wasi_snapshot_preview1" "clock_time_get" [i32/T i64/T i32/T] i32/T)
(import/fn yield "wasi_snapshot_preview1" "sched_yield" [] i32/T)
(import/fn preopen "wasi_snapshot_preview1" "fd_prestat_get" [i32/T i32/T] i32/T)
(import/fn path "wasi_snapshot_preview1" "fd_prestat_dir_name" [i32/T i32/T i32/T] i32/T)
(memory scratch 1)
(export "memory" (memory scratch))
(test "clock" (and
  (= (resolution 1 0) 0)
  (i64/> (memory/load-i64 scratch 0) (i64/literal "0"))
  (= (read-clock 1 (i64/literal "1") 8) 0)
  (= (yield) 0)
  (= (read-clock 1 (i64/literal "1") 16) 0)
  (i64/greater-equal-unsigned (memory/load-i64 scratch 16) (memory/load-i64 scratch 8))))
(test "no directory" (and (= (preopen 3 0) 8) (= (path 3 8 16) 8)))
DX
  printf '%s\n' '(import/fn yield "wasi_snapshot_preview1" "sched_yield" [] i32/T)' \
    '(test "no memory" (= (yield) 0))' > no-memory.dx
  printf '%s\n' '(import/fn read "wasi_snapshot_preview1" "fd_read" [] i32/T)' \
    '(test "invalid" (= (read) 42))' > mismatch.dx
  cat > wrong-write.dx <<'DX'
(import std/cli)
(import/fn write "wasi_snapshot_preview1" "fd_write" [] i32/T)
(test "invalid" (do (cli/println "never") (= (write) 42)))
DX
  # Startup output precedes the arity marker and must survive a middle case trapping.
  cat > resident.dx <<'DX'
(import std/cli)
(import std/text)
(fn boot [] unit/T (do (cli/print "start:") (cli/eprint "err:")))
(start boot)
(test "first" true)
(test "bounds" (= (array/get (array/literal i32/T 1) 2) 0))
(test "last" (and
  (match (cli/read-stdin-text) ((Ok value) (text/= value "")) (_ false))
  (= (array/length (cli/args)) 0)
  (match (cli/env "PATH") ((None) true) (_ false))))
DX
fi
exercise files 0 files.dx
grep -Fxq 'denied' "$mode-files.out"
grep -Fxq 'open' "$mode-files.out"
[[ $(<"$mode-files.err") == closed && ! -e new && ! -e other && ! -e new.dx-stage ]] || exit 1
exercise missing 1 missing.dx
[[ ! -s $mode-missing.out ]] || exit 1
grep -Fxq 'missing.dx: Missing test host function "démø" "line\n\"pulse"' "$mode-missing.err"
exercise mismatch 1 mismatch.dx
[[ ! -s $mode-mismatch.out && $(<"$mode-mismatch.err") == 'mismatch.dx: Incompatible WASI test import' ]] || exit 1
exercise mixed-host 1 --jobs 2 wrong-write.dx clock.dx mismatch.dx after.dx
grep -Fxq 'wrong-write.dx: Incompatible WASI test import' "$mode-mixed-host.err"
grep -Fxq 'mismatch.dx: Incompatible WASI test import' "$mode-mixed-host.err"
grep -Fxq 'ok clock.dx · clock' "$mode-mixed-host.out"
grep -Fxq 'ok clock.dx · no directory' "$mode-mixed-host.out"
grep -Fxq 'ok after.dx · after' "$mode-mixed-host.out"
grep -Fxq '3 passed, 0 failed, 2 file errors' "$mode-mixed-host.out"
exercise no-memory 1 no-memory.dx
grep -Fq 'FAIL no memory (WebAssembly error)' "$mode-no-memory.err"
exercise pure 0 --filter pure missing.dx
exercise empty 1 --filter absent global.dx
grep -Fxq 'No tests match "absent"' "$mode-empty.err"
exercise imports 1 missing.dx global.dx after.dx
grep -Fxq 'global.dx: Missing test host global "theme" "seed"' "$mode-imports.err"
grep -Fxq 'ok after.dx · after' "$mode-imports.out"
grep -Fxq '1 passed, 0 failed, 2 file errors' "$mode-imports.out"
for file in output.test.dx resident.dx missing.dx files.dx mismatch.dx clock.dx; do
  printf 'list\r\ntest\ntest\nlist\rtest' |
    "$root/dx" test --cases 3 --stdio "$file" > "$mode-$file.out" 2> "$mode-$file.err"
  [[ ! -s $mode-$file.err && $(wc -l < "$mode-$file.out") -eq 5 ]] || exit 1
  if [[ $mode == native ]]; then cmp "portable-$file.out" "native-$file.out"; fi
done

# Each stream has three test replies and two listings.
check_replies() {
  local file=$mode-$1.out matches
  matches=$(grep -Fc "$2" "$file") || matches=0
  if [[ $matches != 3 ]]; then
    printf 'Expected three replies containing %s in %s but found %s\n' "$2" "$file" "$matches" >&2
    exit 1
  fi
}
check_replies output.test.dx 'case 2 of 3, replay with --seed 1 --cases 1'
check_replies resident.dx 'start:ok resident.dx · first\nstart:start:ok resident.dx · last'
check_replies resident.dx '2 passed, 1 failed, 0 file errors'
check_replies resident.dx 'FAIL bounds (array element access out of bounds)'
check_replies missing.dx 'Missing test host function'
check_replies mismatch.dx 'Incompatible WASI test import'
check_replies clock.dx '2 passed, 0 failed, 0 file errors'
check_replies files.dx '3 passed, 0 failed, 0 file errors'

cd ../pages
# The reporter reserves each fence's error file for compiler diagnostics.
if [[ $mode == portable ]]; then
  mkdir examples
  echo '(test "extra" true)' > examples/extra.test.dx
  cat > single.md <<'MD'
# Output

```dx
(import std/cli)
(test "output" (do (cli/println "trace") true))
```
MD
  cp single.md multi.md
  cat >> multi.md <<'MD'

```dx
(test "fail" (= 1 2))
```
MD
  cat > broken.md <<'MD'
# Broken

```dx
(test "one" 1)
```

```dx
(test "two" 2)
```

```dx
(test "three" true)
```
MD
fi
input=$PWD/multi.md
exercise draft 1 --stdin-file draft.md
grep -Fxq 'ok draft.md · output' "$mode-draft.out"
grep -Fxq 'draft.md:9:14: FAIL fail (returned false)' "$mode-draft.err"
exercise single 0 single.md
[[ ! -s $mode-single.err ]] || exit 1
grep -Fxq 'trace' "$mode-single.out"
exercise mixed 1 broken.md multi.md examples
grep -Fxq 'ok broken.md · three' "$mode-mixed.out"
grep -Fxq 'ok multi.md · output' "$mode-mixed.out"
grep -Fxq 'ok examples/extra.test.dx · extra' "$mode-mixed.out"
grep -Fxq '3 passed, 1 failed, 1 file error' "$mode-mixed.out"
grep -Fxq 'broken.md:4:13: test expects bool/T, got i32/T' "$mode-mixed.err"
grep -Fxq 'broken.md:8:13: test expects bool/T, got i32/T' "$mode-mixed.err"
grep -Fxq 'multi.md:9:14: FAIL fail (returned false)' "$mode-mixed.err"
exercise filtered 0 --filter output multi.md
[[ ! -s $mode-filtered.err ]] || exit 1
grep -Fxq '1 passed, 0 failed, 0 file errors' "$mode-filtered.out"
exercise absent 1 --filter absent multi.md
grep -Fxq 'No tests match "absent"' "$mode-absent.err"
