#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-rename-edits.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
dx="$repo/dx"
printf '; 🙂\r\n(fn f [(x i32/T)] i32/T (+ x x))\r\n' > original
cp original 'test file.dx'
echo '{"spans":[[14,15],[33,34],[35,36]],"replacement":"longer"}' > expected
"$dx" rename --edits 'test file.dx' 2 9 longer | cmp - expected
"$dx" rename --edits - --offset 33 longer < original | cmp - expected
selector='(inside (form +) (atom x))'
printf '(fn f [(x i32/T)] i32/T (+ x 1))' | "$dx" rename --edits - --select "$selector" longer > selected
echo '{"spans":[[8,9],[27,28]],"replacement":"longer"}' | cmp - selected
if "$dx" rename --edits - --select "$selector" longer < original > out 2> ambiguous; then exit 1; fi
[[ ! -s out ]] || false
grep -Fq 'expected exactly one reference anchor' ambiguous
# Every request uses its own buffer and returns only the requested representation.
"$dx" check --stdio 'test file.dx' > replies <<'REQUESTS'
rename --edits 2 9 longer
rename --offset 14 shorter
check-source "(fn f [(x i32/T)] i32/T (+ x 1))" rename --edits --select (inside (form +) (atom x)) y
rename --edits --offset 14 again
REQUESTS
cat <<'REPLIES' | cmp - replies
{"ok":true,"edits":{"spans":[[14,15],[33,34],[35,36]],"replacement":"longer"}}
{"ok":true,"source":"; 🙂\r\n(fn f [(shorter i32/T)] i32/T (+ shorter shorter))\r\n"}
{"ok":true,"edits":{"spans":[[8,9],[27,28]],"replacement":"y"}}
{"ok":true,"edits":{"spans":[[14,15],[33,34],[35,36]],"replacement":"again"}}
REPLIES
cmp original 'test file.dx'
printf '(fn f [(x i32/T)] i32/T (let y 2 (+ x y)))' > capture.dx
for flag in '' --edits; do
  status=0
  "$dx" rename $flag capture.dx 1 9 y > out 2> "error$flag" || status=$?
  [[ $status == 1 && ! -s out ]] || false
done
cmp error error--edits
grep -Fq 'would change the binding' error
"$dx" rename --help > help
grep -Fq -- '--edits' help
