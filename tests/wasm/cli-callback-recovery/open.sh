# Keep each consumer's table alive while both producers write their own records.
open_group() {
  local name=open-$1 types=$2 consumer
  local records="$types
    (type \$root (sub (struct)))
    (type \$box (sub final \$root (struct (field (ref null \$open)))))"
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module $records
    (global (export "empty") (ref null \$box) (ref.null \$box))
    (table (export "boxes") 1 (ref null \$box))
    (func (export "id") (param (ref null \$box)) (result (ref null \$box)) local.get 0)
    (func (export "make") (result (ref \$box)) ref.null \$open struct.new \$box))
WAT
  recover "$name" "$name-rebuilt"
  {
    binary_module "$name" '$original'
    binary_module "$name-rebuilt" '$rebuilt'
    echo '(register "original" $original) (register "rebuilt" $rebuilt)'
    for consumer in original rebuilt; do
      cat <<WAST
(module $records
  (import "original" "make" (func \$first (result (ref \$box))))
  (import "rebuilt" "make" (func \$second (result (ref \$box))))
  (import "$consumer" "empty" (global \$empty (ref null \$box)))
  (import "$consumer" "boxes" (table \$boxes 1 (ref null \$box)))
  (import "$consumer" "id" (func \$id (param (ref null \$box)) (result (ref null \$box))))
  (func \$roundtrip (param (ref \$box)) (result i32)
    i32.const 0 local.get 0 table.set \$boxes
    i32.const 0 table.get \$boxes call \$id local.get 0 ref.eq)
  (func (export "exchange") (result i32 i32 i32)
    global.get \$empty ref.is_null
    call \$first call \$roundtrip
    call \$second call \$roundtrip))
(assert_return (invoke "exchange") (i32.const 1) (i32.const 1) (i32.const 1))
WAST
    done
  } >>"$work/check.wast"
}

open_group 1 '(type $open (sub (func)))'
open_group 2 '(rec (type $open (sub (func))) (type (func)))'
open_group 3 '(rec (type $open (sub (func))) (type (sub final $open (func))))'
open_group 4 '(rec (type $open (sub (func))) (type (array i32)))'
open_group 5 '(rec (type $open (sub (func))) (type (array (ref null $open))))'
open_group 6 '(rec (type (array (ref null $open))) (type $open (sub (func))))'

# These modules validate, but the mixed group refers to a callback in a prior group.
unsupported_callback() {
  local opcode=$1 types=$2 body=$3 status=0
  echo "(module $types (func (export \"run\") (result i32) $body))" |
    wasm-tools parse - -o "$work/$opcode.wasm"
  wasm-tools validate "$work/$opcode.wasm"
  "${engine[@]}" "$work/recover.wasm" run <"$work/$opcode.wasm" >"$work/$opcode.out" 2>"$work/$opcode.err" || status=$?
  [[ $status == 1 && ! -s $work/$opcode.out ]] || exit 1
  echo "unsupported source recovery for $opcode at instruction 1" | cmp - "$work/$opcode.err"
}

unsupported_callback array.new_default \
  '(type $prior (func)) (rec (type (func (param (ref $prior)))) (type $a (sub (array i8))))' \
  'i32.const 0 array.new_default $a array.len'
unsupported_callback struct.new \
  '(type $prior (func))
  (rec (type (array (ref null $prior))) (type $open (sub (func))))
  (type $root (sub (struct))) (type $opaque (sub final $root (struct (field (ref null $open)))))' \
  'ref.null $open struct.new $opaque ref.is_null'
