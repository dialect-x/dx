source "$work/recovery.sh"
cp "$fixtures/"*.dx "$work/"
streams=(check base64 utf16 order leb gzip)
compile_recovered "${streams[@]}" inflate
for name in check base64 utf16; do recover_source "$name" "$name-one" probe; done
recover_source order order-one first
recover_source leb leb-one read
recover_source gzip gzip-one unpack
recover_source inflate inflate-one inflate
recover_source inflate inflate-all
grep -Eq '\(mut field[0-9]+ R[0-9]+\)' "$work/base64-one.dx"
grep -Fq ':wasm/structural' "$work/order-one.dx"
grep -Fq '(export/fn/type ' "$work/order-one.dx"
if grep -F 'recovered-layout' "$work/order-one.dx"; then exit 1; fi
grep -Fq '(namespace recovered-layout' "$work/leb-one.dx"

# Exposing a private marker in a declaration differs from using it in the body.
variant() {
  local source=$1 name=$2 extra=$3 use=${4-}
  sed -e "s/;; extra/$extra/" -e "s/;; use/$use/" "$fixtures/$source.wat" |
    wasm-tools parse - -o "$work/$name.wasm"
  wasm-tools validate "$work/$name.wasm"
}

hidden() {
  variant "$1" "$2-hidden" "$3"
  expect_failure "$2-hidden" "unsupported operand type at instruction $4" probe
}

hidden bytes bytes '(func (export "unused") (param (ref null $box)))' 5
hidden phase phase '(export "read" (func $read))' 5
hidden store store '(export "write" (func $set))' 3
hidden tag tag '(func (export "unused") (param (ref null $countB)))' 1
hidden chunk first '(func (export "unused") (param (ref null $firstB)))' 1
hidden chunk last '(func (export "unused") (result (ref null $lastB)) ref.null $lastB)' 1
hidden chunk array '(type (array (mut (ref null $firstB))))' 1
variant tag tag-used '' 'ref.null $countB call_ref $countB drop drop'
variant chunk chunk-used '' 'f64.const 0 i64.const 0 ref.null $firstB call_ref $firstB'
for name in tag-used chunk-used; do
  expect_failure "$name" 'unsupported function signature or mismatched tail call results' probe
done

variant bytes shared '(func (export "echo") (param (ref null $bytes)) (result (ref null $bytes)) local.get 0) (func (export "value") (result (ref $bytes)) i32.const 128 array.new_fixed $bytes 1)'
for name in bytes phase store tag chunk; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
sed '/type \$firstB/s/f64 i64/f64 f64/' "$fixtures/chunk.wat" | wasm-tools parse - -o "$work/first.wasm"
sed '/type \$lastB/s/f64 f32/f64 f64/' "$fixtures/chunk.wat" | wasm-tools parse - -o "$work/last.wasm"
records=(bytes shared phase store)
markers=(tag chunk first last)
for name in "${records[@]}"; do recover_source "$name" "$name-one" probe; done
for name in "${records[@]}" "${markers[@]}"; do recover_source "$name" "$name-all"; done
compile_recovered "${streams[@]/%/-one}" inflate-one inflate-all "${records[@]/%/-one}" \
  "${records[@]/%/-all}" "${markers[@]/%/-all}"
for name in "${streams[@]}"; do recover_source "$name-one" "$name-again"; done
compile_recovered "${streams[@]/%/-again}"

{
  check_scalar_calls check probe again 1:56833 -1:-1
  check_scalar_calls base64 probe again 1:102 -1:-4
  check_scalar_calls utf16 probe again 1:2 -1:-1
  check_scalar_calls order first again -1:61 1:216
  check_scalar_calls leb read again -2147483648:-2147483648 -1:-1 0:0 127:127 128:128 2147483647:2147483647
  check_scalar_calls gzip unpack again 5:5 4:-1
  check_scalar_calls inflate inflate all 300:99 299:-1

  for name in "${records[@]}"; do
    for version in "$name"{,-one,-all}; do
      binary_module "$version" "\$$version"
      case $name in
        bytes|shared) echo '(assert_return (invoke "probe") (i32.const 255))' ;;
        phase) echo '(assert_return (invoke "probe") (i32.const 1))' ;;
        store)
          echo '(assert_return (invoke "probe" (i32.const 41)) (i32.const 42))'
          echo '(assert_return (invoke "probe" (i32.const 2147483647)) (i32.const -2147483648))' ;;
      esac
    done
  done
  binary_module shared
  echo '(register "input")'
  cat "$fixtures/shared.wast"
  for name in "${markers[@]}"; do
    expected=1
    if [[ $name == first || $name == last ]]; then expected=0; fi
    for version in "$name"{,-all}; do
      binary_module "$version"
      echo "(assert_return (invoke \"probe\") (i32.const $expected))"
    done
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"
