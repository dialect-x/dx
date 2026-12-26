element_names=()

element_layout() {
  element_slot='(ref $tree)'
  element_inline=1
  element_null=''
  case $1 in
    mutable|immutable)
      element_slot='(ref null $tree)'
      element_inline=2
      element_null='(ref.null $tree)' ;;
  esac
  element_end=$((element_inline + 1))
  element_storage=$element_slot
  element_constructor=immutable-recursive-array/from-elements
  element_writable=false
  case $1 in
    mutable|required)
      element_storage="(mut $element_slot)"
      element_constructor=recursive-array/from-elements
      element_writable=true ;;
  esac
  case $1 in required|fixed) element_constructor+=/required ;; esac
}

render_element() {
  local template=$1
  shift
  sed -e "s|@slot@|$element_slot|g" -e "s|@storage@|$element_storage|g" \
    -e "s|@null@|$element_null|g" -e "s|@inline@|$element_inline|g" \
    -e "s|@end@|$element_end|g" "$@" "$fixtures/$template"
}

prepare_elements() {
  local layout name entry constraint operation body position cases=0
  local -a template
  for layout in "${tree_kinds[@]}"; do
    element_layout "$layout"
    name=element-$layout
    template=(element-module.wat.in)
    if $element_writable; then template+=(-e "/^@init@$/r $fixtures/element-init.wat.in"); fi
    render_element element-lib.wat.in | wasm-tools parse - -o "$work/$name-lib.wasm"
    render_element "${template[@]}" -e '/^@init@$/d' |
      wasm-tools parse - -o "$work/$name.wasm"
    wasm-tools validate "$work/$name-lib.wasm"
    wasm-tools validate "$work/$name.wasm"
    recover_source "$name" "$name-all"
    grep -Fq "($element_constructor " "$work/$name-all.dx"
    queue_recovery "$name" "$name-make" make
    element_names+=("$name-all" "$name-make")
    if $element_writable; then
      grep -Fq '(array/init-elements ' "$work/$name-all.dx"
      queue_recovery "$name" "$name-init" init
      element_names+=("$name-init")
    fi

    # Zero counts still require compatible references and a writable destination for initialization.
    for constraint in unrelated nullable required; do
      case $constraint in
        unrelated) entry='(ref $outer)' ;;
        nullable) entry='(ref null $tree)' ;;
        required) entry='(ref $tree)' ;;
      esac
      for operation in new init; do
        if [[ $constraint != unrelated && ( $constraint != nullable || -n $element_null ) ]]; then
          if [[ $operation == new ]] || $element_writable; then continue; fi
        fi
        case $operation in
          new)
            body='i32.const 0 i32.const 0 array.new_elem $tree 0 drop'
            position=2 ;;
          init)
            body='local.get 0 i32.const 0 i32.const 0 i32.const 0 array.init_elem $tree 0'
            position=4 ;;
        esac
        render_element element-invalid.wat.in -e "s|@entry@|$entry|" -e "s|@body@|$body|" |
          wasm-tools parse - -o "$work/$name-$constraint-$operation.wasm"
        cases=$((cases + 1))
        expect_invalid "$name-$constraint-$operation" "unsupported operand type at instruction $position" bad
      done
    done
  done
  test "$cases" = 15
}

check_elements() {
  local layout name version
  local -a template
  for layout in "${tree_kinds[@]}"; do
    element_layout "$layout"
    name=element-$layout
    template=(element-check.wast.in)
    if [[ -n $element_null ]]; then template+=(-e 's/^;; nullable: //'); fi
    binary_module "$name-lib"
    echo '(register "lib")'
    for version in "$name" "$name-all" "$name-make"; do
      binary_module "$version" '$element-api'
      echo '(register "element-api" $element-api)'
      binary_module "$version"
      echo '(register "element-copy")'
      render_element "${template[@]}"
      if [[ $version == "$name-make" ]]; then continue; fi
      if $element_writable; then
        if [[ $version == "$name" ]]; then
          binary_module "$name-init"
          echo '(register "element-init")'
          render_element element-init-check.wast.in
          cat <<'WAST'
(assert_return (invoke $element-write "target-is-seed") (i32.const 0))
(invoke $element-write "init" (i32.const 0) (i32.const 0) (i32.const 1))
(assert_return (invoke $element-write "target-is-seed") (i32.const 1))
(assert_trap (invoke $element-write "init" (i32.const 0) (i32.const 0) (i32.const 2)) "out of bounds")
WAST
        fi
        echo '(register "element-init" $element-api)'
        render_element element-init-check.wast.in
        if [[ -n $element_null ]]; then
          cat <<'WAST'
(invoke $element-write "init" (i32.const 0) (i32.const 1) (i32.const 1))
(assert_return (invoke $element-write "target-is-null") (i32.const 1))
WAST
        fi
        cat <<WAST
(invoke \$element-write "init" (i32.const 0) (i32.const 0) (i32.const 1))
(assert_return (invoke \$element-write "target-is-seed") (i32.const 1))
(invoke \$element-write "init" (i32.const 1) (i32.const $element_end) (i32.const 0))
(assert_trap (invoke \$element-write "init" (i32.const 1) (i32.const 0) (i32.const 1)) "out of bounds")
(assert_trap (invoke \$element-write "init" (i32.const 0) (i32.const $element_end) (i32.const 1)) "out of bounds")
WAST
      fi
      cat <<'WAST'
(invoke $element-api "discard")
(assert_return (invoke $element-probe "length" (i32.const 0) (i32.const 0)) (i32.const 0))
(assert_trap (invoke $element-probe "length" (i32.const 0) (i32.const 1)) "out of bounds")
WAST
      if $element_writable; then
        echo '(assert_trap (invoke $element-write "init-root") "out of bounds")'
      fi
      echo '(assert_return (invoke $element-probe "root-is-seed") (i32.const 1))'
    done
  done
}
