#!/usr/bin/env bash
# Links the reader between its callback host and two dX clients on one shared page.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -- "$(dirname -- "$0")/../.."
source tests/commands/binary.sh
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-span-pages.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
# Both sides import the same named preview type from selector-command.
cp tests/fixtures/span/{check,client,range,session}.dx tools/selector-command.dx "$work/"
./dx build --compiler "$compiler" --module tests/fixtures/span/host.dx -o "$work/host.wasm"
for name in check range; do
  ./dx build --compiler "$compiler" --module "$work/$name.dx" -o "$work/$name.wasm"
done
./dx build --compiler "$compiler" --module tools/span.dx -o "$work/span.wasm"
cd "$work"
{
  binary_module host
  echo '(register "reader")'
  binary_module span
  echo '(register "span")'
  binary_module check
  cat <<'WAST'
(assert_return (invoke "retain" (ref.extern 1)) (i32.const 1))
(assert_trap (invoke "overwrite" (i32.const 0)) "unreachable")
(assert_trap (invoke "overwrite" (i32.const 1)) "unreachable")
(assert_return (invoke "fixed") (i32.const 1))
(assert_return (invoke "edits") (i32.const 1))
(assert_return (invoke "repairs") (i32.const 1))
(assert_return (invoke "pages" (i32.const 0)) (i32.const 1))
(assert_return (invoke "pages" (i32.const 8191)) (i32.const 1))
(assert_return (invoke "pages" (i32.const 8192)) (i32.const 1))
(assert_return (invoke "pages" (i32.const 8193)) (i32.const 1))
(assert_return (invoke "pages" (i32.const 16384)) (i32.const 1))
(assert_return (invoke "pages" (i32.const 32769)) (i32.const 1))
(assert_return (invoke "invalid" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "invalid-views" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "json-limits" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "text-limits" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "split-pair") (i32.const 1))
(assert_return (invoke "replacements" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "projections" (ref.extern 1)) (i32.const 1))
WAST
  binary_module range
  cat <<'WAST'
(assert_return (invoke "nested") (i32.const 1))
(assert_return (invoke "budget" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "split" (ref.extern 1)) (i32.const 1))
(assert_return (invoke "slices" (ref.extern 1)) (i32.const 1))
WAST
} >span.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y span.wast
