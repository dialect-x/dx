#!/usr/bin/env bash
# Compares offset, selector and line queries across one edit to the imported declaration.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx positions.XXXXXXXX")
source tests/commands/query-fixture.sh
./dx build --compiler "$compiler" tests/fixtures/position-queries.dx -o "$work/expect.wasm"
cd "$work"
export DX_COMPILER=$compiler
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm "$work"
entry=$work/calls.dx
cp calls.dx original

flags=(--compiler "$compiler")
selector='(atom value)'
scoped='(inside (form fn use) (atom h/value))'
check imported select "${flags[@]}" --json '(atom h/value)' "$entry"
check selected select "${flags[@]}" --json "$selector" "$entry"
for mode in type definition; do
  query=("$mode" "${flags[@]}" "$entry")
  check "$mode" "${query[@]}" 3 41
  check "$mode" "${query[@]}" --offset 87
  check "$mode-batch" "${query[@]}" --offsets 88 0 87 27 79 113 139
  check "$mode-local" "${query[@]}" --select "$selector"
  if [[ ! $pid ]]; then start_checker; fi
  ask matches "$mode-matches" "$mode" --select '(any (atom value) (atom h/value) (atom value))'
  ask matches "$mode-single" "$mode" --select "$scoped"
done
type_query=(type "${flags[@]}" "$entry")
check empty "${type_query[@]}" --select '(atom missing)'
reject 1 'returns atoms' "${type_query[@]}" --select '(form missing)'
reject 1 'returns atoms' "${type_query[@]}" --select '(any (atom value) (form missing))'
reject 2 'Usage: dx definition' definition "${flags[@]}" "$entry" --select

ask definition fn-target definition 2 5
ask definition fn-target definition 3 33
ask definition param-target definition 4 14
ask definition param-target definition 4 40
refs=(references "${flags[@]}" "$entry")
check fn-refs "${refs[@]}" 2 5
check param-refs "${refs[@]}" --offset 140
check definition-single "${refs[@]}" --select "$scoped"
for name in missing value; do
  reject 1 'exactly one' "${refs[@]}" --select "(atom $name)"
done
reject 2 'Usage: dx references' "${refs[@]}" --offsets 1 2

rename=(rename "${flags[@]}" "$entry")
for anchor in '4 14' '--offset 139' '--select (inside (form value ->) (atom value))'; do
  check preview "${rename[@]}" "${anchor%% *}" "${anchor#* }" action
  cmp original calls.dx
done
reject 1 'exactly one' "${rename[@]}" --select "$selector" action
reject 1 'explicit local binding' "${rename[@]}" 2 5 action
reject 2 'Usage: dx rename' "${rename[@]}" 4 14
cmp original calls.dx

check hole type "${flags[@]}" --with-definition sample.dx --select '(atom _)'
both=(type "${flags[@]}" --with-definition "$entry")
ask types type-offsets type --offsets 87 0 139 87
ask definitions definition-offsets definition --offsets 87 0 139 87
check both-offsets "${both[@]}" --offsets 87 0 139 87
ask matches both-offsets type --with-definition --offsets 87 0 139 87
all='(any (atom value) (atom h/value))'
ask matches type-matches type --select "$all"
ask matches definition-matches definition --select "$all"
check both-matches "${both[@]}" --select "$all"
ask matches both-matches type --with-definition --select "$all"
reject 1 'splits a surrogate pair' "${both[@]}" --offsets 0 72
reject 2 '--with-definition' "${both[@]}" 1 1
check empty "${both[@]}" --select '(atom missing)'
reject 1 'splits a surrogate pair' "${type_query[@]}" --offset 72
reject 1 'splits a surrogate pair' "${type_query[@]}" --offsets 87 72
reject 2 'Usage: dx type' "${type_query[@]}" --offsets
reject 1 'no definition' definition "${flags[@]}" "$entry" --offset 0
reject 1 'outside source' "${type_query[@]}" --offset 2147483647
for value in -1 1.5 2147483648; do
  reject 2 'Usage: dx type' "${type_query[@]}" --offset "$value"
done

check definition definition calls.dx 3 41
ask definition fn-target definition 3 33
ask definition import-target definition 3 41
cat edited >|helper.dx
ask definition moved-target definition 3 41
check param definition calls.dx 4 41
reject 1 'no definition at this position' definition calls.dx 3 1
reject 2 'Usage: dx definition' definition calls.dx 0 1
invoke 0 definition --help
grep -Fq 'Usage: dx definition' actual
stop_session

# The ordinary source has no import to invalidate when this example's dependency moves.
entry=$work/marked.dx
printf '%s' '(export/fn value [] i32/T 2)' >|helper.dx
check type type "$entry" 4 17
check definition definition --stdin-file "$entry" --offset 63 <marked.dx
check marked-refs references "$entry" 4 17
check marked-definitions definition "$entry" --offsets 63 88 0
check marked-both type --with-definition "$entry" --offsets 63 88 0
reject 1 'splits a surrogate pair' definition "$entry" --offset 56
start_checker
ask definition import-target definition 4 17
ask matches marked-refs references --offset 63
ask definitions marked-definitions definition --offsets 63 88 0
ask matches marked-both type --with-definition --offsets 63 88 0
cat edited >|helper.dx
ask definition moved-target definition 4 17
printf '%s' '(export/fn wrong [] i32/T 2)' >|helper.dx
ask_exact marked-error definition 4 17
ask_exact marked-error references --offset 63
ask_exact marked-error type --with-definition --offsets 63 88 0
ask_exact marked-ok check
cat edited >|helper.dx
ask definition moved-target definition 4 17
stop_session

# Query both the colon and the parameter name before moving the imported declaration.
entry=$work/labels.dx
check label-path definition "$entry" 3 31
check label-types type "$entry" --offsets 87 141 91
check label-refs references "$entry" --offset 88
start_checker
ask definition label-target definition 4 38
ask types label-types type --offsets 87 141 91
ask matches label-refs references --offset 138
cat moved-picker >|picker.dx
ask definition moved-label definition 3 31
check moved-label-path definition "$entry" --offset 142
stop_session
