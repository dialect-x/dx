#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
dx="$repo/dx"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

# Isolate parser reachability from default rendering and output formatting.
for kind in flag duration required-duration optional-duration rest-durations decimal required-decimal optional-decimal rest-decimals integer required-integer optional-integer rest-integers; do
  cat > "$kind.dx" <<DX
(import std/cli)
(fn main [] unit/T
  (let _ (cli/parse-as "demo" "" (cli/$kind "value")) ()))
DX
  "$dx" build "$kind.dx" --format wat -o "$kind.wat"
  if grep -Fq 'monotonic-clock' "$kind.wat"; then exit 1; fi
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
  # The signed parser accumulates negative digits in the bootstrap and magnitudes in dX.
  if [[ $kind == *duration* ]]; then
    grep -Eq '(^|[ (])i64[.]const -?922337203685477580([ )]|$)' "$kind.wat"
    if grep -Fq 'i64.div_s' "$kind.wat"; then exit 1; fi
  elif grep -Eq '(^|[ (])i64[.]const -?922337203685477580([ )]|$)' "$kind.wat"; then
    echo "$kind retained the duration parser" >&2
    exit 1
  fi
done
