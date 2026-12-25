earlier_types='(rec
  (type $inc (func (param i32) (result i32)))
  (type $dec (func (param i32) (result i32)))
  (type $box (struct (field (ref $inc)) (field (ref $dec))))
  (type $other (struct (field (ref $inc)) (field (ref $dec))))
  (type $rows (array (mut (ref null $box))))
  (type $apply (func (param (ref $box) (ref null $rows)) (result i32)))
  (type $factory (func (result (ref $box))))
  (type $invoke (func (param (ref $apply)) (result i32))))'

prepare_earlier() {
  local copy storage name base child message
  message='unsupported function signature or mismatched tail call results'
  copy=$(sed 's/\$/\$copy/g' <<<"$earlier_types")
  # Change only the target of one parameter or one field in each group.
  arg_types=$(sed 's/(param (ref \$box)/(param (ref $other)/; s/\$/\$arg/g' <<<"$earlier_types")
  field_types=$(sed '/(type \$box /s/(ref \$inc)/(ref $dec)/; s/\$/\$field/g' <<<"$earlier_types")
  wasm-tools parse -o "$work/earlier.wasm" <<WAT
(module $earlier_types $copy $arg_types $field_types
  (func \$inc (export "inc") (type \$copyinc) local.get 0 i32.const 1 i32.add)
  (func \$dec (type \$dec) local.get 0 i32.const 1 i32.sub)
  (elem declare func \$dec)
  (func \$make (export "make") (type \$factory) ref.func \$inc ref.func \$dec struct.new \$copybox)
  (func (export "apply") (type \$copyapply) i32.const 41 local.get 0 struct.get \$box 0 call_ref \$inc)
  (func (export "invoke") (type \$invoke) call \$make ref.null \$rows local.get 0 call_ref \$copyapply)
  (func (export "arg") (type \$arginc) local.get 0)
  (func (export "field") (type \$fieldinc) local.get 0))
WAT
  wasm-tools parse -o "$work/earlier-client.wasm" <<WAT
(module $earlier_types
  (import "api" "inc" (func \$inc (type \$inc)))
  (func (export "run") (result i32) i32.const 41 call \$inc))
WAT
  # The imported function only takes an integer but a sibling needs a nominal record identity.
  expect_failure earlier-client "$message" run
  recover_source earlier earlier-all
  test "$(grep -c '^(wasm/rec ' "$work/earlier-all.dx")" = 3
  earlier_exports=(inc make apply invoke arg field)
  earlier_builds=(earlier-all)
  for name in "${earlier_exports[@]}"; do
    recover_source earlier "earlier-$name" "$name"
    earlier_builds+=("earlier-$name")
  done

  # An array of references to the callback leaves the callback importable.
  storage='(rec (type $inc (func (param i32) (result i32))) (type $array (array (ref null $inc))))'
  wasm-tools parse -o "$work/stored.wasm" <<WAT
(module $storage
  (func (export "inc") (type \$inc) local.get 0 i32.const 1 i32.add))
WAT
  wasm-tools parse -o "$work/stored-client.wasm" <<WAT
(module $storage
  (import "api" "inc" (func \$inc (type \$inc))) (elem declare func \$inc)
  (func (export "run") (result i32)
    i32.const 41 ref.func \$inc array.new_fixed \$array 1 i32.const 0 array.get \$array call_ref \$inc))
WAT
  recover_source stored-client stored-run run
  recover_source stored stored-inc inc

  for name in immutable mutable; do
    base='(ref null $base)'
    child='(ref $child)'
    if [[ $name == mutable ]]; then
      base="(mut $base)"
      child="(mut $child)"
    fi
    wasm-tools parse -o "$work/inherited-$name.wasm" <<WAT
(module (rec
  (type \$base (sub (func (result i32))))
  (type \$child (sub final \$base (func (result i32))))
  (type \$box (sub (struct (field $base))))
  (type \$derived (sub final \$box (struct (field $child)))))
  (func \$child (export "child") (type \$child) i32.const 42)
  (func (export "make") (result (ref \$derived)) ref.func \$child struct.new \$derived)
  (func (export "run") (param (ref \$box)) (result i32) local.get 0 struct.get \$box 0 call_ref \$base))
WAT
  done
  wasm-tools validate "$work/inherited-immutable.wasm"
  if wasm-tools validate "$work/inherited-mutable.wasm" 2>"$work/inherited.err"; then exit 1; fi
  grep -q 'sub type' "$work/inherited.err"
  expect_failure inherited-mutable "$message" child
  recover_source inherited-immutable inherited-all
  earlier_builds+=(stored-run stored-inc inherited-all)
}

check_earlier() {
  local provider name client
  binary_module earlier
  echo '(register "original")'
  for provider in earlier earlier-all earlier-again selected; do
    if [[ $provider != earlier && $provider != selected ]]; then binary_module "$provider"; fi
    for name in "${earlier_exports[@]}"; do
      if [[ $provider == selected ]]; then binary_module "earlier-$name"; fi
      echo "(register \"$name\")"
      if [[ $name == inc ]]; then echo '(register "api")'; fi
    done
    binary_module earlier-client
    echo '(assert_return (invoke "run") (i32.const 42))'
    for name in arg field; do
      cat <<WAST
(module $arg_types $field_types
  (import "$name" "$name" (func \$wrong (type \$${name}inc)))
  (export "inc" (func \$wrong)))
(register "api")
(assert_unlinkable
WAST
      binary_module earlier-client
      echo '"incompatible import type")'
    done
    echo "(module $earlier_types"
    cat "$fixtures/earlier.wast"
  done
  for client in stored-client stored-run; do
    for provider in stored stored-inc; do
      binary_module "$provider"
      echo '(register "api")'
      binary_module "$client"
      echo '(assert_return (invoke "run") (i32.const 42))'
    done
    binary_module earlier
    echo '(register "api")'
    echo '(assert_unlinkable'
    binary_module "$client"
    echo '"incompatible import type")'
  done
  binary_module inherited-immutable
  echo '(register "source")'
  binary_module inherited-all
  cat "$fixtures/inherited.wast"
}
