source "$work/recovery.sh"
validate_recovery+=(--features stack-switching)
build_checker

assemble() {
  wasm-tools parse "$fixtures/$1.wat" -o "$work/$1.wasm"
}

prepare() {
  local name=$1
  shift
  "${validate_recovery[@]}" "$work/$name.wasm"
  recover_source "$name" "$name-1" "$@"
  pending+=("$name-1")
}

pending=()
pairs=()
link_pair() {
  local name=$1 field=$2
  assemble "$name-host"
  assemble "$name-client"
  prepare "$name-host" "$field"
  prepare "$name-client"
  pairs+=("$name" "$field")
}

link_pair pass pass
link_pair slot slot
# A final continuation can take an open callback and accept its declared subtype.
link_pair named make
# A duplicate root accepts a child through both parent links.
link_pair child create
# Preserve the reverse declaration order, open flags and unused siblings of recursive groups.
link_pair reverse answer
link_pair padded receive
# Bind across equivalent groups, then widen a fresh child before resuming it.
link_pair bound bind
link_pair widening bind
# The handler returns a continuation through a nullable reply or resumes a typed query.
link_pair spawn spawn
link_pair ask ask
# The declared slot type must survive a record parameter and a child-typed initializer.
link_pair point slot
link_pair stored slot
# Pass a continuation through a callback, an equivalent global type and a second continuation.
link_pair invoke invoke
link_pair callback callback
link_pair deep apply
source "$fixtures/limits.sh"
source "$fixtures/callbacks.sh"

if [[ $kind == --adapter ]]; then
  for name in "${pending[@]}"; do compile_provider "$name" std/*.dx; done
else
  compile_batch "${pending[@]}"
fi
for name in "${pending[@]}"; do "${validate_recovery[@]}" "$work/$name.wasm"; done

# Use fresh instances and all four combinations so the same recovery mistake cannot cancel out.
for ((i = 0; i < ${#pairs[@]}; i += 2)); do
  name=${pairs[i]}
  field=${pairs[i+1]}
  for suffix in '' -1; do
    "${engine[@]}" --dir "$work::." "$work/check.wasm" "$name-host$suffix.wasm" "$name-client$suffix.wasm" "$field"
  done
  for host in "$name-host" "$name-host-1"; do
    for client in "$name-client" "$name-client-1"; do
      {
        binary_module "$host"
        echo '(register "host")'
        binary_module "$client"
        echo '(assert_return (invoke "run") (i32.const 42))'
        if [[ $name == invoke ]]; then
          echo '(assert_trap (invoke "absent") "null reference")'
          echo '(assert_trap (invoke "reuse") "continuation already consumed")'
        fi
      } >>"$work/$name.wast"
    done
  done
  wasmtime wast -W stack-switching=y "$work/$name.wast"
done

# A callback of the same arity with a different parameter width cannot satisfy either client.
{
  cat <<'WAST'
(module
  (type $fn (func (param i64) (result i32)))
  (type $k (cont $fn))
  (func (export "pass") (param (ref $k)) (result (ref null $k)) local.get 0))
(register "host")
WAST
  for client in pass-client pass-client-1; do
    echo '(assert_unlinkable'
    binary_module "$client"
    echo '"incompatible import type")'
  done
} >"$work/wrong-width.wast"
wasmtime wast -W stack-switching=y "$work/wrong-width.wast"
