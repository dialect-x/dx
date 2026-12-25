# Each operation must request the left operand and then the right operand exactly once.
operand_case() {
  local left=$1 right=$2 op
  shift 2
  for op in add sub mul div min max; do
    cat <<WAST
(invoke \$host "set" ($f.const $left) ($f.const $right))
(assert_return (invoke "$op") ($f.const $1))
(assert_return (get \$host "calls") (i32.const 2))
WAST
    shift
  done
}

round_case() {
  local input=$1 op
  shift
  for op in ceil floor trunc sqrt; do
    echo "(assert_return (invoke \"$op\" ($f.const $input)) ($f.const $1))"
    shift
  done
}

for width in 32 64; do
  i=i$width
  f=f$width
  {
    echo "(module (import \"host\" \"operand\" (func \$operand (param i32) (result $f)))"
    for op in add sub mul div min max; do
      cat <<WAT
  (func (export "$op") (result $i)
    i32.const 0 call \$operand i32.const 1 call \$operand
    $f.$op $i.reinterpret_$f)
WAT
    done
    echo ')'
  } | wasm-tools parse - -o "$work/ops-$width.wasm"
  check_exports "ops-$width" add sub mul div min max

  {
    echo '(module'
    for op in ceil floor trunc nearest sqrt; do
      echo "  (func (export \"$op\") (param $f) (result $f) local.get 0 $f.$op)"
    done
    echo ')'
  } | wasm-tools parse - -o "$work/round-$width.wasm"
  check_exports "round-$width" ceil floor trunc nearest sqrt

  for suffix in '' -rebuilt; do
    cat <<WAST
(module \$host
  (global \$calls (export "calls") (mut i32) (i32.const 0))
  (global \$left (mut $f) ($f.const 0))
  (global \$right (mut $f) ($f.const 0))
  (func (export "set") (param $f $f)
    local.get 0 global.set \$left
    local.get 1 global.set \$right
    i32.const 0 global.set \$calls)
  (func (export "operand") (param i32) (result $f)
    local.get 0 global.get \$calls i32.ne if unreachable end
    global.get \$calls i32.const 1 i32.add global.set \$calls
    global.get \$right global.get \$left local.get 0 select))
(register "host")
WAST
    binary_module "ops-$width$suffix"
    echo '(register "subject")'
    # Reinterpret only the returned bits so WAST can distinguish canonical and arithmetic NaNs.
    echo '(module'
    for op in add sub mul div min max; do
      echo "  (import \"subject\" \"$op\" (func \$$op (result $i)))"
    done
    for op in add sub mul div min max; do
      echo "  (func (export \"$op\") (result $f) call \$$op $f.reinterpret_$i)"
    done
    echo ')'

    # Expected results follow add, sub, mul, div, min and max.
    operand_case 7 2 9 5 14 3.5 2 7
    operand_case -0 4 4 -4 -0 -0 -0 4
    operand_case 0 -0 0 0 -0 nan:canonical -0 0
    operand_case -0 0 0 -0 -0 nan:canonical -0 0
    if [[ $width == 32 ]]; then
      operand_case 0x1p-149 2 2 -2 0x1p-148 0 0x1p-149 2
      operand_case 1 3 4 -2 3 0.3333333432674408 1 3
      operand_case 1 0x1p-24 1 0.9999999403953552 0x1p-24 0x1p24 0x1p-24 1
    else
      operand_case 0x1p-1074 2 2 -2 0x1p-1073 0 0x1p-1074 2
      operand_case 1 3 4 -2 3 0.3333333333333333 1 3
      operand_case 1 0x1p-53 1 0.9999999999999999 0x1p-53 0x1p53 0x1p-53 1
    fi
    operand_case inf -inf nan:canonical inf -inf nan:canonical -inf inf
    operand_case nan 2 nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic
    operand_case 2 nan nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic

    binary_module "round-$width$suffix"
    # Expected results follow ceil, floor, trunc and sqrt.
    round_case -inf -inf -inf -inf nan:arithmetic
    round_case -2.5 -2 -3 -2 nan:arithmetic
    round_case -0.75 -0 -1 -0 nan:arithmetic
    round_case -0 -0 -0 -0 -0
    round_case 0 0 0 0 0
    round_case 0.25 1 0 0 0.5
    if [[ $width == 32 ]]; then
      round_case 0x1.0000008p0 1 1 1 1
      round_case 1.5 2 1 1 1.2247449159622192
      round_case 2 2 2 2 1.4142135381698608
    else
      round_case 0x1.0000008p0 2 1 1 1.0000000149011612
      round_case 1.5 2 1 1 1.224744871391589
      round_case 2 2 2 2 1.4142135623730951
    fi
    round_case 4 4 4 4 2
    round_case inf inf inf inf inf
    round_case nan nan:arithmetic nan:arithmetic nan:arithmetic nan:arithmetic

    while read -r input expected; do
      echo "(assert_return (invoke \"nearest\" ($f.const $input)) ($f.const $expected))"
    done <<'CASES'
-3.5 -4
-2.5 -2
-0.5 -0
-0 -0
0.5 0
1.5 2
2.5 2
3.5 4
inf inf
-inf -inf
nan nan:arithmetic
CASES
  done >>"$work/check.wast"
done

compare_case() {
  local left=$1 right=$2 op
  shift 2
  for op in eq ne lt gt le ge; do
    echo "(assert_return (invoke \"$op\" ($f.const $left) ($f.const $right)) (i32.const $1))"
    shift
  done
}

for width in 32 64; do
  f=f$width
  {
    echo '(module'
    for op in eq ne lt gt le ge; do
      echo "  (func (export \"$op\") (param $f $f) (result i32) local.get 0 local.get 1 $f.$op)"
    done
    echo ')'
  } | wasm-tools parse - -o "$work/compare-$width.wasm"
  check_exports "compare-$width" eq ne lt gt le ge
  for suffix in '' -rebuilt; do
    binary_module "compare-$width$suffix"
    # Expected results follow eq, ne, lt, gt, le and ge.
    compare_case 4 3 0 1 0 1 0 1
    compare_case 3 4 0 1 1 0 1 0
    compare_case 4 4 1 0 0 0 1 1
    compare_case 0 -0 1 0 0 0 1 1
    compare_case -0 0 1 0 0 0 1 1
    compare_case -inf inf 0 1 1 0 1 0
    compare_case inf inf 1 0 0 0 1 1
    compare_case nan 1 0 1 0 0 0 0
    compare_case 1 nan 0 1 0 0 0 0
    compare_case nan nan 0 1 0 0 0 0
    # Half an f32 unit in the last place rounds to the even significand.
    if [[ $width == 32 ]]; then
      compare_case 1 0x1.000001p0 1 0 0 0 1 1
    else
      compare_case 1 0x1.000001p0 0 1 1 0 1 0
    fi
  done >>"$work/check.wast"
done
