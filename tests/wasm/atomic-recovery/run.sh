source "$work/recovery.sh"
build_checker input.dx encoding.dx

generate() {
  "${engine[@]}" "$work/check.wasm" "$@"
}

generate encoding

for bits in 32 64; do
  generate input "i$bits" | wasm-tools parse - -o "$work/atomic$bits.wasm"
done

overflow() {
  wasm-tools parse - -o "$work/$1.wasm" <<WAT
(module (memory (export "heap") i64 1 1 shared)
  (func (export "update") (result i32)
    i64.const 1 i32.const 7 i32.atomic.rmw8.add_u offset=$2))
WAT
}
overflow large 4294967296
overflow max 18446744073709551615

for name in atomic32 atomic64 large max; do
  "${validate_recovery[@]}" "$work/$name.wasm"
  recover_source "$name" "$name-1"
done
compile_recovered atomic32-1 atomic64-1 large-1 max-1

# Compare the entire page, including bytes outside the usual 24-byte snapshot.
zero_page() {
  local address=$1 memory=$2 limits=$3
  cat <<WAST
(module
  (import "env" "$memory" (memory $address $limits))
  (func (export "zero") (result i32) (local \$p $address)
    loop \$again
      local.get \$p i64.load i64.const 0 i64.ne
      if i32.const 0 return end
      local.get \$p $address.const 8 $address.add local.tee \$p
      $address.const 65536 $address.lt_u br_if \$again
    end i32.const 1))
(assert_return (invoke "zero") (i32.const 1))
WAST
}

# An ordinary load or store could return the right value in a single thread.
instructions() {
  wasm-tools print "$work/$1.wasm" |
    grep -Eo '((i32|i64|memory)\.)?atomic\.[[:alnum:]_.]+' | LC_ALL=C sort
}

matrix() {
  local address=$1 name=$2
  cat <<WAST
(module \$env
  (memory (export "other") 1)
  (memory \$heap (export "heap") $address 1 1 shared)
  (func (export "seed")
    $address.const 8 i32.const 37 i32.store8 \$heap)
  (func (export "read") (result i32)
    $address.const 8 i32.load8_u \$heap)
  (func (export "init") (param i32 $address)
    $address.const 0 i32.const 85 $address.const 24 memory.fill \$heap
    $address.const 8 local.get 0 local.get 1 memory.fill \$heap)
  (func (export "snapshot") (result i64 i64 i64)
    $address.const 0 i64.load \$heap
    $address.const 8 i64.load \$heap
    $address.const 16 i64.load \$heap))
(register "env" \$env)
WAST
  binary_module "$name" '$test'
  cat <<'WAST'
(invoke $env "seed")
(assert_return (invoke $test "before") (i32.const 37))
(assert_return (invoke $env "read") (i32.const 42))
(assert_return (invoke $test "notify") (i32.const 0))
(assert_return (invoke $test "wait32" (i32.const 0)) (i32.const 1))
(assert_return (invoke $test "wait32" (i32.const 42)) (i32.const 2))
(assert_return (invoke $test "wait64" (i64.const 0)) (i32.const 1))
(assert_return (invoke $test "wait64" (i64.const 42)) (i32.const 2))
WAST
  zero_page i32 other 1
  cat "$work/$address.checks"
  zero_page i32 other 1
}

run_wast() {
  wasmtime wast -O signals-based-traps=n -W threads=y,memory64=y,multi-memory=y "$1"
}

for bits in 32 64; do
  name=atomic$bits
  grep -Fq '(atomic/fence)' "$work/$name-1.dx"
  generate checks "i$bits" >"$work/i$bits.checks"
  for suffix in '' -1; do
    instructions "$name$suffix" >"$work/$name$suffix.ops"
    matrix "i$bits" "$name$suffix" >"$work/$name$suffix.wast"
    run_wast "$work/$name$suffix.wast"
  done
  # Seven fields times nine operations, two fenced accesses, the fence and three wait or notify instructions.
  test "$(wc -l <"$work/$name.ops")" -eq 69
  cmp "$work/$name.ops" "$work/$name-1.ops"
done

for name in large max; do
  for suffix in '' -1; do
    {
      binary_module "$name$suffix"
      echo '(register "env")'
      echo '(assert_trap (invoke "update") "out of bounds memory access")'
      zero_page i64 heap '1 1 shared'
    } >"$work/$name$suffix.wast"
    run_wast "$work/$name$suffix.wast"
  done
done

invalid() {
  local name=$1 body=$2 message=$3
  printf '(module (memory 1 1 shared) (func (export "bad") (result i32) %s))\n' "$body" |
    wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  printf '%s\n' "$message" | cmp - "$work/$name.err"
}
alignment='unsupported memory index, type, or access immediate'
invalid under 'i32.const 0 i32.atomic.load align=2' "$alignment"
invalid over 'i32.const 0 i32.atomic.load8_u align=2' "$alignment"
invalid address 'i64.const 0 i32.atomic.load' 'unsupported operand type at instruction 1'
invalid missing 'i32.const 0 i32.atomic.rmw.add' 'missing operand at instruction 1'
invalid exchange 'i32.const 0 i32.const 1 i64.const 0 i32.atomic.rmw.cmpxchg' 'unsupported operand type at instruction 3'
invalid wait 'i32.const 0 i32.const 0 i32.const 0 memory.atomic.wait32' 'unsupported operand type at instruction 3'
