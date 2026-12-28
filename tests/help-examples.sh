#!/usr/bin/env bash
# Checks the operation examples shipped with an installed command.
set -euCo pipefail
unset CDPATH GLOBIGNORE
repo=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
root=$(cd -- "$1" && pwd -P)
source "$repo/tools/scratch.sh"
work=$(scratch_directory help-examples)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
unset DX_COMPILER
operation=$root/tools/operation
features=gc=y,function-references=y,tail-call=y,exceptions=y
fail() { echo "Documentation example failed: $*" >&2; exit 1; }

# Check installed bytes with a different algorithm from the template generator.
wasmtime run -W "$features" --dir "$repo/verify::." --dir "$root/std::std" "$root/lib/dx.wasm" \
  --std-preopen --entry help-operation.dx build </dev/null > "$work/check.wasm"
wasmtime run -W "$features" --dir "$repo/tools/builtin::." --dir "$operation::examples" "$work/check.wasm"
if [[ ${2-} == --sources ]]; then exit 0; fi

# Numeric templates share a module while each array example exports its own check.
check_module() {
  local path=$1 wasm=$1.wasm imports status=0 result
  local expected= code=1
  if [[ $2 == text ]]; then expected='(import std/text)'; code=0; fi
  imports=$("$root/dx" select --forms '(form import)' "$path" 2>&1) || status=$?
  [[ $status == "$code" && $imports == "$expected" ]] || fail "$path imports ($status) $imports"
  "$root/dx" check "$path"
  "$root/dx" build --module "$path" -o "$wasm"
  case $2 in
    array|immutable-array)
      result=$(wasmtime run -W "$features" --invoke check "$wasm" 2> "$path.log") ||
        { cat "$path.log" >&2; fail "$path check"; }
      [[ $result == 1 ]] || fail "$path returned $result" ;;
    *)
      wasmtime compile -W "$features" -O opt-level=0 -o "$path.cwasm" "$wasm" ;;
  esac
}

# Check counts independently of the generator so losing the last example is observable too.
total=0
examples() {
  local name=$1 count=$2 i file
  [[ -f $root/std/$name.dx ]] || fail "missing std/$name"
  for ((i=0; i<count; i++)); do
    file=$operation/$name-$i.dx
    [[ -f $file && ! -L $file ]] || fail "missing $file"
    total=$((total + 1))
    if [[ $name == array ]]; then
      cp "$file" "$work/$name-$i.dx"
      check_module "$work/$name-$i.dx" "$name"
    else
      cat "$file" >> "$work/$name.dx"
      printf '\n' >> "$work/$name.dx"
    fi
  done
  if [[ $name != array ]]; then check_module "$work/$name.dx" "$name"; fi
}

examples array 2
examples immutable-array 1
examples text 1
examples i32 4
examples i64 4
examples f32 3
examples f64 3
shopt -s nullglob dotglob
files=("$operation"/*)
[[ ${#files[@]} == "$total" ]] || fail "unexpected files in $operation"
