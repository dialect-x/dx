mixed_types='(rec
  (type $buf (sub (array (mut i16))))
  (type $read (sub (func (param i32) (result i32))))
  (type $base (sub (struct (field (mut i8)))))
  (type $entry (sub final $base (struct (field (mut i8)) (field i32))))
  (type $data (sub final $buf (array (mut i16))))
  (type $child (sub final $read (func (param i32) (result i32))))
  (type $other (func (param i32) (result i32))))'

prepare_mixed() {
  local copy siblings name
  copy=$(sed 's/\$/\$copy/g' <<<"$mixed_types")
  mixed_wide=$(sed 's/\$/\$wide/g; s/i8/i16/g' <<<"$mixed_types")
  wasm-tools parse -o "$work/mixed.wasm" <<WAT
(module $mixed_types $copy $mixed_wide
  (table 1 (ref null \$entry))
  (func (export "read") (type \$copychild) local.get 0 i32.const 2 i32.add)
  (func (export "other") (type \$other) local.get 0)
  (func (export "wide") (type \$widechild) local.get 0)
  (func (export "plain") (param i32) (result i32) local.get 0)
  (func (export "make") (result anyref) i32.const 0 i32.const 42 struct.new \$entry)
  (func (export "data") (result anyref) i32.const 42 array.new_fixed \$copydata 1))
WAT
  wasm-tools parse -o "$work/mixed-client.wasm" <<WAT
(module $mixed_types
  (import "api" "read" (func \$f (type \$read)))
  (table 1 funcref) (elem (i32.const 0) func \$f)
  (func (export "run") (result i32) i32.const 40 i32.const 0 call_indirect (type \$read))
  (func (export "wrong") (result i32) i32.const 40 i32.const 0 call_indirect (type \$other))
  (func (export "field") (param anyref) (result i32) local.get 0 ref.cast (ref \$entry) struct.get \$entry 1)
  (func (export "item") (param anyref) (result i32) local.get 0 ref.cast (ref \$data) i32.const 0 array.get_u \$data))
WAT
  recover_source mixed mixed-all
  recover_source mixed mixed-read read
  test "$(grep -c '^(wasm/rec ' "$work/mixed-all.dx")" = 2
  test "$(grep -c '^(wasm/rec ' "$work/mixed-read.dx")" = 1
  grep -q ':wasm/type ' "$work/mixed-read.dx"
  recover_source mixed-client mixed-run run
  recover_source mixed-client mixed-wrong wrong
  mixed_builds=(mixed-all mixed-read mixed-run mixed-wrong)

  # A hidden sibling contributes to the type of the exported function.
  hidden_names=(elements field argument recursive)
  for name in "${hidden_names[@]}" incompatible final; do
    case $name in
      elements) siblings='(type (array (ref null $next))) (type $next (func))' ;;
      field) siblings='(type (struct (field (ref null $next)))) (type $next (func))' ;;
      argument) siblings='(type (func (param (ref $a)))) (type $a (array i32))' ;;
      recursive) siblings='(type $a (array (ref null $a)))' ;;
      incompatible) siblings='(type $a (sub (array i32))) (type (sub final $a (array i64)))' ;;
      final) siblings='(type $a (struct)) (type (sub final $a (struct)))' ;;
    esac
    wasm-tools parse -o "$work/hidden-$name.wasm" <<WAT
(module (rec (type \$f (func)) $siblings) (func (export "f") (type \$f)))
WAT
    if [[ $name == incompatible || $name == final ]]; then
      if wasm-tools validate "$work/hidden-$name.wasm" 2>"$work/$name.err"; then exit 1; fi
      grep -q 'sub type' "$work/$name.err"
      expect_failure "hidden-$name" 'unsupported function signature or mismatched tail call results' f
      continue
    fi
    wasm-tools validate "$work/hidden-$name.wasm"
    wasm-tools parse -o "$work/receive-$name.wasm" <<WAT
(module (rec (type \$f (func)) $siblings)
  (import "api" "f" (func \$f (type \$f))) (func (export "run") call \$f))
WAT
    recover_source "hidden-$name" "$name-f" f
    recover_source "hidden-$name" "$name-all"
    mixed_builds+=("$name-f" "$name-all")
  done
}

check_mixed() {
  local name provider client wrong
  for name in "${hidden_names[@]}"; do
    for provider in "$name-f" "$name-all"; do
      binary_module "$provider"
      echo '(register "api")'
      binary_module "receive-$name"
      echo '(assert_return (invoke "run"))'
    done
  done

  for provider in mixed mixed-all mixed-again; do
    binary_module "$provider"
    echo '(register "provider")'
    echo '(register "api")'
    binary_module mixed-client
    echo '(assert_return (invoke "run") (i32.const 42))'
    echo '(assert_trap (invoke "wrong") "indirect call type mismatch")'
    cat "$fixtures/mixed.wast"
    binary_module mixed-wrong
    echo '(assert_trap (invoke "wrong") "indirect call type mismatch")'
    binary_module mixed-run
    echo '(assert_return (invoke "run") (i32.const 42))'
    binary_module mixed-read
    echo '(register "api")'
    for client in mixed-client mixed-run; do
      binary_module "$client"
      echo '(assert_return (invoke "run") (i32.const 42))'
    done
    for wrong in other wide plain; do
      cat <<WAST
(module $mixed_types $mixed_wide
  (import "provider" "other" (func \$other (type \$other)))
  (import "provider" "wide" (func \$wide (type \$widechild)))
  (import "provider" "plain" (func \$plain (param i32) (result i32)))
  (export "read" (func \$$wrong)))
(register "api")
WAST
      for client in mixed-client mixed-run; do
        echo '(assert_unlinkable'
        binary_module "$client"
        echo '"incompatible import type")'
      done
    done
  done
}
