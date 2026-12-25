prepare() {
  local name=$1 after=$2
  shift 2
  wasm-tools validate "$work/$name.wasm"
  recover_source "$name" "$after" "$@"
  pending+=("$after")
}

bad_vector() {
  local name=$1 label=$2 message=$3
  reject_recovery "$name" "$label"
  printf '%s\n' "$message" | cmp - "$work/$name.err"
}

splat() {
  printf '(module (func (export "splat") (param i32) (result v128) %s %s.splat))\n' "$3" "$2" |
    wasm-tools parse - -o "$work/$1.wasm"
}

splats=()
while read -r shape scalar bits wrong; do
  name=splat-${#splats[@]}
  splats+=("$name")
  splat "$name" "$shape" "$scalar.const $bits"
  prepare "$name" "$name-1" splat
  grep -Fq "($shape/splat " "$work/$name-1.dx"
  splat "$name-wrong" "$shape" "$wrong.const 0"
  bad_vector "$name-wrong" splat 'unsupported operand type at instruction 1'
  splat "$name-missing" "$shape" ''
  bad_vector "$name-missing" splat 'missing operand at instruction 0'
done <<'ROWS'
i8x16 i32 0x123456fe i64
i16x8 i32 0x1234ff01 i64
i32x4 i32 -2147483648 f32
i64x2 i64 0xfedcba9876543210 i32
f32x4 f32 -0 f64
f32x4 f32 nan:0x412345 i32
f64x2 f64 -0 f32
f64x2 f64 -nan:0x8123456789abc i64
ROWS

for name in literal bits shuffle swizzle relaxed-swizzle; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
for name in choose swap; do
  prepare literal "$name" "$name"
  grep -Fq '(v128/literal [255 128 0 11 1 127 253 12 5 6 7 8 9 10 11 254])' "$work/$name.dx"
done
for name in shuffle swizzle relaxed-swizzle; do
  prepare "$name" "$name-1" permute
  grep -Fq "(i8x16/$name " "$work/$name-1.dx"
done
bitwise=()
while read -r name symbol; do
  bitwise+=("$name")
  prepare bits "$name" "$name"
  grep -Fq "(v128/$symbol " "$work/$name.dx"
done <<'ROWS'
not ~
and &
andnot and-not
or |
xor ^
bitselect bit-select
ROWS
prepare bits any any

compare_vector() {
  binary_module "$1"
  echo '(register "original")'
  binary_module "$2"
  echo '(register "rebuilt")'
  cat <<WAST
(module
  (import "original" "$3" (func \$a (param i32) (result v128)))
  (import "rebuilt" "$3" (func \$b (param i32) (result v128)))
  (func (export "$2") (result i32)
    i32.const 0 call \$a i32.const 0 call \$b v128.xor v128.any_true))
(assert_return (invoke "$2") (i32.const 0))
WAST
}

check_values() {
  local name suffix module
  for name in "${splats[@]}"; do compare_vector "$name" "$name-1" splat; done
  for name in "${bitwise[@]}"; do compare_vector bits "$name" "$name"; done
  for name in bits any; do
    binary_module "$name"
    echo '(assert_return (invoke "any" (i32.const 0)) (i32.const 0))'
    echo '(assert_return (invoke "any" (i32.const 1)) (i32.const 1))'
  done
  for name in choose swap; do
    for module in literal "$name"; do
      binary_module "$module"
      if [[ $name == choose ]]; then
        echo '(assert_return (invoke "choose" (i32.const 0)) (v128.const i32x4 0 0 0 0))'
      else
        echo '(assert_return (invoke "swap" (i32.const 0)) (v128.const i32x4 -1 -1 -1 -1))'
      fi
      echo "(assert_return (invoke \"$name\" (i32.const 1)) (v128.const i8x16 255 128 0 11 1 127 253 12 5 6 7 8 9 10 11 254))"
    done
  done
  for suffix in '' -1; do
    binary_module "shuffle$suffix"
    echo '(assert_return (invoke "permute" (i32.const 0)) (v128.const i8x16 31 0 1 16 17 2 15 30 11 5 22 3 4 4 5 6))'
    binary_module "swizzle$suffix"
    echo '(assert_return (invoke "permute" (i32.const 0)) (v128.const i8x16 0 0 1 0 0 2 15 0 11 5 0 3 4 4 5 6))'
    binary_module "relaxed-swizzle$suffix"
    echo '(assert_return (invoke "permute" (i32.const 0)) (v128.const i8x16 15 0 3 3 1 2 12 5 11 14 7 13 10 4 6 9))'
  done
}
