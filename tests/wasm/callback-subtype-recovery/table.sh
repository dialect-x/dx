prepare_tables() {
  local slot segment
  # The indirect call alone must retain the child type and its ancestors.
  assemble empty <<'WAT'
  (table 1 funcref)
  (func (export "run") (result (ref i31)) ref.null any i32.const 0 call_indirect (type $child))
WAT
  assemble table <<'WAT'
  (func $answer (type $child) i32.const 42 ref.i31)
  (func $base (type $base) ref.null any)
  (table $t (export "t") 3 (ref null $base))
  (elem (table $t) (i32.const 0) (ref $child) (ref.func $answer))
  (elem (table $t) (i32.const 1) (ref $base) (ref.func $base))
  (func (export "run") (param i32) (result anyref)
    ref.null eq local.get 0 call_indirect $t (type $base))
  (func (export "narrow") (param i32) (result (ref i31))
    ref.null any local.get 0 return_call_indirect $t (type $child))
WAT
  assemble table-client <<'WAT'
  (import "api" "t" (table $t 3 (ref null $base)))
  (func $other (type $child) i32.const 17 ref.i31)
  (elem declare func $other)
  (func (export "read") (param i32) (result anyref)
    ref.null eq local.get 0 table.get $t call_ref $base)
  (func (export "set") (param i32) local.get 0 ref.func $other table.set $t)
WAT
  assemble table-wrong <<'WAT'
  (import "api" "t" (table 3 (ref null $child)))
WAT
  assemble initialized <<'WAT'
  (func $first (type $child) i32.const 1 ref.i31)
  (func $next (type $child) i32.const 2 ref.i31)
  (global $seed (ref $child) (ref.func $next))
  (table $t (export "t") 3 (ref null $base) (ref.func $first))
  (elem (table $t) (i32.const 0) (ref $base) (ref.func $next) (global.get $seed))
  (elem $p (ref $child) (ref.func $next))
  (func (export "load") i32.const 2 i32.const 0 i32.const 1 table.init $t $p)
WAT
  for slot in child base; do
    segment=child
    if [[ $slot == child ]]; then segment=base; fi
    assemble "bad-$slot" <<WAT
  (func \$f (type \$base) ref.null any)
  (table \$t (export "t") 1 (ref null \$$slot))
  (elem (table \$t) (i32.const 0) (ref \$$segment) (ref.func \$f))
WAT
    if wasm-tools validate "$work/bad-$slot.wasm" 2>"$work/bad-$slot.validation"; then exit 1; fi
    grep -q 'type mismatch' "$work/bad-$slot.validation"
    expect_failure "bad-$slot" 'unsupported table at index 0' t
  done
  recover_source empty empty-run run
  grep -q ':wasm/parent ' "$work/empty-run.dx"
  recover_source table table-all
  recover_source table table-run run
  recover_source table-client table-client-all
  recover_source initialized initialized-all
  pending+=(empty-run table-all table-run table-client-all initialized-all)
}

check_tables() {
  local provider client
  for provider in empty empty-run; do
    binary_module "$provider"
    echo '(assert_trap (invoke "run") "uninitialized element")'
  done
  for provider in table table-all table-again; do
    wasm-tools strip --all "$work/$provider.wasm" | wasm-tools print >"$work/$provider.wat"
    grep -Eq '\(elem .*\(ref 1\) \(ref.func ' "$work/$provider.wat"
    grep -Fq ' call_indirect (type 0)' "$work/$provider.wat"
    grep -Fq ' return_call_indirect (type 1)' "$work/$provider.wat"
    for client in table-client table-client-all; do
      # Restore the original table for every client before mutating slot one.
      binary_module "$provider"
      echo '(register "api")'
      echo '(assert_unlinkable'
      binary_module table-wrong
      echo '"incompatible import type")'
      binary_module "$client"
      cat "$fixtures/table.wast"
    done
  done
  binary_module table-run
  cat <<'WAST'
(register "selected")
(module
  (import "selected" "run" (func $run (param i32) (result anyref)))
  (func (export "run") (result i32) i32.const 0 call $run ref.cast (ref i31) i31.get_s))
(assert_return (invoke "run") (i32.const 42))
WAST
  for provider in initialized initialized-all; do
    binary_module "$provider"
    echo '(register "api")'
    echo "(module $types"
    cat <<'WAST'
  (import "api" "t" (table $t 3 (ref null $base)))
  (import "api" "load" (func $load))
  (func (export "load") call $load)
  (func $read (param i32) (result i32)
    ref.null eq local.get 0 table.get $t call_ref $base ref.cast (ref i31) i31.get_s)
  (func (export "values") (result i32 i32 i32)
    i32.const 0 call $read i32.const 1 call $read i32.const 2 call $read))
(assert_return (invoke "values") (i32.const 2) (i32.const 2) (i32.const 1))
(assert_return (invoke "load"))
(assert_return (invoke "values") (i32.const 2) (i32.const 2) (i32.const 2))
WAST
  done
}
