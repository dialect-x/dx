#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/text-format.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-text-format.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
client=verify/format-parts.test.dx
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y "$work/check.wasm")

./dx test "$client"
./dx build verify/text-format.dx -o "$work/check.wasm"
./dx build --module "$client" -o "$work/inline.wasm"
for n in 2 3 4 130; do
  {
    printf '(import std/text) (fn check ['
    for ((i=0; i<n; i++)); do printf '(x%d text/T)' "$i"; done
    printf '] text/T (text/format'
    for ((i=0; i<n; i++)); do printf ' x%d' "$i"; done
    printf '))\n'
  } | ./dx build --module - -o "$work/$n.wasm"
done

# Shared and inline joins must give the same arithmetic and UTF-16 obligations.
for id in 2 3 4 inline 130; do
  wasm-tools validate "$work/$id.wasm"
  "${runtime[@]}" < "$work/$id.wasm" | cmp - <(printf 'text format verified\n')
  "${runtime[@]}" --query < "$work/$id.wasm" > "$work/$id.smt2"
  "${runtime[@]}" --validation-query < "$work/$id.wasm" > "$work/$id-units.smt2"
  if [[ $id != 2 ]]; then
    cmp "$work/2.smt2" "$work/$id.smt2"
    cmp "$work/2-units.smt2" "$work/$id-units.smt2"
  fi
done
grep -Fx '(check-sat)' "$work/2.smt2" >/dev/null
grep -Fx '(check-sat)' "$work/2-units.smt2" >/dev/null
printf 'Verified shared and inline text formats\n'

# Each control must still be well-typed Wasm.
reject_format() {
  local file="$work/$2.wasm" status=0
  wasm-tools print "$work/$1.wasm" | sed "$3" | wasm-tools parse - -o "$file"
  wasm-tools validate "$file"
  "${runtime[@]}" < "$file" > "$file.out" 2> "$file.err" || status=$?
  [[ $status == 1 && ! -s $file.out ]]
  cmp "$file.err" <(printf 'text format not verified\n')
  printf 'Rejected %s\n' "$2"
}

reject_format 3 lost-sign 's/^    i32\.or$/    i32.xor/'
reject_format 2 wrong-offset '/^    local\.tee 3$/,/^    array\.copy /s/^    local\.get 0$/    local.get 1/'
reject_format 3 wrong-direction 's/^    i32\.sub$/    i32.add/'
reject_format 3 missing-validation '/^    array\.copy /,$ { /^    return_call [0-9][0-9]*$/d; }'
reject_format 2 wrong-source '/^    local\.tee 3$/,/^    array\.copy /s/^    local\.get 1$/    local.get 0/'

# The second array read must keep the guard against a missing predecessor.
reject_format 2 unguarded '/^ *i32\.const 55$/,/^ *unreachable$/s/i32\.or$/i32.and/'
reject_format 2 wrong-class 's/i32\.const 27$/i32.const 26/'
reject_format 2 wrong-low 's/i32\.const 55$/i32.const 54/'
reject_format 2 wrong-high 's/i32\.const 54$/i32.const 55/'

for id in lost-sign wrong-offset; do
  "${runtime[@]}" --query < "$work/$id.wasm" > "$work/$id.smt2"
  grep -Fx '(check-sat)' "$work/$id.smt2" >/dev/null
  if cmp -s "$work/2.smt2" "$work/$id.smt2"; then exit 1; fi
done
for id in wrong-class wrong-low wrong-high; do
  "${runtime[@]}" --validation-query < "$work/$id.wasm" > "$work/$id.smt2"
  grep -Fx '(check-sat)' "$work/$id.smt2" >/dev/null
  if cmp -s "$work/2-units.smt2" "$work/$id.smt2"; then exit 1; fi
done
if $check; then exit 0; fi

prove_format() {
  local answer
  answer=$({
    sed '/^(check-sat)$/d' "$work/$1.smt2"
    printf '%s\n(check-sat)\n' "$3"
  } | z3 -T:10 -in)
  [[ $answer == "$2" ]] || { printf 'Expected %s, got %s\n' "$2" "$answer" >&2; exit 1; }
  printf '%s returned %s\n' "$1" "$answer"
}

prove_format inline unsat ''
# Prefixes from lengths [2147483647, 1, 0] lose the sign on the third step with XOR.
prove_format lost-sign sat '(assert (and (= flags #xffffffff) (= at #x80000000) (= n #x00000000)))'
prove_format wrong-offset sat '(assert (and (= flags #x00000001) (= at #x00000001) (= n #x00000002)))'

prove_format 2-units unsat ''
# A changed prefix admits a lone high surrogate and swapped tags reject the first valid pair.
prove_format wrong-class sat '(assert (and (= remaining one) (= a #xd800)))'
for id in wrong-low wrong-high; do
  prove_format "$id" sat '(assert (and (= remaining (_ bv2 32)) (= a #xdc00) (= b #xd800)))'
done
