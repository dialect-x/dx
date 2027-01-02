#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
check=false
if [[ ${1-} == --check ]]; then check=true; shift; fi
if (( $# )); then echo 'Usage: bash verify/hex-law.sh [--check]' >&2; exit 2; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-hex-law.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
source verify/compiler.sh
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y)

./dx test verify/hex.test.dx
./dx build verify/hex-law.dx -o "$work/checker.wasm"
./dx build --module verify/hex.test.dx -o "$work/original.wasm"
wasm-tools validate "$work/original.wasm"
wasm-tools print "$work/original.wasm" -o "$work/original.wat"

# Require every mutation to produce different, valid Wasm.
change() {
  sed "$2" "$work/original.wat" > "$work/$1.wat"
  wasm-tools parse "$work/$1.wat" -o "$work/$1.wasm"
  wasm-tools validate "$work/$1.wasm"
  if cmp -s "$work/original.wasm" "$work/$1.wasm"; then echo "Missing change in $1" >&2; exit 1; fi
}

query() {
  "${runtime[@]}" "$work/checker.wasm" < "$work/$1.wasm" > "$work/$1.smt2"
  grep -Fx '(check-sat)' "$work/$1.smt2" > /dev/null
}

reject() {
  local status=0
  change "$1" "$2"
  "${runtime[@]}" "$work/checker.wasm" < "$work/$1.wasm" > "$work/$1.out" 2> "$work/$1.err" || status=$?
  [[ $status == 1 && ! -s $work/$1.out ]] || false
  cmp "$work/$1.err" <(printf 'unsupported hexadecimal decoder\n')
  printf 'Rejected %s\n' "$1"
}

query original
reject bytes 's/(mut i16)/(mut i8)/'
reject nullable 's/(ref 0)/(ref null 0)/g'
reject mutable-tag 's/(field i32)/(field (mut i32))/g'
reject signed-offset 's/i32.lt_u/i32.lt_s/'
reject changed-tag 's/struct.new_default 1$/i32.const 1 struct.new 1/'
reject signed-read 's/array.get_u/array.get_s/'
reject variable-fallback 's/i32.const -1$/local.get 1/'
reject ignored-fallback '/^  (func .* (param i32 i32) (result i32)$/,/^  )$/s/local.get 1$/local.get 0/'
reject early-exit 's/i32.eq$/i32.ne/'
reject clobber-index 's/local.set 3$/local.set 1/'
reject forget-overflow 's/local.get 3$/i32.const 0/'

# The count changes but the effective i64 shift stays the same.
change masked 's/i32.const 4$/i32.const 68/'
query masked
cmp "$work/original.smt2" "$work/masked.smt2"
if ! $check; then
  proof=$(z3 -T:10 -in < "$work/original.smt2")
  [[ $proof == unsat ]] || { printf 'Expected unsat, got %s\n' "$proof" >&2; exit 1; }
  echo 'Verified the compiled unsigned hexadecimal scan step'
fi

# Use an integer tag and a full-width word to distinguish errors from all successful values.
observe() {
  local name=$1 prefix=$2 unit=$3 output="$work/$4" i
  {
    sed '$d' "$work/$name.wat"
    echo '  (func (export "observe") (result i32 i64) (local (ref 4))'
    for (( i=0; i<${#prefix}; i++ )); do
      printf '    i32.const %d\n' "'${prefix:i:1}"
    done
    printf '    i32.const %d array.new_fixed 0 %d i32.const 0 call %d\n' "$unit" "$((${#prefix} + 1))" "$entry"
    cat <<'WAT'
    local.tee 0 struct.get 4 0
    if (result i32 i64)
      local.get 0 ref.cast (ref 6) struct.get 6 1 struct.get 1 0 i32.const 1 i32.add
      i64.const 0
    else
      i32.const 0 local.get 0 ref.cast (ref 5) struct.get 5 1
    end))
WAT
  } | wasm-tools parse - -o "$output.wasm"
  wasm-tools validate "$output.wasm"
  "${runtime[@]}" --invoke observe "$output.wasm" 2> "$output.err" | paste -sd / -
}

entry=$(sed -n 's/^  (export "check" (func \([0-9][0-9]*\)))$/\1/p' "$work/original.wat")
[[ $entry =~ ^[0-9]+$ ]] || false

# Constrain the query to the last step of a concrete input and run that input in both modules.
witness() {
  local name=$1 prefix=$3 unit=$4 before after answer
  change "$name" "$2"
  query "$name"
  if cmp -s "$work/original.smt2" "$work/$name.smt2"; then echo "Missing change in $name" >&2; exit 1; fi
  if ! $check; then
    answer=$({
      sed '/^(check-sat)$/d' "$work/$name.smt2"
      printf '(assert (= i (_ bv%d 32)))\n(assert (= n (_ bv%d 32)))\n' "${#prefix}" "$((${#prefix} + 1))"
      printf '(assert (= bits #x%016x))\n(assert (not overflow))\n' "0x${prefix:-0}"
      printf '(assert (= unit (_ bv%d 16)))\n(check-sat)\n' "$unit"
    } | z3 -T:10 -in)
    [[ $answer == sat ]] || { printf 'Expected a witness for %s, got %s\n' "$name" "$answer" >&2; exit 1; }
  fi
  before=$(observe original "$prefix" "$unit" "$name-before")
  after=$(observe "$name" "$prefix" "$unit" "$name-after")
  printf '%s returned %s then %s\n' "$name" "$before" "$after"
  [[ $before == "$5" && $after == "$6" && $before != "$after" ]] || false
}

witness colon 's/i32.const 9$/i32.const 10/' "" 58 1/0 0/10
witness fallback 's/i32.const -1$/i32.const 0/' "" 47 1/0 0/0
witness uppercase 's/i32.const 55$/i32.const 56/' "" 65 0/10 0/9
witness lowercase 's/i32.const 97$/i32.const 98/' "" 97 0/10 1/0
witness shift 's/i32.const 4$/i32.const 5/' 1 48 0/16 0/32
witness overflow 's/i32.const 60$/i32.const 61/' 1000000000000000 48 2/0 0/0
