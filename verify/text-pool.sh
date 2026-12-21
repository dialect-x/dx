#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/text-pool.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-text-pool.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)

./dx build verify/text-pool.dx -o "$work/check.wasm"
./dx build verify/text-size.dx -o "$work/size.wasm"

verify_pool() {
  local file=$1
  shift
  wasm-tools validate "$file"
  "${runtime[@]}" "$work/check.wasm" "$@" < "$file" | cmp - <(printf 'text pool verified\n')
}

verify_pool "$work/check.wasm"
if ! $check; then
  ./dx build --module compiler/adapter.dx -o "$work/adapter.wasm"
  verify_pool "$DX_COMPILER"
  verify_pool "$work/adapter.wasm"
  printf 'Verified compiler, adapter and checker startup\n'
fi

# Force a retained user segment before the private segment and a user start after the drop.
client() {
  cat >"$work/$1.dx" <<DX
(import/fn boot "env" "boot" [] unit/T)
(memory page 1)
(data page 2 [7])
(passive-data user [1 2 3])
(start boot)
(fn release [] unit/T (data/drop user))
(fn read [] i32/T (memory/load-byte page 2))
(fn values [] (array/T text/T) (array/literal text/T "a" "" "🙂" "b" "c" "d" "e" $2))
DX
  ./dx build --module "$work/$1.dx" -o "$work/$1.wasm"
  verify_pool "$work/$1.wasm" --start 0
}

client inline ''
client shared '"f"'
printf 'Verified inline and shared startup before the user entry\n'

reject_pool() {
  local file="$work/$2.wasm" status=0
  wasm-tools print "$work/$1.wasm" | sed "$3" | wasm-tools parse - -o "$file"
  wasm-tools validate "$file"
  "${runtime[@]}" "$work/check.wasm" --start 0 < "$file" > "$file.out" 2> "$file.err" || status=$?
  [[ $status == 1 && ! -s $file.out ]]
  cmp "$file.err" <(printf 'text pool not verified\n')
  printf 'Rejected %s\n' "$2"
}

reject_pool shared short-step 's/^    i32.const 1$/    i32.const 0/'
reject_pool inline wrong-offset 's/^    i32.const 6$/    i32.const 5/'
reject_pool shared wrong-drop 's/^    data.drop 2$/    data.drop 1/'
reject_pool inline extra-drop '/^    data.drop 2$/p'
reject_pool shared missing-drop '/^    data.drop 2$/d'

# Match the live writer even on hosts without a solver.
if $check; then
  "${runtime[@]}" "$work/size.wasm" < compiler/binary.dx | grep -Fx '(check-sat)' >/dev/null
  exit 0
fi

check_size() {
  local file=compiler/binary.dx actual
  if [[ $# == 3 ]]; then
    file="$work/$1.dx"
    ./dx select --check --source "$3" compiler/binary.dx > "$file"
  fi
  actual=$("${runtime[@]}" "$work/size.wasm" < "$file" | z3 -T:10 -in)
  [[ $actual == "$2" ]] || { printf 'Expected %s for %s, got %s\n' "$2" "$1" "$actual" >&2; exit 1; }
  printf '%s returned %s\n' "$1" "$actual"
}

./dx check compiler/binary.dx >/dev/null
check_size original unsat
check_size unsigned sat '(replace (inside (form fn/private advance) (atom <)) i32/less-unsigned :expect 1)'
check_size empty sat '(replace (inside (form fn/private advance) (atom <)) <= :expect 1)'
check_size width sat '(replace (inside (form fn/private after-literal) (atom 2)) 1 :expect 1)'
check_size stride sat '(replace (inside (form fn/private append-text) (atom 2)) 1 :expect 1)'
check_size high sat '(replace (inside (form fn/private append-text) (atom 8)) 7 :expect 1)'
