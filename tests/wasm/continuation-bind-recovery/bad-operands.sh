# Each input fails validation and recovery must still identify the precise instruction or local.
index=0
while IFS='|' read -r body message; do
  name=body-$index
  {
    echo '(module'
    cat "$fixtures/continuation-types.wat"
    echo '(type $mismatch (func (param i64) (result i32))) (type $bad (cont $mismatch))'
    echo '(func $take (param (ref $two)) (result i32) i32.const 0)'
    echo '(func $wrong (param (ref $bad)) (result i32) i32.const 0)'
    echo '(func (export "bad") (type $empty)' "$body" '))'
  } | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  printf '%s\n' "$message" | cmp - "$work/$name.err"
  index=$((index + 1))
done <<'CASES'
ref.null $two call $take|unsupported operand type at instruction 1
ref.func $digits cont.new $two call $wrong|unsupported operand type at instruction 2
(local (ref $zero)) local.get 0 resume $zero|read of uninitialized local 0
(local (ref $zero)) ref.null $zero local.set 0 i32.const 0|unsupported operand type at instruction 1
(local (ref null $zero)) ref.null $empty local.set 0 i32.const 0|unsupported operand type at instruction 1
(local (ref $one)) ref.func $digits cont.new $two local.set 0 i32.const 0|unsupported operand type at instruction 2
ref.func $digits cont.new 99|unsupported control flow at instruction 1
ref.func $digits cont.new $one|unsupported operand type at instruction 1
ref.func $digits cont.new $two resume $one|unsupported operand type at instruction 2
ref.func $digits cont.new $two resume $two|missing operand at instruction 2
ref.func $digits cont.new $two cont.bind $two $bad|unsupported operand type at instruction 2
i64.const 1 i32.const 2 ref.func $digits cont.new $two resume $two|unsupported operand type at instruction 4
CASES
