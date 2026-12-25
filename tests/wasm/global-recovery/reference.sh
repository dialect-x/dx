reference_consumer() {
  local name=$1 type=$2 body=$3
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (import "m" "slot" (global \$slot $type))
  $body)
WAT
}

read_slot='(func (export "read") (result eqref) global.get $slot)'
reference_consumer nullable eqref "$read_slot"
reference_consumer non-null '(ref eq)' "$read_slot"
reference_consumer narrow i31ref "$read_slot"
reference_consumer mutable '(mut eqref)' '(func (export "swap") (param eqref) (result eqref)
  global.get $slot local.get 0 global.set $slot)'

references=()
while IFS='|' read -r name declaration; do
  echo "(module $declaration (export \"slot\" (global \$slot)))" | wasm-tools parse - -o "$work/$name.wasm"
  recover_source "$name" "$name-selected" slot
  recover_source "$name" "$name-all"
  references+=("$name-selected" "$name-all")
done <<'WAT'
null-eq|(global $slot eqref (ref.null eq))
null-none|(global $seed i31ref (ref.null none)) (global $slot eqref (global.get $seed))
negative|(global $seed (ref i31) (ref.i31 (i32.const -7))) (global $slot eqref (global.get $seed))
WAT

heaps=(eq i31 struct array exn)
for heap in "${heaps[@]}"; do
  type="(mut (ref null $heap))"
  echo "(module (global (export \"slot\") $type (ref.null $heap)))" | wasm-tools parse - -o "$work/ref-$heap.wasm"
  reference_consumer "empty-$heap" "$type" '(func (export "empty") (result i32) global.get $slot ref.is_null)'
  recover_source "ref-$heap" "ref-$heap-selected" slot
  references+=("ref-$heap-selected")
done

wasm-tools parse - -o "$work/packed.wasm" <<'WAT'
(module
  (import "env" "seed" (global $seed i32))
  (global $packed (ref i31) (ref.i31 (i32.add (global.get $seed) (i32.const 1))))
  (global (export "slot") (mut eqref) (global.get $packed)))
WAT
wasm-tools parse - -o "$work/relay.wasm" <<'WAT'
(module (import "m" "slot" (global $slot (mut eqref)))
  (export "slot" (global $slot)))
WAT
recover_source packed packed-selected slot
recover_source relay relay-selected slot
compile_recovered "${references[@]}" packed-selected relay-selected
inspect relay-selected slot

{
  for name in null-eq null-none negative; do
    for module in "$name" "$name-selected" "$name-all"; do
      binary_module "$module"
      echo '(register "m")'
      binary_module nullable
      cat <<'WAST'
(register "reader")
(module
  (import "reader" "read" (func $read (result eqref)))
  (func (export "empty") (result i32) call $read ref.is_null)
  (func (export "signed") (result i32) call $read ref.cast (ref i31) i31.get_s))
WAST
      if [[ $name == negative ]]; then
        echo '(assert_return (invoke "signed") (i32.const -7))'
      else
        echo '(assert_return (invoke "empty") (i32.const 1))'
      fi
      # A non-null initializer cannot strengthen the declared type.
      for incompatible in non-null narrow mutable; do
        echo '(assert_unlinkable'
        binary_module "$incompatible"
        echo '"incompatible import type")'
      done
    done
  done

  for heap in "${heaps[@]}"; do
    for module in "ref-$heap" "ref-$heap-selected"; do
      binary_module "$module"
      echo '(register "m")'
      binary_module "empty-$heap"
      echo '(assert_return (invoke "empty") (i32.const 1))'
    done
  done

  echo '(module (global (export "seed") i32 (i32.const 41)))'
  echo '(register "env")'
  for module in packed packed-selected; do
    binary_module "$module" '$host'
    echo '(register "m")'
    binary_module relay-selected
    echo '(register "relay")'
    echo '(register "m")'
    binary_module mutable
    echo '(register "forwarded")'
    echo '(register "m" $host)'
    binary_module mutable
    echo '(register "direct")'
    binary_module "$module"
    echo '(register "fresh")'
    cat "$fixtures/relay.wast"
  done
} >>"$work/check.wast"

reject_slots <<'WAT'
bad-eq|0|(global (export "slot") (ref eq) (ref.null eq))
bad-func|0|(global (export "slot") eqref (ref.null func))
bad-struct|0|(global (export "slot") structref (ref.i31 (i32.const 1)))
bad-narrow|0|(global $src eqref (ref.null eq)) (global (export "slot") i31ref (global.get $src))
WAT
