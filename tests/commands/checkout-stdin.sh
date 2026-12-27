#!/usr/bin/env bash
# Starts with only the compiler seed and checks portable test helper reuse across invocations.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
verified_test_checkout || exit 0
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/test cache"
# The isolated scalar evaluator starts Wasmtime with only PATH in the environment.
printf '#!/usr/bin/env bash\nRUNTIME=%q\nTRACE=%q\n' "$(type -P wasmtime)" "$work/builds" >bin/wasmtime
cat >>bin/wasmtime <<'EOF'
case " $* " in
  *" --entry test-wrapper.dx build-inputs "*) echo wrapper >>"$TRACE" ;;
  *" --entry test-output.dx build-inputs "*) echo output >>"$TRACE" ;;
esac
exec "$RUNTIME" "$@"
EOF
chmod +x bin/wasmtime
if [[ $OSTYPE == darwin* ]]; then
  # Both helpers must publish their proofs even when cp cannot stat a descriptor.
  {
    echo '#!/bin/bash'
    echo 'for arg; do [[ $arg != /dev/fd/* ]] || exit 92; done'
    printf 'exec %q "$@"\n' "$(type -P cp)"
  } >bin/cp
  chmod +x bin/cp
fi
export PATH="$work/bin:$PATH"
suite='(test "cold" (= (compile (+ 1 1)) 2))'
check() {
  printf '%s' "$suite" | invoke 0 "ok <stdin> · cold
1 $1, 0 failed, 0 file errors
" test -
  [[ ! -s err ]] || exit 1
}
reporter=compiler/test-output.dx
touch -t 200001010000 "$reporter"
check passed
# The two helpers may start in either order and each must build once.
LC_ALL=C sort builds > sorted-builds
printf 'output\nwrapper\n' | cmp - sorted-builds
: >builds
check passed
[[ ! -s builds ]] || exit 1

# Pin the compiler before changing the reporter because the checkout compiler imports it too.
export DX_COMPILER=$compiler
check passed
: >builds
# A same-size edit with restored timestamps changes the report without rebuilding the wrapper.
sed 's/ passed, / PASSED, /' "$repo/$reporter" >"$reporter"
touch -t 200001010000 "$reporter"
check PASSED
printf 'output\n' | cmp - builds
cp "$repo/$reporter" "$reporter"
check passed
printf 'output\noutput\n' | cmp - builds

printf '%s' '(test "saved" false)' >example.test.dx
printf '%s' "$suite" | invoke 0 $'ok example.test.dx · cold\n1 passed, 0 failed, 0 file errors\n' \
  test --compiler "$compiler" --stdin-file example.test.dx
printf '%s' '(test "saved" false)' | cmp - example.test.dx
[[ ! -s err && ! -e lib/test-host && ! -e lib/test-output.wasm && ! -e lib/test-wrapper.wasm ]] || exit 1
