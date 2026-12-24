#!/usr/bin/env bash
# Checks exact source output and diagnostics for proposed selector edits.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx edit XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
work=$PWD
file=$work/revision.dx
input=$'; 42 stays here 🙂\r\n(fn answer [] i32/T 42)'
expected=$'; 42 stays here 🙂\r\n(fn answer [] i32/T 43)'
patch='(replace (atom 42) 43)'
printf %s "$input" >"$file"
source_command=(select --compiler "$compiler" --source)

invoke() {
  local code=$1 output=$2 stdin=$3 status=0
  shift 3
  "$repo/dx" "$@" <"$stdin" >out 2>err || status=$?
  if [[ $status != "$code" ]] || ! printf %s "$output" | cmp - out; then
    printf 'Unexpected result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}

invoke 0 "$expected" /dev/null "${source_command[@]}" "$patch" "$file"
mv out edited
invoke 0 '' edited check --compiler "$compiler" -
invoke 0 "$expected" "$file" "${source_command[@]}" --check "$patch" -
invoke 2 '' "$file" "${source_command[@]}" '(replace (atom 42) 43 :expect 2)' -
grep -Fq 'edit 1 expected 2 matches, found 1' err
printf '%s\n' "$input" >terminated
invoke 0 "$expected"$'\n' terminated "${source_command[@]}" "$patch" -

client='(import revision) (fn root [] i32/T (+ (revision/answer) 42))'
printf %s "$client" >client
invoke 0 "${client/42/43}" client "${source_command[@]}" --check --workspace "$work" "$patch" -
invoke 2 '' client "${source_command[@]}" --check "$patch" -
grep -Fq 'revision.dx: not found' err
invoke 2 '' "$file" "${source_command[@]}" --check '(replace (atom 42) true)' -
grep -Eq '^<stdin>:2:.*function result expects i32/T' err
for atom in absent stays; do
  invoke 1 '' "$file" "${source_command[@]}" "(replace (atom $atom) 1)" -
  [[ ! -s err ]]
done

for option in --write --forms --spans --json; do
  invoke 2 '' /dev/null "${source_command[@]}" "$option" "$patch" "$file"
done
invoke 2 '' /dev/null "${source_command[@]}" "$patch" "$file" "$file"
invoke 2 '' /dev/null "${source_command[@]}" "$patch" "$work"
invoke 2 '' /dev/null "${source_command[@]}" '(atom answer)' "$file"
printf %s "$input" | cmp - "$file"
