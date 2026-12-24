cp tests/wasm/data-lifetimes/{live,bulk,payload}.dx "$work/"
export_provider live copy discard read literal
{
  echo '(passive-data unused ["never copied"])'
  echo '(fn/private dead [] unit/T (data/drop unused))'
  cat "$work/live.dx"
} >"$work/pruned.dx"
if [[ $group != "$suite" ]]; then
  for entry in used copy fill; do printf '(export "%s" %s)\n' "$entry" "$entry"; done >>"$work/bulk.dx"
fi
compile_provider bulk payload.dx
if [[ $kind == --adapter ]]; then
  compile_provider live
  compile_provider pruned
else
  compile_batch live pruned
fi
if [[ $group != "$suite" ]]; then
  cmp "$work/live.wasm" "$work/pruned.wasm"
  build_driver data-lifetimes/inspect
  "${engine[@]}" --dir "$work::." "$work/inspect.wasm"
  start='(invoke $bulk "_start")'
  result=
else
  start='(invoke $bulk "main")'
  result='(i32.const 0)'
fi
build_driver data-lifetimes/check module
{
  binary_module pruned '$live'
  echo '(register "live" $live)'
  binary_module bulk '$bulk'
  echo '(register "bulk" $bulk)'
  binary_module check '$checks'
  cat <<'EOF'
(assert_return (invoke $live "copy") (i32.const 0))
(assert_return (invoke $checks "copied") (i32.const 1))
(assert_return (invoke $live "discard") (i32.const 0))
(assert_trap (invoke $live "copy") "out of bounds")
(assert_return (invoke $live "read") (i32.const 42))
(assert_return (invoke $live "literal" (i32.const 15)) (i32.const 57))
EOF
  echo "(assert_return $start $result)"
  cat <<'EOF'
(assert_return (invoke $checks "initialized") (i32.const 1))
(assert_return (invoke $bulk "used" (i32.const 0)) (i32.const 0))
(assert_trap (invoke $bulk "used" (i32.const 1)) "out of bounds")
(assert_trap (invoke $bulk "copy" (i32.const 2)) "out of bounds")
(assert_return (invoke $checks "untouched") (i32.const 1))
(assert_trap (invoke $bulk "fill" (i32.const 2)) "out of bounds")
(assert_return (invoke $checks "untouched") (i32.const 1))
EOF
  echo "(assert_trap $start \"out of bounds\")"
} >"$work/data.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/data.wast"
