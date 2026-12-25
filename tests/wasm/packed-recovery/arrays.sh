prepare_fields() {
  local layout field index=0 name
  wasm-tools parse "$fixtures/abstract.wat" -o "$work/abstract.wasm"
  cp "$fixtures/packet.dx" "$work/byte.dx"
  sed 's/immutable-byte-array/immutable-u16-array/g' "$fixtures/packet.dx" >"$work/half.dx"
  compile_recovered byte half
  wasm-tools parse "$fixtures/packet.wat" -o "$work/byte-client.wasm"
  sed 's/(array i8)/(array i16)/' "$fixtures/packet.wat" | wasm-tools parse - -o "$work/half-client.wasm"
  for name in abstract byte half; do
    recover_source "$name" "$name-all"
    recover_source "$name" "$name-read" read
    if [[ $name != abstract ]]; then grep -Fq ':wasm/structural' "$work/$name-read.dx"; fi
  done

  while IFS='|' read -r layout field; do
    name=layout-$index
    wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (type $layout) (type (struct (field $field)))
  (import "lib" "send" (func (param (ref 1)))) (export "send" (func 0)))
WAT
    wasm-tools validate "$work/$name.wasm"
    expect_failure "$name" 'unsupported function signature or mismatched tail call results' send
    index=$((index + 1))
  done <"$fixtures/layouts.txt"
  test "$index" = 12
}

check_fields() {
  local name make use width other expected
  for name in {abstract,byte,half}{,-all,-again,-read}; do
    binary_module "$name" "\$$name"
  done
  for make in abstract{,-all,-again}; do
    echo "(register \"make\" \$$make)"
    for use in abstract{,-all,-again,-read}; do
      echo "(register \"use\" \$$use)"
      cat "$fixtures/abstract.wast"
      if [[ $use != abstract-read ]]; then cat "$fixtures/subtype.wast"; fi
    done
  done
  for width in byte half; do
    if [[ $width == byte ]]; then other=half; expected=205; else other=byte; expected=43981; fi
    for make in "$width"{,-all,-again}; do
      echo "(register \"make\" \$$make)"
      for use in "$width"{,-all,-again,-read}; do
        echo "(register \"use\" \$$use)"
        binary_module "$width-client"
        echo "(assert_return (invoke \"data\") (i32.const $expected))"
        echo '(assert_return (invoke "empty") (i32.const -1))'
      done
      for use in "$other"{,-all,-again,-read}; do
        echo "(register \"use\" \$$use)"
        echo '(assert_unlinkable'
        binary_module "$width-client"
        echo '"incompatible import type")'
      done
    done
  done
}
