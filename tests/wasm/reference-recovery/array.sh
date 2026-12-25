# Checks the four abstract equality types across independently recovered modules.
array_names=()
prepare_arrays() {
  local shape side name
  for side in save mixed; do
    wasm-tools parse "$fixtures/array-$side.wat" -o "$work/array-$side.wasm"
    recover_source "array-$side" "array-$side-one" "$side"
    array_names+=("array-$side-one")
  done
  for shape in eq i31 struct array; do
    for side in provider consumer; do
      name=array-$shape-$side
      sed "s/@kind@/$shape/g" "$fixtures/array-$side.wat.in" | wasm-tools parse -o "$work/$name.wasm"
      recover_source "$name" "$name-all"
      array_names+=("$name-all")
    done
  done
}

array_checks() {
  local suffix shape first second provider consumer
  for suffix in '' -one; do
    binary_module "array-save$suffix"
    echo '(register "p")'
    cat "$fixtures/array-probe.wast"
    binary_module "array-mixed$suffix"
    echo '(assert_return (invoke "mixed") (i32.const 1))'
  done
  while IFS='|' read -r shape first second; do
    cat <<WAT
(module
  (type \$wrong (array (mut (ref $shape))))
  (func (export "read") (param (ref null \$wrong) i32) (result (ref null $shape))
    local.get 0 local.get 1 array.get \$wrong))
(register "p")
WAT
    for consumer in array-$shape-consumer{,-all}; do
      echo '(assert_unlinkable'
      binary_module "$consumer"
      echo '"incompatible import type")'
    done
    for provider in array-$shape-provider{,-all}; do
      binary_module "$provider"
      echo '(register "p")'
      for consumer in array-$shape-consumer{,-all}; do
        binary_module "$consumer"
        echo '(register "c")'
        sed "s/@kind@/$shape/g;s/@first@/$first/g;s/@second@/$second/g" "$fixtures/array.wast.in"
      done
    done
  done <<'CASES'
eq|struct.new $record|i32.const 3 array.new_default $buf
i31|i32.const -17 ref.i31|i32.const 42 ref.i31
struct|struct.new $record|struct.new $record
array|i32.const 3 array.new_default $buf|i32.const 3 array.new_default $buf
CASES
}
