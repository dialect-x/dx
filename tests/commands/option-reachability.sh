#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
dx="$repo/dx"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-option-reachability.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Isolate parser reachability from default rendering and output formatting.
for kind in flag duration required-duration optional-duration rest-durations decimal required-decimal optional-decimal rest-decimals integer required-integer optional-integer rest-integers; do
  cat > "$kind.dx" <<DX
(import std/cli)
(import std/command)
(fn main [] unit/T
  (let _ (cli/parse-as "demo" "" (command/$kind "value")) ()))
DX
  "$dx" build "$kind.dx" --source-map -o "$kind.wasm"
  wasm-tools print "$kind.wasm" > "$kind.wat"
  # Long options and fractional durations both use single code unit separators.
  if grep -Eq '\(func \$std/text/(split-once|find-window|find-prefix) ' "$kind.wat"; then
    echo "$kind retained general substring search" >&2
    exit 1
  fi
  # The range writer belongs only to declarations that accept integers.
  if grep -Fq '(func $std/argument/describe-integer ' "$kind.wat"; then
    if [[ $kind != *integer* ]]; then echo "$kind retained integer range help" >&2; exit 1; fi
  elif [[ $kind == *integer* ]]; then
    echo "$kind lost integer range help" >&2
    exit 1
  fi
  if grep -Fq 'monotonic-clock' "$kind.wat"; then exit 1; fi
  grep -Fq '"wasi_snapshot_preview1" "args_get"' "$kind.wat"
  grep -Fq '"wasi_snapshot_preview1" "args_sizes_get"' "$kind.wat"
  if grep -Fq '"wasi_snapshot_preview1" "environ_' "$kind.wat"; then
    echo "$kind retained environment access" >&2
    exit 1
  fi
  # Match the overflow threshold exactly, excluding the default lower bound.
  if grep -Eq '(^|[ (])i32[.]const -214748364([ )]|$)' "$kind.wat"; then
    case "$kind" in
      flag|*duration*|*decimal*) echo "$kind retained the integer parser" >&2; exit 1 ;;
    esac
  else
    case "$kind" in
      *integer*) echo "$kind lost the integer parser" >&2; exit 1 ;;
    esac
  fi
  # The decimal parser uses division for rounding.
  # Reading a number alone should never pull in the default formatter's trailing-zero count.
  if [[ $kind == *decimal* ]]; then
    grep -Fq f64.div "$kind.wat"
    if grep -Fq i64.ctz "$kind.wat"; then exit 1; fi
  elif grep -Fq f64.div "$kind.wat"; then
    echo "$kind retained the decimal parser" >&2
    exit 1
  fi
  # Only the duration parser needs the signed 64-bit cutoff.
  if [[ $kind == *duration* ]]; then
    grep -Eq '(^|[ (])i64[.]const -?922337203685477580([ )]|$)' "$kind.wat"
    if grep -Fq 'i64.div_s' "$kind.wat"; then exit 1; fi
  elif grep -Eq '(^|[ (])i64[.]const -?922337203685477580([ )]|$)' "$kind.wat"; then
    echo "$kind retained the duration parser" >&2
    exit 1
  fi
done

# A typed parser in a plain module needs no process imports.
cat > supplied.dx <<'DX'
(import std/command)
(import std/duration)

; Decodes a fixed argument list without a process or a host call.
(export/fn answer [] i32/T :effects []
  (let parser (command/combine (command/flag "add") (command/integer-or "count" 7)
    (lambda [add n] (if add (+ n 1) n)))
    (match (command/parse "sample" "" parser (array/literal _ "--count=41" "--add"))
      ((Ok (Run n)) n)
      (_ -1))))

; Validates and decodes a default interval without a clock or process import.
(export/fn delay [] i32/T :effects []
  (let/* [
    (limit (duration/of-milliseconds 42))
    (parser (command/duration-or "delay" limit :bounds (command/duration-bounds :max limit)))]
    (match (command/parse "sample" "" parser (array/literal _))
      ((Ok (Run value)) (i64/low-bits (duration/milliseconds value)))
      (_ -1))))
DX
"$dx" build --module supplied.dx -o supplied.wasm
wasm-tools print supplied.wasm > supplied.wat
if grep -F '(import ' supplied.wat; then exit 1; fi
wasmtime run --invoke answer supplied.wasm > out 2> err || { cat err >&2; exit 1; }
grep -Fxq 42 out
wasmtime run --invoke delay supplied.wasm > out 2> err || { cat err >&2; exit 1; }
grep -Fxq 42 out

# The host bound must still include the user callback.
cat > effect.dx <<'DX'
(import std/command)
(import/fn touch "sample" "touch" [] i32/T)

; Rejects a decoder with undeclared effects.
(export/fn answer [] i32/T :effects []
  (let parser (command/combine (command/flag "add") (command/integer-or "count" 7)
    (lambda [add n] (if add (+ n (touch)) n)))
    (match (command/parse "sample" "" parser (array/literal _ "--count=41" "--add"))
      ((Ok (Run n)) n)
      (_ -1))))
DX
if "$dx" check effect.dx > out 2> err; then exit 1; fi
grep -Fq 'cannot verify :effects []: answer -> command/parse -> touch -> sample.touch' err

cat > mapped-effect.dx <<'DX'
(import std/command)
(import/fn touch "sample" "touch" [] i32/T)

; Rejects an undeclared effect in a mapped argument.
(export/fn answer [] i32/T :effects []
  (let parser (command/map (command/integer-or "count" 7) (lambda [n] (+ n (touch))))
    (match (command/parse "sample" "" parser (array/literal text/T))
      ((Ok (Run n)) n)
      (_ -1))))
DX
if "$dx" check mapped-effect.dx > out 2> err; then exit 1; fi
grep -Fq 'cannot verify :effects []: answer -> command/parse -> result/map -> touch -> sample.touch' err

cat > fallible-effect.dx <<'DX'
(import std/command)
(import std/result)
(import std/text)
(import/fn touch "sample" "touch" [] i32/T)

; Rejects an undeclared effect in a fallible conversion.
(export/fn answer [] i32/T :effects []
  (let parser (command/try-map (command/integer-or "count" 7)
    (lambda [n] (result/T i32/T text/T)
      (if (< n 0) (raise "negative count") (variant _ Ok (+ n (touch))))))
    (match (command/parse "sample" "" parser (array/literal text/T))
      ((Ok (Run n)) n)
      (_ -1))))
DX
if "$dx" check fallible-effect.dx > out 2> err; then exit 1; fi
grep -Fq 'cannot verify :effects []: answer -> command/parse -> touch -> sample.touch' err
