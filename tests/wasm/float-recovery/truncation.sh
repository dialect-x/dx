truncation_case() {
  # The host records the count and packs each mark into a 32-bit slot in call order.
  local input=$1 expected=$2 trap=${3-} count=2 marks=0x0000000100000002
  cat <<WAST
(assert_return (invoke "$label-sat" ($f.const $input)) ($i.const $expected))
(invoke \$truncation-host "reset")
WAST
  if [[ -n $trap ]]; then
    cat <<WAST
(assert_trap (invoke "$label" ($f.const $input)) "$trap")
(assert_trap (invoke "$label-drop" ($f.const $input)) "$trap")
WAST
    count=1
    marks=1
  else
    cat <<WAST
(assert_return (invoke "$label" ($f.const $input)) ($i.const $expected))
(assert_return (invoke "$label-drop" ($f.const $input)))
WAST
  fi
  echo "(assert_return (invoke \$truncation-host \"marks\") (i32.const $count) (i64.const $marks))"
}

truncation_boundaries() {
  local overflow='integer overflow'
  # These literals give the actual operands after rounding to the source width.
  # Each group lists lower - 1, lower - 0.75, lower - 2 * step, lower, upper - step, upper - 0.5 and upper in order.
  # The step is the difference between the upper limit and its predecessor at the source width.
  case "$f:$label" in
    f32:i32s)
      truncation_case -0x1p31 -2147483648
      truncation_case -0x1p31 -2147483648
      truncation_case -0x1.000002p31 -2147483648 "$overflow"
      truncation_case -0x1p31 -2147483648
      truncation_case 0x1.fffffep30 2147483520
      truncation_case 0x1p31 2147483647 "$overflow"
      truncation_case 0x1p31 2147483647 "$overflow"
      ;;
    f32:i32u)
      truncation_case -1 0 "$overflow"
      truncation_case -0.75 0
      truncation_case -0x1p9 0 "$overflow"
      truncation_case 0 0
      truncation_case 0x1.fffffep31 -256
      truncation_case 0x1p32 -1 "$overflow"
      truncation_case 0x1p32 -1 "$overflow"
      ;;
    f32:i64s)
      truncation_case -0x1p63 -9223372036854775808
      truncation_case -0x1p63 -9223372036854775808
      truncation_case -0x1.000002p63 -9223372036854775808 "$overflow"
      truncation_case -0x1p63 -9223372036854775808
      truncation_case 0x1.fffffep62 9223371487098961920
      truncation_case 0x1p63 9223372036854775807 "$overflow"
      truncation_case 0x1p63 9223372036854775807 "$overflow"
      ;;
    f32:i64u)
      truncation_case -1 0 "$overflow"
      truncation_case -0.75 0
      truncation_case -0x1p41 0 "$overflow"
      truncation_case 0 0
      truncation_case 0x1.fffffep63 -1099511627776
      truncation_case 0x1p64 -1 "$overflow"
      truncation_case 0x1p64 -1 "$overflow"
      ;;
    f64:i32s)
      truncation_case -0x1.00000002p31 -2147483648 "$overflow"
      truncation_case -0x1.000000018p31 -2147483648
      truncation_case -0x1.0000000000001p31 -2147483648
      truncation_case -0x1p31 -2147483648
      truncation_case 0x1.fffffffffffffp30 2147483647
      truncation_case 0x1.fffffffep30 2147483647
      truncation_case 0x1p31 2147483647 "$overflow"
      ;;
    f64:i32u)
      truncation_case -1 0 "$overflow"
      truncation_case -0.75 0
      truncation_case -0x1p-20 0
      truncation_case 0 0
      truncation_case 0x1.fffffffffffffp31 -1
      truncation_case 0x1.ffffffffp31 -1
      truncation_case 0x1p32 -1 "$overflow"
      ;;
    f64:i64s)
      truncation_case -0x1p63 -9223372036854775808
      truncation_case -0x1p63 -9223372036854775808
      truncation_case -0x1.0000000000001p63 -9223372036854775808 "$overflow"
      truncation_case -0x1p63 -9223372036854775808
      truncation_case 0x1.fffffffffffffp62 9223372036854774784
      truncation_case 0x1p63 9223372036854775807 "$overflow"
      truncation_case 0x1p63 9223372036854775807 "$overflow"
      ;;
    f64:i64u)
      truncation_case -1 0 "$overflow"
      truncation_case -0.75 0
      truncation_case -0x1p12 0 "$overflow"
      truncation_case 0 0
      truncation_case 0x1.fffffffffffffp63 -2048
      truncation_case 0x1p64 -1 "$overflow"
      truncation_case 0x1p64 -1 "$overflow"
      ;;
  esac
}

truncation_fixture() {
  local f=f$1 name=truncation-$1 i mode label op suffix minimum maximum
  local -a names=()
  for i in i32 i64; do
    for mode in s u; do
      label=$i$mode
      names+=("$label" "$label-sat" "$label-drop")
    done
  done
  {
    echo '(module (import "host" "mark" (func $mark (param i32)))'
    for i in i32 i64; do
      for mode in s u; do
        label=$i$mode
        op=$i.trunc_${f}_$mode
        cat <<WAT
  (func (export "$label") (param $f) (result $i) local.get 0 $op)
  (func (export "$label-sat") (param $f) (result $i) local.get 0 $i.trunc_sat_${f}_$mode)
  (func (export "$label-drop") (param $f)
    i32.const 1 call \$mark local.get 0 $op drop i32.const 2 call \$mark)
WAT
      done
    done
    echo ')'
  } | wasm-tools parse - -o "$work/$name.wasm"
  check_exports "$name" "${names[@]}"

  for suffix in '' -rebuilt; do
    cat <<'WAST'
(module $truncation-host
  (global $count (mut i32) (i32.const 0))
  (global $marks (mut i64) (i64.const 0))
  (func (export "reset")
    i32.const 0 global.set $count
    i64.const 0 global.set $marks)
  (func (export "mark") (param i32)
    global.get $count i32.const 1 i32.add global.set $count
    global.get $marks i64.const 32 i64.shl local.get 0 i64.extend_i32_u i64.or global.set $marks)
  (func (export "marks") (result i32 i64) global.get $count global.get $marks))
(register "host")
WAST
    binary_module "$name$suffix"
    for i in i32 i64; do
      for mode in s u; do
        label=$i$mode
        truncation_case -0 0
        truncation_case 0.75 0
        truncation_case -0.75 0
        truncation_case 2.9 2
        if [[ $mode == u ]]; then
          truncation_case -2.9 0 'integer overflow'
          minimum=0
          maximum=-1
        else
          truncation_case -2.9 -2
          if [[ $i == i32 ]]; then
            minimum=-2147483648
            maximum=2147483647
          else
            minimum=-9223372036854775808
            maximum=9223372036854775807
          fi
        fi
        truncation_boundaries
        truncation_case inf "$maximum" 'integer overflow'
        truncation_case -inf "$minimum" 'integer overflow'
        truncation_case nan 0 'invalid conversion to integer'
      done
    done
  done >>"$work/check.wast"
}

truncation_fixture 32
truncation_fixture 64
