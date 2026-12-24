cp tests/wasm/boolean-globals/flags.dx "$work/"
compile_provider flags
cp "$work/flags.dx" "$work/unused.dx"
echo '(global (mut unused) Flag (global/get seed))' >>"$work/unused.dx"
compile_provider unused
cmp "$work/flags.wasm" "$work/unused.wasm"
build_driver boolean-globals/check module
{
  binary_module flags 'definition $source'
  binary_module check 'definition $driver'
  for seed in 0 1 -1 42 -2147483648; do
    expected=$((seed != 0))
    cat <<EOF
(module \$host
  (global (export "shared") (mut i32) (i32.const -17))
  (global (export "seed") i32 (i32.const $seed)))
(register "host" \$host)
(module instance \$flags \$source)
(register "flags" \$flags)
(module instance \$check \$driver)
(assert_return (invoke \$flags "readShared") (i32.const 1))
(assert_return (get \$flags "copy") (i32.const $seed))
(assert_return (invoke \$flags "readCopy") (i32.const $expected))
(invoke \$flags "run")
(assert_return (get \$host "shared") (i32.const $expected))
(assert_return (invoke \$flags "readLocal") (i32.const 1))
(invoke \$flags "reset")
(assert_return (get \$flags "local") (i32.const 0))
(invoke \$check "enable")
(assert_return (invoke \$flags "readLocal") (i32.const 1))
(assert_return (invoke \$check "aliases") (i32.const 1))
(invoke \$flags "save")
(assert_return (get \$flags "local") (i32.const $expected))
(assert_return (get \$host "shared") (i32.const $seed))
EOF
  done
} >"$work/flags.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/flags.wast"
