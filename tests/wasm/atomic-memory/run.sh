for driver_name in check full packed; do build_driver "atomic-memory/$driver_name"; done

run_atomic_width() {
  local width=$1 base=$work
  local work=$base/$width
  mkdir -p "$work/shared"
  "${engine[@]}" --dir "$work::." "$base/check.wasm" "$width" "$group"
  if [[ $kind == --adapter ]]; then
    cp "$base/adapter.wasm" "$work/"
    compile_provider provider
    compile_provider client "shared/cells-$width.dx"
  else
    compile_batch provider client
  fi
  {
    binary_module provider '$provider'
    echo '(register "env" $provider)'
    binary_module client 'definition $source'
    echo '(module instance $writer $source) (module instance $reader $source)'
    source tests/wasm/atomic-memory/wait.sh
    "${engine[@]}" "$base/full.wasm" "$width"
    "${engine[@]}" "$base/packed.wasm" "$width"
    echo "(module (memory (export \"heap\") $width 1 2)) (register \"env\")"
    echo '(assert_unlinkable'
    binary_module client
    echo '"incompatible import type for `env::heap`")'
  } >"$work/atomic.wast"
  # Use explicit bounds checks so shared-memory faults produce ordinary Wasm traps.
  wasmtime wast -O signals-based-traps=n -W threads=y,memory64=y,gc=y,function-references=y,tail-call=y "$work/atomic.wast"
}

run_atomic_width i32
run_atomic_width i64
