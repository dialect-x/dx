# Exercises recursive array types through the original and recovered modules.
for cyclic_mutable in mutable immutable; do
  for cyclic_nullable in nullable nonnullable; do
    cyclic_case=cyclic-$cyclic_mutable-$cyclic_nullable
    cyclic_ref='(ref $node)'
    cyclic_blank=
    cyclic_link=
    if [[ $cyclic_nullable == nullable ]]; then
      cyclic_ref='(ref null $node)'
      cyclic_blank='(func (export "blank") (result (ref $node))
        i32.const 1 array.new_default $node)'
    fi
    cyclic_slot=$cyclic_ref
    if [[ $cyclic_mutable == mutable ]]; then
      cyclic_slot="(mut $cyclic_ref)"
      cyclic_link='(func (export "link") (param (ref $node) (ref $node))
        local.get 0 i32.const 0 local.get 1 array.set $node)'
    fi
    cyclic_type="(type \$node (sub (array $cyclic_slot)))"
    wasm-tools parse -o "$work/$cyclic_case.wasm" <<WAT
(module $cyclic_type
  (func (export "empty") (result (ref \$node)) array.new_fixed \$node 0)
  (func (export "wrap") (param (ref \$node)) (result (ref \$node))
    local.get 0 i32.const 1 array.new \$node)
  (func (export "head") (param (ref \$node)) (result $cyclic_ref)
    local.get 0 i32.const 0 array.get \$node)
  $cyclic_blank
  $cyclic_link)
WAT
    wasm-tools parse -o "$work/$cyclic_case-consumer.wasm" <<WAT
(module $cyclic_type
  (import "api" "head" (func \$head (param (ref \$node)) (result $cyclic_ref)))
  (import "api" "wrap" (func \$wrap (param (ref \$node)) (result (ref \$node))))
  (func (export "roundtrip") (param (ref \$node)) (result $cyclic_ref)
    local.get 0 call \$wrap call \$head)
  (func (export "read") (param (ref \$node)) (result $cyclic_ref)
    local.get 0 i32.const 0 array.get \$node))
WAT
    recover_module "$cyclic_case" "$cyclic_case-rebuilt"
    grep -E '\(export/array/type node .* :wasm/open\)' "$work/$cyclic_case-rebuilt.dx" >/dev/null
    if grep -Fq 'recursive-array/' "$work/$cyclic_case-rebuilt.dx"; then
      echo "Found a synthetic recursive-array type in $cyclic_case" >&2
      exit 1
    fi

    if [[ $cyclic_nullable == nonnullable ]]; then
      wasm-tools parse -o "$work/$cyclic_case-invalid.wasm" <<WAT
(module $cyclic_type
  (func (export "bad") (result (ref \$node)) i32.const 0 array.new_default \$node))
WAT
    fi

    {
      binary_module "$cyclic_case" '$original'
      echo '(register "original" $original)'
      for cyclic_provider in "$cyclic_case" "$cyclic_case-rebuilt"; do
        if [[ $cyclic_provider == "$cyclic_case" ]]; then
          echo '(register "api" $original)'
        else
          binary_module "$cyclic_provider"
          echo '(register "api")'
        fi
        binary_module "$cyclic_case-consumer"
        echo '(register "consumer")'

        # Keep the original leaf and the provider's wrapper across the identity checks.
        cat <<WAST
(module $cyclic_type
  (import "original" "empty" (func \$empty (result (ref \$node))))
  (import "api" "wrap" (func \$wrap (param (ref \$node)) (result (ref \$node))))
  (import "consumer" "roundtrip" (func \$roundtrip (param (ref \$node)) (result $cyclic_ref)))
  (import "consumer" "read" (func \$read (param (ref \$node)) (result $cyclic_ref)))
WAST
        if [[ $cyclic_nullable == nullable ]]; then
          echo '  (import "api" "blank" (func $blank (result (ref $node))))'
        fi
        if [[ $cyclic_mutable == mutable ]]; then
          cat <<WAST
  (import "api" "link" (func \$link (param (ref \$node) (ref \$node))))
  (import "original" "head" (func \$head (param (ref \$node)) (result $cyclic_ref)))
WAST
        fi
        cat <<'WAST'
  (global $leaf (mut (ref null $node)) (ref.null $node))
  (global $wrapper (mut (ref null $node)) (ref.null $node))
  (func (export "roundtrip") (result i32)
    call $empty global.set $leaf
    global.get $leaf ref.as_non_null call $roundtrip global.get $leaf ref.eq)
  (func (export "read") (result i32)
    global.get $leaf ref.as_non_null call $wrap global.set $wrapper
    global.get $wrapper ref.as_non_null call $read global.get $leaf ref.eq)
WAST
        if [[ $cyclic_nullable == nullable ]]; then
          cat <<'WAST'
  (func (export "blank") (result i32) call $blank call $read ref.is_null)
WAST
        fi
        if [[ $cyclic_mutable == mutable ]]; then
          cat <<'WAST'
  (func (export "link")
    global.get $wrapper ref.as_non_null global.get $wrapper ref.as_non_null call $link)
  (func (export "read-cycle") (result i32)
    global.get $wrapper ref.as_non_null call $read global.get $wrapper ref.eq)
  (func (export "head-cycle") (result i32)
    global.get $wrapper ref.as_non_null call $head global.get $wrapper ref.eq)
WAST
        fi
        cat <<'WAST'
)
(assert_return (invoke "roundtrip") (i32.const 1))
(assert_return (invoke "read") (i32.const 1))
WAST
        if [[ $cyclic_nullable == nullable ]]; then
          echo '(assert_return (invoke "blank") (i32.const 1))'
        fi
        if [[ $cyclic_mutable == mutable ]]; then
          cat <<'WAST'
(assert_return (invoke "link"))
(assert_return (invoke "read-cycle") (i32.const 1))
(assert_return (invoke "head-cycle") (i32.const 1))
WAST
        fi
      done
      if [[ $cyclic_nullable == nonnullable ]]; then
        echo '(assert_invalid'
        binary_module "$cyclic_case-invalid"
        echo '"defaultable")'
      fi
    } >"$work/$cyclic_case.wast"
    wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/$cyclic_case.wast"
    if [[ $cyclic_nullable == nonnullable ]]; then
      reject_recovery "$cyclic_case-invalid" bad
    fi
  done
done

# The parent's element and the child's parent link form one recursive component.
cyclic_types='(rec (type $base (sub (array (ref null $child))))
  (type $child (sub final $base (array (ref null $child)))))'
wasm-tools parse -o "$work/cyclic-parent.wasm" <<WAT
(module $cyclic_types
  (func (export "up") (param (ref \$child)) (result (ref \$base)) local.get 0))
WAT
wasm-tools parse -o "$work/cyclic-parent-consumer.wasm" <<WAT
(module $cyclic_types
  (import "api" "up" (func \$up (param (ref \$child)) (result (ref \$base))))
  (func (export "size") (result i32)
    i32.const 7 array.new_default \$child call \$up array.len))
WAT
recover_module cyclic-parent cyclic-parent-rebuilt up
wasm-tools validate "$work/cyclic-parent.wasm"
{
  for cyclic_provider in cyclic-parent cyclic-parent-rebuilt; do
    binary_module "$cyclic_provider"
    echo '(register "api")'
    binary_module cyclic-parent-consumer
    echo '(assert_return (invoke "size") (i32.const 7))'
  done
} >"$work/cyclic-parent.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/cyclic-parent.wast"

# Reverse the record and array to catch sorting that changes the recursion group.
for cyclic_form in record-first array-first final-first two-arrays structural-tail; do
  cyclic_node='(type $node (sub (array (mut (ref null $link)))))'
  if [[ $cyclic_form == final-first ]]; then
    cyclic_node='(type $node (array (mut (ref null $link))))'
  fi
  cyclic_link='(type $link (struct (field (ref $node))))'
  cyclic_make='struct.new $link'
  cyclic_read='struct.get $link 0'
  case $cyclic_form in
    two-arrays) cyclic_link='(type $link (sub (array (ref $node))))' ;;
    structural-tail) cyclic_link='(type $link (array (ref $node)))' ;;
  esac
  if [[ $cyclic_form == two-arrays || $cyclic_form == structural-tail ]]; then
    cyclic_make='array.new_fixed $link 1'
    cyclic_read='i32.const 0 array.get $link'
  fi
  cyclic_types="(rec $cyclic_node $cyclic_link)"
  if [[ $cyclic_form == record-first ]]; then
    cyclic_types="(rec $cyclic_link $cyclic_node)"
  fi
  cyclic_case=cyclic-$cyclic_form
  wasm-tools parse -o "$work/$cyclic_case.wasm" <<WAT
(module $cyclic_types
  (func (export "make") (result (ref \$node)) (local (ref \$node))
    i32.const 1 array.new_default \$node local.tee 0
    i32.const 0 local.get 0 $cyclic_make
    array.set \$node local.get 0))
WAT
  wasm-tools parse -o "$work/$cyclic_case-consumer.wasm" <<WAT
(module $cyclic_types
  (import "api" "make" (func \$make (result (ref \$node))))
  (func (export "cycle") (result i32) (local (ref \$node))
    call \$make local.tee 0 i32.const 0 array.get \$node
    $cyclic_read
    local.get 0 ref.eq))
WAT
  recover_module "$cyclic_case" "$cyclic_case-rebuilt" make
  if [[ $cyclic_form == final-first ]]; then
    grep -F '(export/array/type R0000000000 (array/T (Nullable R0000000001)))' "$work/$cyclic_case-rebuilt.dx" >/dev/null
  fi
  if [[ $cyclic_form == structural-tail ]]; then
    grep -F '(export/type R0000000001 ' "$work/$cyclic_case-rebuilt.dx" >/dev/null
  fi
  wasm-tools validate "$work/$cyclic_case.wasm"
  {
    for cyclic_provider in "$cyclic_case" "$cyclic_case-rebuilt"; do
      binary_module "$cyclic_provider"
      echo '(register "api")'
      binary_module "$cyclic_case-consumer"
      echo '(assert_return (invoke "cycle") (i32.const 1))'
    done
  } >"$work/$cyclic_case.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/$cyclic_case.wast"
done
