prepare_tables() {
  local variant type slot item initial null activate
  for variant in mid required leaf; do
    type='$leaf'
    item='(struct.new $leaf (i32.const 42) (i32.const 7))'
    if [[ $variant == mid ]]; then
      type='$mid'
      item='(struct.new $mid (i32.const 42))'
    fi
    slot="(ref null $type)"
    initial=''
    null="(ref.null $type)"
    activate='s/;; optional: //'
    if [[ $variant == required ]]; then
      slot="(ref $type)"
      initial=$item
      null=''
      activate=''
    fi
    sed "s/@slot@/$slot/g; s/@item@/$item/g; s/@type@/$type/g; s/@initial@/$initial/; s/@null@/$null/" \
      "$fixtures/transfer.wat.in" >"$work/$variant.wat"
    sed "s/@type@/$type/g; s/@slot@/$slot/g; $activate" "$fixtures/transfer.wast.in" >"$work/$variant.wast"
    sed "s/@type@/$type/g" "$fixtures/entries.wast.in" >"$work/$variant-entries.wast"
    sed "s/@slot@/$slot/; s/@table@/src/" "$fixtures/slots.wast.in" >"$work/$variant-src.wast"
  done
  sed 's/@slot@/(ref null $base)/; s/@table@/dst/' "$fixtures/slots.wast.in" >"$work/dst.wast"
}

check_tables() {
  local variant api other client method
  local -a versions
  for variant in mid required leaf; do
    versions=("$variant" "$variant-all" "$variant-again")
    if [[ $variant == leaf ]]; then versions+=(leaf-direct); fi
    for api in "${versions[@]}"; do binary_module "$api" "\$$api"; done
    for api in "${versions[@]}"; do
      echo "(register \"api\" \$$api)"
      for client in size size-all; do
        cat "$work/dst.wast"
        binary_module "$client"
        echo '(assert_return (invoke "size") (i32.const 1))'
        cat "$work/$variant-src.wast"
        incompatible "$client"
      done
      cat "$work/$variant-entries.wast"
      for method in init create fill; do
        if [[ $variant != required ]]; then
          echo "(assert_return (invoke \$$api \"$method\" (i32.const 1)) (ref.null))"
        fi
        echo "(assert_trap (invoke \$$api \"$method\" (i32.const 2)) \"out of bounds table access\")"
      done
      for other in "${versions[@]}"; do
        echo "(register \"other\" \$$other)"
        cat "$work/$variant.wast"
      done
    done
  done
}
