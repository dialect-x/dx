boundary_types='(rec
  (type $run (func (param (ref $read)) (result i32)))
  (type $read (func (result i32)))
  (type $other (func (result i32))))'

prepare_siblings() {
  local name op types copy entry private
  wasm-tools parse -o "$work/siblings.wasm" <<WAT
(module $boundary_types
  (func (export "run") (type \$run) local.get 0 call_ref \$read)
  (func (export "read") (type \$read) i32.const 42)
  (func (export "other") (type \$other) i32.const 17))
WAT
  wasm-tools parse -o "$work/client.wasm" <<WAT
(module $boundary_types
  (import "api" "run" (func \$f (type \$run)))
  (import "api" "read" (func \$r (type \$read)))
  (table 1 funcref) (elem (i32.const 0) func \$f) (elem declare func \$r)
  (func (export "direct") (result i32) ref.func \$r call \$f)
  (func (export "indirect") (result i32) ref.func \$r i32.const 0 call_indirect (type \$run))
  (func (export "tail") (result i32) ref.func \$r i32.const 0 return_call_indirect (type \$run)))
WAT
  queue_recovery client client-all
  queue_recovery client client-indirect indirect
  sibling_builds=(client-all client-indirect)

  # A nested record has no package identity at either boundary.
  private='(type $record (struct (field i32)))
    (rec (type $run (func (param (ref null $read))))
      (type $read (func (result (ref $record)))))'
  wasm-tools parse -o "$work/private-import.wasm" <<WAT
(module $private
  (import "api" "run" (func \$f (type \$run)))
  (func (export "run") ref.null \$read call \$f))
WAT
  wasm-tools parse -o "$work/private-indirect.wasm" <<WAT
(module $private (table 1 funcref)
  (func (export "run") ref.null \$read i32.const 0 call_indirect (type \$run)))
WAT
  wasm-tools validate "$work/private-import.wasm"
  wasm-tools validate "$work/private-indirect.wasm"
  expect_failure private-import 'unsupported function signature or mismatched tail call results' run
  expect_failure private-indirect 'unsupported call target or signature at index 1' run

  for name in forward backward; do
    op=call_ref
    if [[ $name == backward ]]; then op=return_call_ref; fi
    types=$(cat "$fixtures/$name.wat")
    copy=$(sed 's/[$]/$copy/g' "$fixtures/$name.wat")
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $types $copy
  (func (export "run") (type \$run) local.get 0 $op \$read)
  (func (export "read") (type \$copyread) i32.const 42)
  (func (export "keep") (type \$copykeep) local.get 0))
WAT
    recover_source "$name" "$name-all"
    test "$(grep -c '^(wasm/rec ' "$work/$name-all.dx")" = 1
    for entry in run read keep; do
      recover_source "$name" "$name-$entry" "$entry"
      test "$(grep -c '^(export/fn/type ' "$work/$name-$entry.dx")" = 3
      sibling_builds+=("$name-$entry")
    done
    sibling_builds+=("$name-all")
  done

  wasm-tools parse "$fixtures/distinct.wat" -o "$work/distinct.wasm"
  recover_source distinct distinct-all
  test "$(grep -c '^(wasm/rec ' "$work/distinct-all.dx")" = 3
  sibling_builds+=(distinct-all)
}

check_siblings() {
  local client name entry version
  binary_module siblings '$siblings'
  echo '(register "real" $siblings)'
  # The replacement has identical slots but a different position in the recursive group.
  cat <<WAST
(module \$wrong $boundary_types
  (import "real" "run" (func \$f (type \$run)))
  (import "real" "other" (func \$r (type \$other)))
  (export "run" (func \$f))
  (export "read" (func \$r)))
WAST
  for client in client client-all client-indirect; do
    echo '(register "api" $siblings)'
    binary_module "$client"
    echo '(assert_return (invoke "indirect") (i32.const 42))'
    if [[ $client != client-indirect ]]; then
      echo '(assert_return (invoke "direct") (i32.const 42))'
      echo '(assert_return (invoke "tail") (i32.const 42))'
    fi
    echo '(register "api" $wrong) (assert_unlinkable'
    binary_module "$client"
    echo '"incompatible import type")'
  done

  for name in forward backward; do
    binary_module "$name"
    echo '(register "original")'
    for version in whole selected; do
      if [[ $version == whole ]]; then binary_module "$name-all"; fi
      for entry in run read keep; do
        if [[ $version == selected ]]; then binary_module "$name-$entry"; fi
        echo "(register \"$entry\")"
      done
      echo '(module'
      cat "$fixtures/$name.wat"
      cat "$fixtures/sibling.wast"
      if [[ $name == backward ]]; then
        echo '(func (export "null") ref.null $read call $run drop))'
        echo '(assert_trap (invoke "null") "null")'
      else
        echo ')'
      fi
      echo '(assert_return (invoke "incoming") (i32.const 42))'
      echo '(assert_return (invoke "outgoing") (i32.const 42))'
      echo '(assert_return (invoke "keep") (i32.const 42))'
      echo '(assert_return (invoke "empty") (i32.const 1))'
      if [[ $name == forward ]]; then
        echo '(assert_unlinkable (module'
        sed 's/(param (ref $read))/(param (ref null $read))/' "$fixtures/forward.wat"
        echo '(import "run" "run" (func (type $run)))) "incompatible import type")'
      fi
    done
  done
}
