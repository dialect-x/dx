record_parent() {
  echo "(rec
    (type \$p$1 (sub (func (result i32))))
    (type \$r$1 (sub (struct (field (ref \$p$1))))))"
}

record_child() {
  echo "(rec
    (type \$g$1 (sub final \$p$1 (func (result i32))))
    (type (sub final \$r$1 (struct (field (ref \$g$1)) ${2-}))))"
}

prepare_records() {
  local name shape mutable
  # Groups a and b use equivalent parents at different indices.
  record_types="$(record_parent a)$(record_parent b)$(record_child a)$(record_child b)"
  record_extra="$(record_parent c)$(record_child c '(field i32)')"
  wasm-tools parse -o "$work/records.wasm" <<WAT
(module $record_types $record_extra
  (func \$f (export "f") (type \$gb) i32.const 42)
  (func (export "other") (type \$gc) i32.const 7)
  (global (export "alias") (ref \$ga) (ref.func \$f)))
WAT
  wasm-tools parse -o "$work/records-client.wasm" <<WAT
(module $record_types
  (import "api" "f" (func \$child (type \$ga)))
  (import "api" "f" (func \$parent (type \$pb)))
  (func (export "run") (result i32) call \$parent)
  (func (export "same") (param funcref) (result i32) local.get 0 ref.test (ref \$gb)))
WAT
  recover_source records records-all
  recover_source records-client records-client-all

  wasm-tools parse -o "$work/plain-member.wasm" <<'WAT'
(module
  (rec (type $f (func)) (type (struct (field (ref $f)))))
  (func (export "member") (type $f)))
WAT
  for name in plain-test hidden-test; do
    shape=''
    if [[ $name == hidden-test ]]; then shape='(param (ref $r))'; fi
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module (rec (type \$f (func $shape)) (type \$r (struct (field (ref \$f)))))
  (func (export "is") (param funcref) (result i32) local.get 0 ref.test (ref \$f)))
WAT
  done
  recover_source plain-test plain-is is
  wasm-tools validate "$work/hidden-test.wasm"
  expect_failure hidden-test 'unsupported operand type at instruction 1' is

  # Making both fields mutable prevents the derived record from narrowing the callback.
  mutable=$(sed -E 's/\(field (\(ref \$[pg]a\))\)/(field (mut \1))/' <<<"$(record_parent a)$(record_child a)")
  wasm-tools parse -o "$work/mutable-test.wasm" <<WAT
(module $mutable (func (export "f") (type \$ga) i32.const 42))
WAT
  if wasm-tools validate "$work/mutable-test.wasm" 2>"$work/mutable-test.err"; then exit 1; fi
  grep -q 'sub type' "$work/mutable-test.err"
  expect_failure mutable-test 'unsupported function signature or mismatched tail call results' f
}

check_records() {
  local provider client
  for provider in records records-all records-again; do
    binary_module "$provider" '$records'
    echo '(register "provider")'
    for client in records-client records-client-all; do
      echo '(register "api" $records)'
      binary_module "$client"
      cat <<WAST
(assert_return (invoke "run") (i32.const 42))
(register "reader")
(module $record_types $record_extra
  (import "provider" "f" (func \$f (type \$ga)))
  (import "provider" "other" (func \$other (type \$gc)))
  (import "reader" "same" (func \$same (param funcref) (result i32)))
  (elem declare func \$f \$other)
  (func (export "match") (result i32) ref.func \$f call \$same)
  (func (export "different") (result i32) ref.func \$other call \$same)
  (export "f" (func \$other)))
(register "api")
(assert_return (invoke "match") (i32.const 1))
(assert_return (invoke "different") (i32.const 0))
(assert_unlinkable
WAST
      binary_module "$client"
      echo '"incompatible import type")'
    done
  done
  binary_module plain-member
  echo '(register "plain")'
  for client in plain-test plain-is; do
    binary_module "$client"
    cat <<'WAST'
(register "test")
(module
  (rec (type $f (func)) (type (struct (field (ref $f)))))
  (import "plain" "member" (func $member (type $f)))
  (import "test" "is" (func $is (param funcref) (result i32)))
  (elem declare func $member)
  (func (export "member") (result i32) ref.func $member call $is)
  (func (export "null") (result i32) ref.null func call $is))
(assert_return (invoke "member") (i32.const 1))
(assert_return (invoke "null") (i32.const 0))
WAST
  done
}
