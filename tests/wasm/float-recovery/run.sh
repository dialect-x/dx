source "$work/recovery.sh"
build_checker

check_exports() {
  local name=$1 module
  shift
  recover_module "$name" "$name-rebuilt"
  for module in "$name" "$name-rebuilt"; do
    "${engine[@]}" --dir "$work::." "$work/check.wasm" "$module.wasm" "$@"
  done
}

for width in 32 64; do
  if [[ $width == 32 ]]; then
    payload=-8388607
    zero=0x80000000
    nan=0x7f800042
    negative=0xff800042
  else
    payload=-4503599627370495
    zero=0x8000000000000000
    nan=0x7ff0000000000042
    negative=0xfff0000000000042
  fi
  i=i$width
  f=f$width
  last=$((65536 - width / 8))

  wasm-tools parse - -o "$work/locals-$width.wasm" <<WAT
(module
  (func (export "move") (param i32) (result $i $i) (local $f)
    $i.const $payload $f.reinterpret_$i local.tee 1
    local.get 0 if $f.const -0 local.set 1 end
    $i.reinterpret_$f local.get 1 $i.reinterpret_$f))
WAT
  check_exports "locals-$width" move

  wasm-tools parse - -o "$work/store-$width.wasm" <<WAT
(module
  (import "env" "data" (memory 1))
  (func (export "save") (param i32 $i)
    local.get 0 local.get 1 $f.reinterpret_$i $f.store offset=5 align=2)
  (func (export "read") (param i32) (result $i)
    local.get 0 $f.load offset=3 align=1 $i.reinterpret_$f)
  (func (export "snapshot") (param i32) (result $i)
    local.get 0 $f.load offset=5
    local.get 0 $f.const 0 $f.store offset=5
    $i.reinterpret_$f))
WAT
  check_exports "store-$width" save read snapshot

  wasm-tools parse - -o "$work/pick-$width.wasm" <<WAT
(module
  (func \$copy (param $f) (result $f) local.get 0)
  (func (export "bits") (param i32) (result $i) (local \$x $f)
    local.get 0 if
      $f.const -nan:0x1 call \$copy local.set \$x
    end
    local.get \$x call \$copy $i.reinterpret_$f)
  (func (export "pick") (param $f $f i32) (result $f)
    local.get 0 local.get 1 local.get 2 select (result $f)))
WAT
  check_exports "pick-$width" bits pick

  wasm-tools parse - -o "$work/sign-$width.wasm" <<WAT
(module
  (func (export "absolute") (result $i) $f.const -nan:0x42 $f.abs ${i}.reinterpret_$f)
  (func (export "negative") (result $i) $f.const 0 $f.neg ${i}.reinterpret_$f)
  (func (export "copy") (result $i) $f.const nan:0x42 $f.const -0 $f.copysign ${i}.reinterpret_$f))
WAT
  check_exports "sign-$width" absolute negative copy

  grep -Eq "memory/load-$f [^ ]+ :offset 3 :align 1 " "$work/store-$width-rebuilt.dx"
  grep -Eq "memory/store-$f [^ ]+ :offset 5 :align 2 " "$work/store-$width-rebuilt.dx"

  for suffix in '' -rebuilt; do
    binary_module "locals-$width$suffix"
    cat <<WAST
(assert_return (invoke "move" (i32.const 0)) ($i.const $payload) ($i.const $payload))
(assert_return (invoke "move" (i32.const 1)) ($i.const $payload) ($i.const $zero))
(module \$host
  (memory (export "data") 1)
  (func (export "raw") (result $i) i32.const 5 $i.load))
(register "env")
WAST
    binary_module "store-$width$suffix"
    for bits in "$zero" "$payload"; do
      cat <<WAST
(invoke "save" (i32.const 0) ($i.const $bits))
(assert_return (invoke \$host "raw") ($i.const $bits))
(assert_return (invoke "read" (i32.const 2)) ($i.const $bits))
(assert_return (invoke "snapshot" (i32.const 0)) ($i.const $bits))
(assert_return (invoke "read" (i32.const 2)) ($i.const 0))
(invoke "save" (i32.const $((last - 5))) ($i.const $bits))
(assert_trap (invoke "save" (i32.const $((last - 4))) ($i.const 0)) "out of bounds memory access")
(assert_return (invoke "read" (i32.const $((last - 3)))) ($i.const $bits))
(assert_trap (invoke "read" (i32.const $((last - 2)))) "out of bounds memory access")
WAST
    done
    binary_module "pick-$width$suffix"
    cat <<WAST
(assert_return (invoke "bits" (i32.const 0)) ($i.const 0))
(assert_return (invoke "bits" (i32.const 1)) ($i.const $payload))
(assert_return (invoke "pick" ($f.const -0) ($f.const 1.5) (i32.const 1)) ($f.const -0))
(assert_return (invoke "pick" ($f.const -0) ($f.const 1.5) (i32.const 0)) ($f.const 1.5))
WAST
    binary_module "sign-$width$suffix"
    cat <<WAST
(assert_return (invoke "absolute") ($i.const $nan))
(assert_return (invoke "negative") ($i.const $zero))
(assert_return (invoke "copy") ($i.const $negative))
WAST
  done >>"$work/check.wast"
done

wasm-tools parse "$fixtures/cross.wat" -o "$work/cross.wasm"
wasm-tools parse "$fixtures/pairs.wat" -o "$work/pairs.wasm"
check_exports cross copy
check_exports pairs read tail mixed bits pick
for suffix in '' -rebuilt; do
  binary_module "cross$suffix"
  cat <<'WAST'
(assert_return (invoke "copy" (i64.const 0) (i64.const 0xfff0000000000001)) (i64.const 0xfff0000000000001))
(assert_trap (invoke "copy" (i64.const 4294967296) (i64.const 0)) "out of bounds memory access")
(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "sample") (result f32 f64)
    (global.set $calls (i32.add (global.get $calls) (i32.const 1)))
    f32.const -0 f64.const 0x1.0000000001p+0))
(register "env")
WAST
  binary_module "pairs$suffix"
  cat <<'WAST'
(assert_return (invoke "read") (f32.const -0) (f64.const 0x1.0000000001p+0))
(assert_return (get $host "calls") (i32.const 1))
(assert_return (invoke "tail") (f32.const -0) (f64.const 0x1.0000000001p+0))
(assert_return (get $host "calls") (i32.const 2))
(assert_return (invoke "mixed") (f64.const -0) (i32.const 42))
(assert_return (invoke "bits") (i64.const 0xfff0000000000042) (f32.const -0))
(assert_return (invoke "pick" (i32.const 1)) (f64.const 1.25) (f32.const -0))
(assert_return (invoke "pick" (i32.const 0)) (f64.const -0) (f32.const 3.5))
WAST
done >>"$work/check.wast"

source "$fixtures/literals.sh"
source "$fixtures/arithmetic.sh"
source "$fixtures/globals.sh"
source "$fixtures/conversions.sh"
source "$fixtures/truncation.sh"
source "$fixtures/integer.sh"
wasmtime wast -W multi-memory=y,memory64=y,tail-call=y "$work/check.wast"
