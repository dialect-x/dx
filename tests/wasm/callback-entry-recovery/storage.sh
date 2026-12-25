storage_roots='(rec
  (type $first (func (result i32)))
  (type $a (sub (struct (field i32)))) (type $b (sub (struct (field i32))))
  (type $box (sub (struct (field (ref null $a)))))
  (type $array (sub (array i32))))'
storage_types='(rec
  (type $run (func (result i32)))
  (type $sibling (func (param (ref $a)) (result (ref null $array))))
  (type $child (sub final $a (struct (field i32))))
  (type $narrow (sub final $box (struct (field (ref $child)))))
  (type $entries (array (ref null $array)))
  (type $row (sub final $array (array i32))))'

prepare_storage() {
  local copy name types message
  message='unsupported function signature or mismatched tail call results'
  wasm-tools parse -o "$work/outside.wasm" <<'WAT'
(module (type $outside (sub (array i32)))
  (rec (type $f (func)) (type (array (ref null $outside))) (type (sub final $outside (array i32))))
  (func (export "f") (type $f)))
WAT
  wasm-tools validate "$work/outside.wasm"
  recover_source outside outside-f f

  # Resolve the duplicate first so the narrowed field must find the canonical parent.
  copy=$(sed 's/\$/\$other/g' <<<"$storage_roots")
  for name in storage invalid; do
    types=$storage_types
    if [[ $name == invalid ]]; then types=$(sed 's/sub final \$a /sub final $b /' <<<"$types"); fi
    wasm-tools parse -o "$work/$name.wasm" <<WAT
(module $copy $storage_roots $types
  (func (export "first") (type \$otherfirst) i32.const 41)
  (func (export "run") (type \$run) i32.const 42)
  (func (export "make") (param i32) (result (ref \$narrow))
    local.get 0 struct.new \$child struct.new \$narrow)
  (func (export "read") (param (ref \$box)) (result i32)
    local.get 0 struct.get \$box 0 struct.get \$a 0))
WAT
  done
  if wasm-tools validate "$work/invalid.wasm" 2>"$work/invalid.err"; then exit 1; fi
  grep -q 'sub type' "$work/invalid.err"
  expect_failure invalid "$message" run
  recover_source storage storage-all
  test "$(grep -c '^(wasm/rec ' "$work/storage-all.dx")" = 2
  recover_source storage storage-run run

  for name in right wrong; do
    types=$storage_types
    if [[ $name == wrong ]]; then types=$(sed 's/(param (ref \$a))/(param (ref $b))/' <<<"$types"); fi
    wasm-tools parse -o "$work/storage-$name.wasm" <<WAT
(module $storage_roots $types
  (import "api" "run" (func (type \$run))) (export "run" (func 0)))
WAT
  done
  expect_failure storage-right "$message" run
}

check_storage() {
  local provider
  binary_module outside-f
  echo '(assert_return (invoke "f"))'
  for provider in storage storage-all storage-again storage-run; do
    binary_module "$provider"
    echo '(register "api")'
    if [[ $provider == storage ]]; then echo '(register "original")'; fi
    binary_module storage-right
    echo '(assert_return (invoke "run") (i32.const 42))'
    echo '(assert_unlinkable'
    binary_module storage-wrong
    echo '"incompatible import type")'
    if [[ $provider == storage-run ]]; then continue; fi
    cat <<WAST
(module $storage_roots $storage_types
  (import "original" "make" (func \$make (param i32) (result (ref \$narrow))))
  (import "original" "read" (func \$read (param (ref \$box)) (result i32)))
  (import "api" "make" (func \$create (param i32) (result (ref \$narrow))))
  (import "api" "read" (func \$get (param (ref \$box)) (result i32)))
  (func (export "forward") (result i32) i32.const 41 call \$make call \$get)
  (func (export "backward") (result i32) i32.const 42 call \$create call \$read))
(assert_return (invoke "forward") (i32.const 41))
(assert_return (invoke "backward") (i32.const 42))
WAST
  done
}
