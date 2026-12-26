source "$work/recovery.sh" --batch

types='(type $base (sub (func (param eqref) (result anyref))))
  (type $child (sub final $base (func (param anyref) (result (ref i31)))))'

# Share both declarations across the provider, the subject and the independent client.
assemble() {
  local name=$1
  { echo "(module $types"; cat; echo ')'; } | wasm-tools parse -o "$work/$name.wasm"
}

assemble provider <<'WAT'
  (func $child (export "child") (type $child) i32.const 42 ref.i31)
  (func (export "base") (type $base) ref.null any)
  (func (export "supply") (result (ref $child)) ref.func $child)
WAT
assemble subject <<'WAT'
  (import "api" "supply" (func $supply (result (ref $child))))
  (func (export "run") (param (ref $child)) (result anyref)
    ref.null eq local.get 0 call_ref $base)
  (func (export "tail") (param (ref null $child)) (result anyref)
    ref.null eq local.get 0 return_call_ref $base)
  (func (export "up") (param (ref $child)) (result (ref $base)) local.get 0)
  (func (export "maybe") (param (ref null $child)) (result (ref null $base)) local.get 0)
  (func (export "get") (result (ref $child)) call $supply)
WAT
assemble client <<'WAT'
  (import "dx" "get" (func $get (result (ref $child))))
  (import "dx" "up" (func $up (param (ref $child)) (result (ref $base))))
  (import "dx" "run" (func $run (param (ref $child)) (result anyref)))
  (func (export "invoke") (result anyref) call $get call $run)
  (func (export "viaParent") (result anyref) ref.null eq call $get call $up call_ref $base)
WAT

# The signature alone cannot distinguish the two children when their parents differ.
for name in copy unrelated; do
  input=eqref
  if [[ $name == unrelated ]]; then input=i31ref; fi
  assemble "$name" <<WAT
  (type \$other (sub (func (param $input) (result anyref))))
  (type \$copy (sub final \$other (func (param anyref) (result (ref i31)))))
  (func (export "run") (param (ref \$child)) (result (ref i31))
    ref.null any local.get 0 call_ref \$copy)
WAT
done

for name in bad-up bad-call bad-tail unrelated; do
  entry=bad
  at=2
  case $name in
    bad-up) at=1; body='(result (ref $child)) local.get 0' ;;
    bad-call) body='(result (ref i31)) ref.null any local.get 0 call_ref $child' ;;
    bad-tail) body='(result (ref i31)) ref.null any local.get 0 return_call_ref $child' ;;
    unrelated) entry=run ;;
  esac
  if [[ $entry == bad ]]; then
    echo "  (func (export \"bad\") (param (ref \$base)) $body)" | assemble "$name"
  fi
  reject_recovery "$name" "$entry"
  echo "unsupported operand type at instruction $at" | cmp - "$work/$name.err"
done

# The parent hides a nominal record behind both forms of the import.
for name in hidden-entry hidden-parameter; do
  signature='(type $child)'
  if [[ $name == hidden-parameter ]]; then signature='(param (ref $child))'; fi
  wasm-tools parse -o "$work/$name.wasm" <<WAT
(module
  (type \$record (struct (field i32)))
  (type \$base (sub (func (param (ref null \$record)))))
  (type \$child (sub final \$base (func (param anyref))))
  (import "api" "use" (func \$use $signature))
  (export "use" (func \$use)))
WAT
  wasm-tools validate "$work/$name.wasm"
  expect_failure "$name" 'unsupported function signature or mismatched tail call results' use
done
queue_recovery subject subject-all
queue_recovery subject selected run
queue_recovery copy copy-all run
recover_queued
test "$(grep -o ':wasm/parent ' "$work/copy-all.dx" | wc -l)" -eq 1
build_checker global.dx local-type.dx contravariance.dx covariance.dx
source "$fixtures/variance.sh"
source "$fixtures/local.sh"
pending=(subject-all selected copy-all)
source "$fixtures/table.sh"
prepare_tables
source "$fixtures/global.sh"
prepare_globals
source "$fixtures/record-global.sh"
prepare_record_globals
prepare_locals
prepare_variance
compile_recovered "${pending[@]}"
queue_recovery subject-all subject-again
queue_recovery table-all table-again
queue_recovery globals-all globals-again
compile_recovered subject-again table-again globals-again
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  check_tables
  check_globals
  check_record_globals
  check_locals
  check_variance
  binary_module provider
  echo '(register "api")'
  for name in subject subject-all subject-again selected copy copy-all; do
    binary_module "$name"
    echo '(register "dx")'
    if [[ $name == copy* ]]; then
      cat <<WAST
(module $types
  (import "api" "child" (func \$child (type \$child)))
  (import "dx" "run" (func \$run (param (ref \$child)) (result (ref i31))))
  (elem declare func \$child)
  (func (export "run") (result i32) ref.func \$child call \$run i31.get_s))
(assert_return (invoke "run") (i32.const 42))
WAST
      continue
    fi
    cat <<WAST
(assert_unlinkable
  (module $types
    (import "dx" "run" (func (param (ref \$base)) (result anyref))))
  "incompatible import type")
(module $types
  (import "api" "child" (func \$child (type \$child)))
  (import "api" "base" (func \$base (type \$base)))
  (import "dx" "run" (func \$run (param (ref \$child)) (result anyref)))
  (elem declare func \$child \$base)
  (func (export "run") (result i32)
    ref.func \$child call \$run ref.cast (ref i31) i31.get_s)
  (func (export "wrong") ref.func \$base ref.cast (ref \$child) call \$run drop))
(assert_return (invoke "run") (i32.const 42))
(assert_trap (invoke "wrong") "cast failure")
WAST
    if [[ $name == selected ]]; then continue; fi
    binary_module client
    echo '(register "client")'
    echo "(module $types"
    cat "$fixtures/whole.wast"
  done
} >"$work/check.wast"
wasmtime wast "$work/check.wast"
