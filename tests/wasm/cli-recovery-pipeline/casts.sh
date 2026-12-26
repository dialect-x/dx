# The option is also a legal export name after the input path.
flag=--custom-descriptors
printf '%s' '(module
    (type $t (struct))
    (func (export "make") (result structref) struct.new $t)
    (func (export "--custom-descriptors") (param structref) (result i32)
      (block (result arrayref)
        local.get 0 br_on_cast 0 structref arrayref
        drop i32.const 0 return)
      drop i32.const 1)
    (func (export "fail") (param structref) (result i32)
      (block (result (ref struct))
        local.get 0 br_on_cast_fail 0 structref arrayref
        drop i32.const 1 return)
      drop i32.const 0))' >casts.txt
wasm-tools parse casts.txt -o casts.wasm
status=0
recover "$PWD/casts.wasm" >strict.out 2>strict.err || status=$?
[[ $status == 1 && ! -s strict.out ]] || exit 1
grep -Fq 'unsupported operand type' strict.err
recover "$flag" "$PWD/casts.wasm" >casts.dx
recover --wat "$flag" "$PWD/casts.txt" | cmp - casts.dx
recover "$flag" --wat "$PWD/casts.txt" | cmp - casts.dx
recover "$flag" "$PWD/casts.wasm" "$flag" >selected.dx
recover --exports-json '["--custom-descriptors"]' "$flag" "$PWD/casts.wasm" | cmp - selected.dx
grep -Fq '(export "--custom-descriptors" ' selected.dx
if grep -Fq '(export "fail" ' selected.dx; then exit 1; fi
status=0
recover "$flag" >usage.out 2>usage.err || status=$?
[[ $status == 2 ]] || exit 1
status=0
recover "$flag" "$flag" "$PWD/casts.wasm" >duplicate.out 2>duplicate.err || status=$?
[[ $status == 2 ]] || exit 1
