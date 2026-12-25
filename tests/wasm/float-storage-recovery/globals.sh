sed -n '/^(module$/,/^)/{ p; /^)/q; }' tests/fixtures/wasm-spec/global.wast | wasm-tools parse - -o "$work/globals.wasm"
names=(get-3 get-4 get-7 get-8 set-7 set-8)
recover_module globals globals-rebuilt "${names[@]}"
"${engine[@]}" --dir "$work::." "$work/check.wasm" globals-rebuilt.wasm "${names[@]}"
for module in globals globals-rebuilt; do
  cat <<'WAST'
(module
  (global (export "global_i32") i32 (i32.const 0))
  (global (export "global_i64") i64 (i64.const 0)))
(register "spectest")
WAST
  binary_module "$module"
  cat <<'WAST'
(assert_return (invoke "get-3") (f32.const -3))
(assert_return (invoke "get-4") (f64.const -4))
(assert_return (invoke "get-7") (f32.const -13))
(assert_return (invoke "get-8") (f64.const -14))
(invoke "set-7" (f32.const -0))
(invoke "set-8" (f64.const 0.125))
(assert_return (invoke "get-7") (f32.const -0))
(assert_return (invoke "get-8") (f64.const 0.125))
WAST
done >>"$work/check.wast"

for width in 32 64; do
  i=i$width
  f=f$width
  if [[ $width == 32 ]]; then
    zero=0x80000000
    payload=0xff800042
  else
    zero=0x8000000000000000
    payload=0xfff0000000000042
  fi

  wasm-tools parse - -o "$work/snapshot-$width.wasm" <<WAT
(module
  (import "host" "cell" (global \$cell (mut $f)))
  (import "host" "change" (func \$change))
  (func (export "change") $f.const -nan:0x42 global.set \$cell)
  (func (export "snapshot") (result $i)
    global.get \$cell call \$change $i.reinterpret_$f)
  (func (export "current") (result $i) global.get \$cell $i.reinterpret_$f))
WAT
  check_exports "snapshot-$width" change snapshot current

  wasm-tools parse - -o "$work/chain-$width.wasm" <<WAT
(module
  (import "host" "seed" (global \$seed $f))
  (global \$unused $f ($f.const 7))
  (global \$literal $f ($f.const -nan:0x42))
  (global \$copy $f (global.get \$literal))
  (global \$cell (export "cell") (mut $f) (global.get \$copy))
  (global \$first $f (global.get \$seed))
  (global \$second $f (global.get \$first))
  (func (export "local-bits") (result $i) global.get \$cell $i.reinterpret_$f)
  (func (export "host-bits") (result $i) global.get \$second $i.reinterpret_$f))
WAT
  recover_module "chain-$width" "chain-$width-rebuilt" cell local-bits host-bits

  source_file="$work/chain-$width-rebuilt.dx"
  grep -Fq "(global copy $f/T (global/get literal))" "$source_file"
  grep -Fq "(global second $f/T (global/get first))" "$source_file"
  if grep -wq unused "$source_file"; then
    echo "Recovered the unused $f global" >&2
    exit 1
  fi

  for suffix in '' -rebuilt; do
    # Install the subject's change function after instantiation so the host can call back into it.
    cat <<WAST
(module \$host
  (global (export "cell") (mut $f) ($f.const -0))
  (table (export "callbacks") 1 funcref)
  (type \$callback (func))
  (func (export "change") i32.const 0 call_indirect (type \$callback)))
(register "host")
WAST
    binary_module "snapshot-$width$suffix" '$subject'
    cat <<WAST
(register "subject" \$subject)
(module
  (import "host" "callbacks" (table 1 funcref))
  (import "subject" "change" (func \$change))
  (elem (i32.const 0) \$change))
(assert_return (invoke \$subject "snapshot") ($i.const $zero))
(assert_return (invoke \$subject "current") ($i.const $payload))

(module (global (export "seed") $f ($f.const -0)))
(register "host")
WAST
    binary_module "chain-$width$suffix" '$chain'
    cat <<WAST
(register "chain" \$chain)
(module
  (import "chain" "cell" (global \$cell (mut $f)))
  (func (export "clear") $f.const 0 global.set \$cell))
(assert_return (invoke \$chain "local-bits") ($i.const $payload))
(assert_return (invoke \$chain "host-bits") ($i.const $zero))
(invoke "clear")
(assert_return (invoke \$chain "local-bits") ($i.const 0))
WAST
  done >>"$work/check.wast"
done
