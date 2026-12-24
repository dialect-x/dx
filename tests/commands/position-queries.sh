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

invoke() {
  local status=0 expected=$1
  shift
  "$query_dx" "$@" >|actual 2>|error || status=$?
  if [[ $status != "$expected" ]]; then cat error >&2; exit 1; fi
  if (( expected )); then
    [[ ! -s actual ]]
  else
    [[ ! -s error ]] || { cat error >&2; exit 1; }
  fi
}
check() {
  local file=$1
  shift
  invoke 0 "$@"
  diff -u "$file" actual
}
reject() {
  local status=$1 message=$2
  shift 2
  invoke "$status" "$@"
  grep -Fq -- "$message" error || { cat error >&2; exit 1; }
}
ask() {
  local field=$1 file=$2 reply
  shift 2
  printf '%s\n' "$*" >&3
  IFS= read -r -t 20 reply <&4 || { echo "Missing reply for $*" >&2; exit 1; }
  printf '{"ok":true,"%s":%s}\n' "$field" "$(<"$file")" >|expected
  printf '%s\n' "$reply" | diff -u expected -
}

flags=(--compiler "$compiler")
selector='(atom value)'
scoped='(inside (form fn use) (atom h/value))'
check imported select "${flags[@]}" --json '(atom h/value)' "$entry"
check selected select "${flags[@]}" --json "$selector" "$entry"
for mode in type definition; do
  query=("$mode" "${flags[@]}" "$entry")
  check "$mode" "${query[@]}" 3 41
  check "$mode" "${query[@]}" --offset 95
  check "$mode-batch" "${query[@]}" --offsets 96 0 95 35 87 121 147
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

ask definition fn-target definition 2 13
ask definition fn-target definition 3 33
ask definition param-target definition 4 14
ask definition param-target definition 4 40
refs=(references "${flags[@]}" "$entry")
check fn-refs "${refs[@]}" 2 13
check param-refs "${refs[@]}" --offset 148
check definition-single "${refs[@]}" --select "$scoped"
for name in missing value; do
  reject 1 'exactly one' "${refs[@]}" --select "(atom $name)"
done
reject 2 'Usage: dx references' "${refs[@]}" --offsets 1 2

rename=(rename "${flags[@]}" "$entry")
for anchor in '4 14' '--offset 147' '--select (inside (form value ->) (atom value))'; do
  check preview "${rename[@]}" "${anchor%% *}" "${anchor#* }" action
  cmp original calls.dx
done
reject 1 'exactly one' "${rename[@]}" --select "$selector" action
reject 1 'explicit local binding' "${rename[@]}" 2 13 action
reject 2 'Usage: dx rename' "${rename[@]}" 4 14
cmp original calls.dx

check hole type "${flags[@]}" --with-definition sample.dx --select '(atom _)'
both=(type "${flags[@]}" --with-definition "$entry")
ask types type-offsets type --offsets 95 0 147 95
ask definitions definition-offsets definition --offsets 95 0 147 95
check both-offsets "${both[@]}" --offsets 95 0 147 95
ask matches both-offsets type --with-definition --offsets 95 0 147 95
all='(any (atom value) (atom h/value))'
ask matches type-matches type --select "$all"
ask matches definition-matches definition --select "$all"
check both-matches "${both[@]}" --select "$all"
ask matches both-matches type --with-definition --select "$all"
reject 1 'splits a surrogate pair' "${both[@]}" --offsets 0 80
reject 2 '--with-definition' "${both[@]}" 1 1
check empty "${both[@]}" --select '(atom missing)'
reject 1 'splits a surrogate pair' "${type_query[@]}" --offset 80
reject 1 'splits a surrogate pair' "${type_query[@]}" --offsets 95 80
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
stop_checker
