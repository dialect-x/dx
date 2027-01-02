#!/usr/bin/env bash
# Compares a Git-selected lint run with an explicit list of affected files.
set -euCo pipefail
source "$(dirname -- "$0")/test-fixture.sh" "$@"
work=$(scratch_directory lint-changed)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
export GIT_CEILING_DIRECTORIES=${work%/*}
cd "$work"
run_lint() {
  run_selection lint "$@"
}
run_lint 1 --changed --list
grep -Fq 'inside a Git working tree' err
mkdir 'one λ'
cd 'one λ'
fixture_git init -q
mkdir -p clock app/std
printf '%s\n' '(library "clock" (expose time))' > clock/lib.dx
printf '%s\n' '; @returns-unit s' '(export/fn now [] i32/T 8)' > clock/time.dx
printf '%s\n' '(library "app" (depend clock (path "../clock")))' > app/lib.dx
printf '%s\n' '(import clock/time)' '; @param-unit delay s' '(fn wait [(delay i32/T)] i32/T delay)' \
  '(export/fn run [] i32/T (wait (time/now)))' > app/delay.dx
printf '%s\n' '(import delay)' '(fn use [] i32/T (delay/run))' > app/std/view.dx
printf '%s\n' '(fn unrelated [] i32/T false)' > app/other.dx
printf '%s\n' 'ignored.dx' > .gitignore
printf '%s\n' '(fn spare [] i32/T 0)' > ignored.dx
# Before the first commit both tracked and untracked files count.
run_lint 0 --workspace . --changed --list app
printf '%s\n' app/delay.dx app/lib.dx app/other.dx app/std/view.dx | cmp - "$work/out"
fixture_git add .
run_lint 0 --changed --list
printf './%s\n' app/delay.dx app/lib.dx app/other.dx app/std/view.dx clock/lib.dx clock/time.dx | cmp - "$work/out"
fixture_git commit -qm baseline
run_lint 0 --changed --list --explain
[[ ! -s $work/out && ! -s $work/err ]] || false
run_lint 0 --changed --rule all
[[ ! -s $work/out && ! -s $work/err ]] || false
run_lint 1 --changed missing.dx
grep -Fq 'Cannot resolve lint source: missing.dx' "$work/err"
run_lint 1 --workspace app --changed --list clock
grep -Fq 'inside the granted workspace' "$work/err"

# A tag edit affects a caller and a transitive importer under a local std directory.
# Leave the unrelated type error in place to detect an accidental full check.
sed 's/@returns-unit s/@returns-unit ms/' clock/time.dx > "$work/edited"
mv "$work/edited" clock/time.dx
for pass in unstaged staged; do
  run_lint 0 --workspace . --changed --list app
  printf '%s\n' app/delay.dx app/std/view.dx | cmp - "$work/out"
  [[ ! -s $work/err ]] || false
  if [[ $pass == unstaged ]]; then fixture_git add clock/time.dx; fi
done
run_lint 0 --workspace . --changed --explain --list app
printf '%s\n' app/delay.dx app/std/view.dx | cmp - "$work/out"
printf '%s\n' 'app/delay.dx: input clock/time.dx' 'app/std/view.dx: input clock/time.dx' | cmp - "$work/err"
run_lint 3 --workspace . --changed --rule all --deny-warnings --sexp app
grep -Fq 'warning unit-mismatch' "$work/out"
[[ ! -s $work/err ]] || false
mv "$work/out" "$work/selected"
run_lint 3 --workspace . --rule all --deny-warnings --sexp app/delay.dx app/std/view.dx
cmp "$work/selected" "$work/out"
fixture_git commit -qm units
run_lint 0 --workspace . --changed --list app
[[ ! -s $work/out ]] || false
cd app
run_lint 3 --workspace .. --changed --base HEAD^ --rule unit --deny-warnings --explain delay.dx
grep -Fq 'Result unit declared here. @returns-unit ms' "$work/out"
run_lint 0 --workspace .. --base HEAD^ --changed --list --explain std/view.dx other.dx ./delay.dx
printf '%s\n' std/view.dx ./delay.dx | cmp - "$work/out"
printf '%s\n' 'std/view.dx: input clock/time.dx' './delay.dx: input clock/time.dx' | cmp - "$work/err"
cd ..

# Probe missing locks, ancestor manifests and deleted modules as graph inputs.
printf '\n' >> clock/lib.dx
run_lint 0 --workspace . --changed --list app/other.dx
printf '%s\n' app/other.dx | cmp - "$work/out"
fixture_git show HEAD:clock/lib.dx >| clock/lib.dx
printf '\n' > app/dx.lock
fixture_git add app/dx.lock
fixture_git commit -qm stale
mv app/dx.lock "$work/lock"
run_lint 0 --workspace . --changed --list --explain app/delay.dx
printf '%s\n' app/delay.dx | cmp - "$work/out"
printf '%s\n' 'app/delay.dx: input app/dx.lock' | cmp - "$work/err"
run_lint 0 --workspace . --changed --sexp app/delay.dx
grep -Fq '(lint 1 ' "$work/out"
fixture_git add -u
fixture_git commit -qm removed
odd=$'app/new λ\ncase.dx'
printf '%s\n' '(fn fresh [] i32/T (let spare 1 0))' > "$odd"
run_lint 0 --workspace . --changed --print0 app
[[ ! -s $work/err ]] || false
mv "$work/out" "$work/paths"
run_lint 0 --workspace . --changed --print0 --explain app
cmp "$work/paths" "$work/out"
printf '%s\0' "$odd" | cmp - "$work/out"
printf '%s\n' '"app/new λ\ncase.dx": input "app/new λ\ncase.dx"' | cmp - "$work/err"
run_lint 3 --workspace . --deny-warnings --changed app
grep -Fq "No read of 'spare'" "$work/out"
mv clock/time.dx "$work/removed"
run_lint 0 --workspace . --changed --list --explain "$odd" app/delay.dx app/other.dx
printf '%s\n' "$odd" app/delay.dx | cmp - "$work/out"
printf '%s\n' '"app/new λ\ncase.dx": input "app/new λ\ncase.dx"' 'app/delay.dx: could not resolve inputs' | cmp - "$work/err"
run_lint 1 --workspace . --changed --rule all --deny-warnings app
grep -Fq 'time.dx: not found' "$work/err"
grep -Fq "No read of 'spare'" "$work/out"

run_lint 1 --changed --base no-such-commit
grep -Fq 'Cannot resolve lint base commit' "$work/err"
run_lint 1 --workspace app --changed --list clock/lib.dx
grep -Fq 'inside the granted workspace' "$work/err"
run_lint 2 --base HEAD app
run_lint 2 --list app
run_lint 2 --changed --print0 --list app
run_lint 2 --changed --base --help app
run_lint 2 --changed --stdin-file app/delay.dx </dev/null
run_lint 2 --preview-fix --changed app/delay.dx
run_lint 2 --changed --sexp --list
run_lint 2 --changed --list --explain --rule all
run_lint 2 --changed --print0 --explain --deny-warnings
run_lint 2 --changed --explain app

# A missing local import can change which implementation supplies a unit annotation.
mkdir -p "$work/loose/sub"
cd "$work/loose"
fixture_git init -q
printf '%s\n' '(import sub/reader)' '(fn consumer [] i32/T (reader/read))' > main.dx
printf '%s\n' '; @returns-unit ms' '(export/fn n [] i32/T 12)' > word.dx
printf '%s\n' '; @returns-unit s' '(export/fn n [] i32/T 12)' > sub/word.dx
printf '%s\n' '(import word)' '; @param-unit value s' '(fn take [(value i32/T)] i32/T value)' \
  '(export/fn read [] i32/T (take (word/n)))' > sub/reader.dx
printf '%s\n' '{"price":2}' > prices.json
printf '%s\n' '(import "prices.json" :as cfg)' '(fn cost [] i32/T (cfg/price))' > cost.dx
fixture_git add .
fixture_git commit -qm local
run_lint 0 --workspace . --rule unit --deny-warnings sub/reader.dx
mv sub/word.dx "$work/local"
run_lint 0 --workspace . --changed --list --explain sub
printf '%s\n' sub/reader.dx | cmp - "$work/out"
printf '%s\n' 'sub/reader.dx: input sub/word.dx' | cmp - "$work/err"
run_lint 3 --workspace . --changed --rule unit --deny-warnings sub
grep -Fq 'warning [unit-mismatch]' "$work/out"
fixture_git add -u
fixture_git commit -qm inherited
printf '%s\n' '{"price":3}' >| prices.json
run_lint 0 --changed --list
printf '%s\n' ./cost.dx | cmp - "$work/out"
printf '\n' >> main.dx
run_lint 0 --workspace . --changed --list --explain sub
printf '%s\n' sub/reader.dx | cmp - "$work/out"
printf '%s\n' 'sub/reader.dx: input main.dx' | cmp - "$work/err"
echo 'Git changes selected the affected lint reports and preserved their order, warnings and failures'
