#!/usr/bin/env bash
# Checks a copy of the tasks example with the selected project launcher.
set -EeuCo pipefail
trap 'echo "Project task check failed at ${BASH_SOURCE[0]}:$LINENO (status $?)." >&2' ERR
unset CDPATH
dx=$1
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-project-tasks.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
"$dx" test . > "$work/tests"
grep -Fxq '7 passed, 0 failed, 0 file errors' "$work/tests"
"$dx" build . -o "$work/tasks.wasm"
[[ ${2-} == --native ]] || exit 0

# Use the same command with different task names and grants.
task() {
  "$dx" run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq --read-dir "$1" . "$2"
}
task . list | cmp - <(printf 'Ada\nLin\nSam\n')
task . duplicates | cmp - <(printf 'Ada\nLin\n')
printf 'list\n\n duplicates\r\n' | task . batch | cmp - <(printf 'Ada\nLin\nSam\nAda\nLin\n')
# A command from the copied project receives the caller's stream without a data directory.
project=$PWD
(
  cd "$work"
  stream=("$dx" run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq --project "$project" --target tasks stream)
  printf 'duplicates\r\nAda\nLin\nAda\n' | "${stream[@]}" | cmp - <(printf 'Ada\n')
  printf 'list\nLin\nAda\nAda\n' | "${stream[@]}" | cmp - <(printf 'Ada\nLin\n')
  code=0
  printf 'save\nAda\n' | "${stream[@]}" > refused 2> reason || code=$?
  [[ $code == 2 && ! -s refused ]] || false
  grep -Fq 'expected list or duplicates' reason
)
status=0
"$dx" run --allow-run /usr/bin/sort . jobs "$work/name-filter" > "$work/jobs" 2> "$work/no-terminal" || status=$?
[[ $status == 2 && ! -s $work/jobs ]] || false
grep -Fq -- '--allow-terminal' "$work/no-terminal"
status=0
task . prompt > "$work/denied" 2> "$work/grant" || status=$?
[[ $status == 2 && ! -s $work/denied ]] || false
grep -Fq -- '--allow-terminal' "$work/grant"
status=0
"$dx" run --allow-run /usr/bin/sort --read-dir . . list > "$work/output" 2> "$work/error" || status=$?
[[ $status == 2 && ! -s $work/output ]] ||
  { echo "Expected a denied task with empty output and status 2, got $status." >&2; exit 1; }
grep -Fq -- '--allow-run /usr/bin/uniq' "$work/error"

# A missing input fails the first stage even though uniq successfully reads zero lines.
mkdir "$work/data"
failure=0
# BSD sort can omit the input name, so compare the same invocation with no granted variables.
(cd "$work/data" && env -i /usr/bin/sort names.txt) 2> "$work/expected" || failure=$?
status=0
task "$work" list > "$work/empty" 2> "$work/missing" || status=$?
[[ $failure != 0 && $status == "$failure" && ! -s $work/empty && -s $work/expected ]] ||
  { echo "Expected empty output and sort's failure status $failure, got $status." >&2; exit 1; }
cmp "$work/expected" "$work/missing"

# Stream more than a pipe buffer from sort to uniq, then repeat the original task offline.
awk 'BEGIN { for (i = 0; i < 131072; i++) print "Lin\nAda\nLin\nAda" }' > "$work/data/names.txt"
task "$work" duplicates | cmp - <(printf 'Ada\nLin\n')

# Saving requires write access and replaces an older report without writing to stdout.
printf 'previous report\n' > "$work/data/report.txt"
status=0
task "$work" save > "$work/preview" 2> "$work/read-only" || status=$?
[[ $status == 2 && ! -s $work/preview ]] || false
grep -Fq -- '--write-dir .' "$work/read-only"
printf 'previous report\n' | cmp - "$work/data/report.txt"
"$dx" run --allow-run /usr/bin/sort --allow-run /usr/bin/uniq --write-dir "$work" . save > "$work/saved"
[[ ! -s $work/saved ]] || false
printf 'Ada\nLin\n' | cmp - "$work/data/report.txt"
task . list | cmp - <(printf 'Ada\nLin\nSam\n')
"$dx" build . -o "$work/repeated.wasm"
cmp "$work/tasks.wasm" "$work/repeated.wasm"
echo 'Verified the task pipeline, a missing input, a saved report and a repeated offline run'
