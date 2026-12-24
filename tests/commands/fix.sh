#!/usr/bin/env bash
# Checks delimiter repair on files, stdin and closed output pipes.
set -euo pipefail
source "$(dirname -- "$0")/edit-fixture.sh"
fix=(fix --compiler "$compiler")
broken=$'(fn f [] i32/T\r\n  (+ 1 2 ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)"'
fixed=$'(fn f [] i32/T\r\n  (+ 1 2)) ; ))\r\n; gap\r\n(fn g [] text/T "🙂;)")'
edits="code.dx:2:9: insert '))'"$'\n'"code.dx:4:22: insert ')'"$'\n'
printf %s "$broken" >code.dx
printf %s "$fixed" >repaired
invoke 0 "$fixed" code.dx "${fix[@]}" -
invoke 0 "${edits//code.dx/<stdin>}" code.dx "${fix[@]}" --edits -
invoke 0 "$edits" /dev/null "${fix[@]}" --edits code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits --write code.dx
grep -Fq 'Usage: dx fix' err
invoke 1 '' /dev/null "${fix[@]}" --write --edits code.dx
grep -Fq 'Usage: dx fix' err
printf %s "$broken" | cmp - code.dx

# Wait for the reader to close before either command can write a byte.
mkfifo pipe
: <pipe &
reader=$!
exec 5>pipe
wait "$reader"
for mode in fix fmt; do
  status=0
  "$repo/dx" "$mode" --compiler "$compiler" - <repaired >&5 2>err || status=$?
  if [[ $status != 1 || -s err ]]; then
    printf 'Unexpected %s result on closed pipe (%s)\n' "$mode" "$status" >&2
    cat err >&2
    exit 1
  fi
done
exec 5>&-

invoke 1 '' code.dx "${fix[@]}" --write -
grep -Fq 'Cannot write to stdin' err
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx
printf %s "$broken" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
cmp repaired code.dx
invoke 0 "$fixed" /dev/null "${fix[@]}" code.dx

# A comment containing a bracket must survive repair of the preceding binding.
pair=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2)] ; ]\n    answer))'
complete=$'(fn f [] i32/T\n  (let/* [(x 1) (answer (+ x 2))] ; ]\n    answer))'
printf %s "$pair" >code.dx
invoke 0 "code.dx:2:32: insert ')'"$'\n' /dev/null "${fix[@]}" --edits code.dx
invoke 0 "$complete" /dev/null "${fix[@]}" code.dx
printf %s "$pair" | cmp - code.dx
invoke 0 '' /dev/null "${fix[@]}" --write code.dx
printf %s "$complete" | cmp - code.dx
invoke 0 '' /dev/null check --compiler "$compiler" code.dx

printf '(f :' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --edits code.dx
mv err diagnostic
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
cmp diagnostic err
grep -Fq 'code.dx:1:4: expected a name' err
printf '(f :' | cmp - code.dx
printf '(fn f [] i32/T\n 1' >code.dx
invoke 1 '' /dev/null "${fix[@]}" --write code.dx
grep -Fq 'code.dx:2:2: ambiguous indentation' err
printf '(fn f [] i32/T\n 1' | cmp - code.dx
