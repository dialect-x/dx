# Exercise the emitted handlers across separately linked modules.
rethrow=tests/wasm/exceptions/rethrow
cp -R "$rethrow"/{lib,signals,*.dx} "$work/"
compile_fixture fallback-case.dx lib/fallback.dx >"$work/fallback-case.wasm"
compile_fixture capture.dx >"$work/capture.wasm"
compile_fixture pattern.dx std/*.dx >"$work/pattern.wasm"
compile_fixture tagged.dx signals/events.dx >"$work/tagged.wasm"
compile_fixture replay.dx >"$work/replay.wasm"
# Rethrows must use the captured reference even if a new tag payload would look identical.
for fixture in capture pattern tagged; do
  wasm-tools print "$work/$fixture.wasm" >"$work/$fixture.wat"
  grep -wq throw_ref "$work/$fixture.wat"
done
{
  cat "$rethrow/host.wast"
  binary_module fallback-case
  echo '(register "fallback")'
  echo '(assert_trap (invoke "run" (i32.const 2)) "unreachable")'
  binary_module capture
  echo '(register "capture")'
  cat "$rethrow/closure.wast"
  binary_module pattern
  echo '(register "pattern")'
  cat "$rethrow/signal.wast"
  binary_module tagged
  echo '(register "tagged")'
  binary_module replay
  for action in defaults closures signals patterns; do
    echo "(assert_return (invoke \"$action\") (i32.const 1))"
  done
} >"$work/replay.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/replay.wast"
