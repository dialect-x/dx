#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-text-options.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

cat > render.dx <<'DX'
(import std/cli)
(import std/command)
(import std/text)

(fn render [(path text/T) (format text/T)] unit/T
  (cli/println (text/format path ":" format)))

(fn main [] unit/T
  (cli/parse-as "render" "Render a file."
    (command/combine
      (command/required-option "input" "i" "FILE" "Input file.")
      (command/option-or "format" "csv" "f" "FORMAT" "Output format.")
      render) :version "2.1"))
DX
check_render() {
  local status=0
  "$@" --help > out
  grep -Fxq 'Usage: render [OPTIONS] --input <FILE>' out
  grep -Fq 'Output format. (default: csv)' out
  "$@" --version > out
  printf 'render 2.1\n' | cmp - out
  "$@" --dx-complete --ver > out
  printf '%s\0' --version | cmp - out
  "$@" --dx-complete --fo > out
  printf '%s\0' --format | cmp - out
  "$@" --dx-complete --in > out
  printf '%s\0' --input | cmp - out
  "$@" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'render: missing required option --input' err
  status=0
  "$@" -i data --format > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'render: missing value for --format' err
  "$@" -i data > out
  printf 'data:csv\n' | cmp - out
  "$@" --input= --format= > out
  printf ':\n' | cmp - out
  "$@" --input 'a b' -fjson --format=xml > out
  printf 'a b:xml\n' | cmp - out
}
check_render "$repo/dx" run render.dx
"$repo/dx" build render.dx -o render.wasm
check_render wasmtime run render.wasm
