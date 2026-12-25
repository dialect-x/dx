mem_reject() {
  local name=$1 limits=$2 body=$3 message=$4
  printf '(module (memory %s) (func (export "bad") %s))\n' "$limits" "$body" |
    wasm-tools parse >"$work/$name.wasm"
  reject_recovery "$name" bad
  printf '%s\n' "$message" | cmp - "$work/$name.err"
}

prepare_memory() {
  local address limits name op index width lane offset
  local seed='v128.const i32x4 0xfedcba98 0x12345678 0x87654321 0x10203040'
  local alignment='unsupported memory index, type, or access immediate'

  for address in i32 i64; do
    limits=1
    if [[ $address == i64 ]]; then limits='i64 1'; fi
    name=mem-$address
    {
      cat <<WAT
(module
  (import "env" "dest" (memory \$dest 1))
  (import "env" "src" (memory \$src $limits))
  (func (export "copy") (result i32)
WAT
      index=0
      for op in load load8x8_s load8x8_u load16x4_s load16x4_u load32x2_s load32x2_u \
        load8_splat load16_splat load32_splat load64_splat load32_zero load64_zero; do
        echo "    i32.const $((16 * index)) $address.const 2 v128.$op \$src offset=3 align=1 v128.store \$dest"
        index=$((index + 1))
      done
      index=0
      for width in 8 16 32 64; do
        lane=$((128 / width - 1))
        cat <<WAT
    i32.const $((256 + index * 16)) $address.const 1 $seed
    v128.load${width}_lane \$src offset=4 align=1 $lane v128.store \$dest
    $address.const $((64 + index * 16)) $seed v128.store${width}_lane \$src offset=3 align=1 $lane
WAT
        index=$((index + 1))
      done
      echo '    i32.const 1))'
    } | wasm-tools parse >"$work/$name.wasm"
    "${validate_recovery[@]}" "$work/$name.wasm"
    recover_source "$name" "$name-rebuilt" copy
    grep -Fq '(memory/load8-lane ' "$work/$name-rebuilt.dx"
    pending+=("$name-rebuilt")

    mem_reject "$name-align-lane" "$limits" "$address.const 0 $seed v128.load8_lane align=2 0 drop" "$alignment"
    mem_reject "$name-align-widen" "$limits" "$address.const 0 v128.load8x8_s align=16 drop" "$alignment"
    mem_reject "$name-invalid" "$limits" "$address.const 0 i32.const 0 v128.load32_lane 1 drop" \
      'unsupported operand type at instruction 2'
    mem_reject "$name-missing" "$limits" "$address.const 0 v128.store64_lane 0" \
      'missing operand at instruction 1'
  done

  for offset in 65533 4294967296 18446744073709551615; do
    name=mem-offset-$offset
    wasm-tools parse >"$work/$name.wasm" <<WAT
(module
  (import "env" "heap" (memory i64 1))
  (func (export "save")
    i64.const 0 v128.const i32x4 1 2 3 4
    v128.store32_lane offset=$offset align=1 2))
WAT
    "${validate_recovery[@]}" "$work/$name.wasm"
    recover_source "$name" "$name-rebuilt" save
    pending+=("$name-rebuilt")
  done
}

# Gives each subject a fresh source and destination and exposes both snapshots.
mem_copy_checks() {
  local address=$1 name=$2 limits=1 extend=
  if [[ $address == i64 ]]; then
    limits='i64 1'
    extend='i64.extend_i32_u'
  fi
  cat <<WAST
(module \$mem
  (memory \$dest (export "dest") 1)
  (memory \$src (export "src") $limits)
  (data (memory \$src) ($address.const 5) "\80\ff\55\81\0b\00\01\fe\08\09\0a\0b\0c\0d\0e\0f")
  (data (memory \$src) ($address.const 64)
    "****************" "****************" "****************" "****************")
  (func (export "source") (param i32) (result v128)
    local.get 0 $extend v128.load \$src)
  (func (export "destination") (param i32) (result v128)
    local.get 0 v128.load \$dest))
(register "env" \$mem)
WAST
  binary_module "$name" '$subject'
  echo '(assert_return (invoke $subject "copy") (i32.const 1))'
  cat "$fixtures/mem-snapshots.wast"
}

# Checks every byte of the page after a trapping lane store.
mem_trap_checks() {
  cat <<'WAST'
(module $mem
  (memory (export "heap") i64 1)
  (func (export "zero") (result i32) (local $at i64)
    loop $again
      local.get $at i64.load i64.const 0 i64.ne
      if i32.const 0 return end
      local.get $at i64.const 8 i64.add local.tee $at
      i64.const 65536 i64.lt_u br_if $again
    end i32.const 1))
(register "env" $mem)
WAST
  binary_module "$1" '$subject'
  cat <<'WAST'
(assert_trap (invoke $subject "save") "out of bounds memory access")
(assert_return (invoke $mem "zero") (i32.const 1))
WAST
}

check_memory() {
  local address name offset suffix
  local -a scripts=()

  for address in i32 i64; do
    for suffix in '' -rebuilt; do
      name=mem-$address$suffix
      mem_copy_checks "$address" "$name" >"$work/$name.wast"
      scripts+=("$work/$name.wast")
    done
  done
  for offset in 65533 4294967296 18446744073709551615; do
    for suffix in '' -rebuilt; do
      name=mem-offset-$offset$suffix
      mem_trap_checks "$name" >"$work/$name.wast"
      scripts+=("$work/$name.wast")
    done
  done
  wasmtime wast -O signals-based-traps=n -W memory64=y,multi-memory=y "${scripts[@]}"
}
