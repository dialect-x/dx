#!/usr/bin/env bash
set -euo pipefail
set -C
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"

check_prefix() {
  local mode=$1 label=$2 expected=$3 replay=$4 source=std/text.dx actual status=0
  local -a args=()
  if [[ $mode == builder ]]; then
    args=(--builder)
  fi
  if [[ $# == 5 ]]; then
    source="$work/$label.dx"
    ./dx select --check --source "$5" std/text.dx > "$source"
  else
    ./dx check "$source"
  fi
  actual=$(./dx run verify/text-prefix.dx "${args[@]}" < "$source" | z3 -in)
  if [[ $actual != "$expected" ]]; then
    printf 'Expected %s for %s, got %s\n' "$expected" "$label" "$actual" >&2
    exit 1
  fi

  # Run the same bodies as a standalone module to observe partial pairs and traps.
  {
    printf '(import std/cli)\n'
    cat "$source"
    if [[ $mode == builder ]]; then
      cat <<'DX'

(fn main [] unit/T
  (let/* [
    (out (builder))
    (_ (append out "A"))
    (_ (append out (slice-code-units "🙂" 0 1)))
    (_ (append out (slice-code-units "🙂" 1 2)))]
    (cli/println (text/format
      (text/code-unit-length (builder-prefix out 2)) " "
      (text/code-unit-length (builder-prefix out 1)) " "
      (text/code-unit-length (builder-prefix out 3))))))
DX
    else
      cat <<'DX'

(fn main [] unit/T
  (cli/println (text/format
    (text/code-unit-length (prefix-code-units "A🙂" 2)) " "
    (text/code-unit-length (prefix-code-units "A\uDBFF\uDFFF" 2)) " "
    (text/code-unit-length (prefix-code-units "ABC" 2)) " "
    (text/code-unit-length (prefix-code-units "x" 0)))))
DX
    fi
  } > "$work/replay-$label.dx"
  actual=$(./dx run "$work/replay-$label.dx" 2>&1) || status=$?
  if [[ $replay == trap ]]; then
    [[ $status != 0 && $actual == *'wasm trap'* ]] || { printf '%s\n' "$actual" >&2; exit 1; }
  elif [[ $status != 0 || $actual != "$replay" ]]; then
    printf 'Unexpected %s replay (%s) %s\n' "$label" "$status" "$actual" >&2
    exit 1
  fi
  printf '%s returned %s and replayed %s\n' "$label" "$expected" "$replay"
}

decision='(inside (form fn prefix-code-units) (exact (> (next-symbol source (- limit 1)) limit)))'
check_prefix text original unsat '1 1 2 0'
check_prefix text split sat '2 2 2 0' "(rewrite $decision (> (:use 2) (:use 1)) :expect 1)"
check_prefix text short sat '1 1 1 0' "(replace $decision true :expect 1)"
check_prefix text low sat '1 2 2 0' \
  '(replace (inside (form fn/private next-symbol) (exact (:range 56320 57343))) (:range 56320 57342) :expect 1)'
check_prefix text read sat trap \
  '(replace (inside (form fn prefix-code-units) (exact (<= limit 0))) (< limit 0) :expect 1)'
check_prefix text slice sat trap \
  '(rewrite (inside (form fn prefix-code-units) (exact (slice-code-units source 0 end)))
    (let unused (slice-code-units source 0 (+ (text/code-unit-length source) 1)) (:use)) :expect 1)'

check_prefix builder fragments unsat '1 1 3'
check_prefix builder missing sat '2 1 3' \
  '(replace (inside (form fn builder-prefix) (exact (+ limit 1))) limit :expect 1)'
check_prefix builder overrun sat trap \
  '(replace (inside (form fn builder-prefix) (exact (+ limit 1))) (+ limit 2) :expect 1)'
check_prefix builder equality sat trap \
  '(replace (inside (form fn/private builder-units) (atom <)) <= :expect 1)'
check_prefix builder skip sat trap \
  '(replace (inside (form fn/private builder-units) (exact (+ index 1))) (+ index 2) :expect 1)'
check_prefix builder offset sat trap \
  '(replace (inside (form fn/private copy-units) (exact (+ at length))) at :expect 1)'
check_prefix builder count sat '2 1 3' \
  '(replace (inside (form fn/private builder-units) (inside (form u16-array/copy) (atom left))) (- left 1) :expect 1)'
