#!/usr/bin/env bash
# Checks Boolean component exports, import pruning and typed callbacks.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/binary.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx component XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/flags"
cd -P "$work/flags"
work=${PWD%/flags}
dx=$repo/dx
output=$PWD/flag.component.wasm
core=$PWD/flag.core.wasm
features=gc=y,function-references=y,tail-call=y

printf %s '(library "flags"
    (target flag (component "flag.dx") (world "dx:probe/probe@0.1.0" (path "."))))' >lib.dx
printf %s 'package dx:probe@0.1.0;
world probe {
  export signal: func(enabled: bool);
  export invert: func(value: bool) -> bool;
}' >flag.wit
printf %s '(export/fn flip [(value bool/T)] bool/T (! value))' >logic.dx
printf %s '(import logic)
(fn signal [(enabled bool/T)] unit/T ())
(export/values "signal" signal)
(export/fn invert [(value bool/T)] bool/T
  (do (apply (ref/values signal) value) (logic/flip value)))' >flag.dx

"$dx" check --target flag
"$dx" build --target flag
wasm-tools validate "$output"
invoke() {
  wasmtime run --invoke "$1" "$output" | cmp - <(printf '%s\n' "$2")
}
invoke 'signal(true)' '()'
invoke 'signal(false)' '()'
invoke 'invert(true)' false
invoke 'invert(false)' true

# A dependency may declare an unused import without changing the public component.
cp "$output" ../pure
printf %s '(import/fn width "dx:viewport/metrics@0.1.0" "width" [] i32/T)
(export/fn unused [] i32/T (width))
(export/fn flip [(value bool/T)] bool/T (! value))' >logic.dx
"$dx" build --target flag
cmp ../pure "$output"
"$dx" build --module --target flag
"$dx" deps --json --target flag >../deps
"$dx" deps --json --target flag --resolve browser core >../resolved
python3 -I - <<'PY'
import json
from pathlib import Path

assert json.loads(Path('../deps').read_bytes())['imports'] == [
    dict(module='dx:viewport/metrics@0.1.0', name='width', path='logic.dx', line=1, column=12, retained=False)
]
assert json.loads(Path('../resolved').read_bytes())['resolution']['bindings'] == []
PY

cp "$core" ../trimmed
{
  binary_module flag.core
  echo '(assert_return (invoke "invert" (i32.const 0)) (i32.const 1))'
} >../trimmed.wast
wasmtime wast -W "$features" ../trimmed.wast

"$dx" build "$repo/tests/fixtures/function-imports.dx" -o ../imports.wasm
only_import() {
  wasm-tools validate "$1"
  wasmtime run ../imports.wasm <"$1" | cmp - <(printf '["%s","%s"]\n' "$2" "$3")
}
"$dx" build --module flag.dx
only_import flag.wasm dx:viewport/metrics@0.1.0 width

# A failed rebuild must leave both previous artifacts untouched.
sed 's/(! value)/(= (width) 0)/' logic.dx >../required
mv ../required logic.dx
reject() {
  local status=0
  "$dx" build "$@" --target flag >../out 2>../err || status=$?
  [[ $status == 1 && ! -s ../out ]] || exit 1
  grep -Fq 'dx:viewport/metrics@0.1.0' ../err
  cmp ../trimmed "$core"
  cmp ../pure "$output"
}
reject
mv ../err ../diagnostic
reject --module
cmp ../diagnostic ../err
printf %s '(export/fn flip [(value bool/T)] bool/T value)' >logic.dx
"$dx" build --target flag
invoke 'invert(true)' true

# Taking a typed reference to a WIT import requires a structural signature.
printf %s 'package dx:probe@0.1.0;
world probe {
  import source: func(enabled: bool) -> bool;
  export answer: func(enabled: bool) -> bool;
}' >flag.wit
printf %s '(import/fn read "$root" "source" [bool/T] bool/T)
(export/fn answer [(enabled bool/T)] bool/T (apply (ref/func read) enabled))' >flag.dx
"$dx" check --target flag
"$dx" build --module --target flag -o "$core"
only_import "$core" '$root' source
{
  echo '(module (func (export "source") (param i32) (result i32) i32.const 1 local.get 0 i32.sub))'
  echo '(register "$root")'
  binary_module flag.core
  echo '(assert_return (invoke "answer" (i32.const 1)) (i32.const 0))'
  echo '(assert_return (invoke "answer" (i32.const 0)) (i32.const 1))'
} >../adapted.wast
wasmtime wast -W "$features" ../adapted.wast

# Diagnostics must name the original WIT directory and file even with spaces in the path.
reject_wit() {
  local status=0
  "$dx" check --target flag >../out 2>../err || status=$?
  [[ $status == 1 && ! -s ../out ]] || exit 1
  grep -Fq -- "$1" ../err
}
rm flag.wit
reject_wit "No .wit files in $PWD"
printf '%s\n' 'bad world' >flag.wit
reject_wit "$PWD/flag.wit"
