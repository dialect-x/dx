base_types='(rec
  (type $base (sub (func (param (ref $later)) (result anyref))))
  (type $child (sub final $base (func (param (ref func)) (result (ref i31)))))
  (type $later (func)))'
# One group changes the parent of its second member and the other leaves that member open.
other_types='(rec
  (type $other (sub (func (param (ref $third)) (result anyref))))
  (type $derived (sub final $base (func (param (ref func)) (result (ref i31)))))
  (type $third (func)))
(rec
  (type $open (sub (func (param (ref $fourth)) (result anyref))))
  (type $extend (sub $open (func (param (ref func)) (result (ref i31)))))
  (type $fourth (func)))'

prepare_subtypes() {
  local copy op
  copy=$(sed 's/\$base/$again/g; s/\$child/$copy/g; s/\$later/$next/g' <<<"$base_types")
  wasm-tools parse -o "$work/subtype.wasm" <<WAT
(module $base_types $copy $other_types
  (type \$leaf (sub final \$extend (func (param (ref func)) (result (ref i31)))))
  (func \$leaf (export "leaf") (type \$leaf) i32.const 17 ref.i31)
  (func \$child (export "child") (type \$child) i32.const 42 ref.i31)
  (func (export "base") (type \$again) ref.null any)
  (func (export "other") (type \$other) ref.null any)
  (func (export "open") (type \$open) ref.null any)
  (global (export "deep") (ref \$open) (ref.func \$leaf))
  (global (export "wide") (ref \$base) (ref.func \$child)))
WAT
  wasm-tools parse -o "$work/subtype-client.wasm" <<WAT
(module $base_types $copy
  (import "api" "base" (func \$base (type \$base)))
  (import "api" "child" (func \$child (type \$copy)))
  (func \$later (type \$later)) (elem declare func \$later)
  (table 1 (ref null \$child))
  (elem (i32.const 0) (ref \$child) (ref.func \$child))
  (func (export "indirect") (result anyref) ref.func \$later i32.const 0 call_indirect (type \$base))
  (func (export "run") (param (ref \$child)) (result anyref) ref.func \$later local.get 0 call_ref \$base)
  (func (export "up") (param (ref \$child)) (result (ref \$base)) local.get 0)
  (func (export "cast") (param funcref) (result (ref \$base)) local.get 0 ref.cast (ref \$base))
  (func (export "is") (param funcref) (result i32) local.get 0 ref.test (ref \$again)))
WAT
  queue_recovery subtype subtype-all
  queue_recovery subtype subtype-other other
  queue_recovery subtype-client subtype-client-all
  queue_recovery subtype-client subtype-indirect indirect
  for op in call_ref return_call_ref; do
    wasm-tools parse -o "$work/null-$op.wasm" <<WAT
(module
  (rec (type \$parent (sub (func (result i32))))
    (type \$child (sub final \$parent (func (result i32)))))
  (func (export "run") (result i32) ref.null \$child $op \$parent))
WAT
    queue_recovery "null-$op" "null-$op-run" run
  done
  wasm-tools parse -o "$work/parents.wasm" <<'WAT'
(module
  (rec (type (sub (func))) (type (sub (func))) (type (sub final 0 (func))))
  (rec (type (sub (func))) (type (sub (func))) (type (sub final 4 (func))))
  (func $f (type 3)) (elem declare func $f)
  (func (export "is") (result i32) ref.func $f ref.test (ref 0)))
WAT
  queue_recovery parents parents-is is
  subtype_builds=(subtype-all subtype-client-all subtype-indirect null-call_ref-run null-return_call_ref-run parents-is)
}

check_subtypes() {
  local provider client wrong name
  for provider in subtype subtype-all subtype-again; do
    binary_module "$provider" '$provider'
    echo '(register "provider")'
    for client in subtype-client subtype-client-all subtype-indirect; do
      echo '(register "api" $provider)'
      binary_module "$client"
      cat <<'WAST'
(register "reader")
(module
  (import "reader" "indirect" (func $indirect (result anyref)))
  (func (export "read") (result i32) call $indirect ref.cast (ref i31) i31.get_s))
(assert_return (invoke "read") (i32.const 42))
WAST
      if [[ $client == subtype-indirect ]]; then continue; fi
      echo "(module $base_types $other_types"
      cat "$fixtures/subtype.wast"
      for wrong in other open; do
        cat <<WAST
(module $base_types $other_types
  (import "provider" "$wrong" (func \$wrong (type \$$wrong)))
  (import "provider" "child" (func \$child (type \$child)))
  (export "base" (func \$wrong))
  (export "child" (func \$child)))
(register "api")
(assert_unlinkable
WAST
        binary_module "$client"
        echo '"incompatible import type")'
      done
    done
  done
  for name in null-call_ref null-return_call_ref null-call_ref-run null-return_call_ref-run; do
    binary_module "$name"
    echo '(assert_trap (invoke "run") "null function reference")'
  done
  for name in parents parents-is; do
    binary_module "$name"
    echo '(assert_return (invoke "is") (i32.const 0))'
  done
}
