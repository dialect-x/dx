# Both host build scripts supply the binary name.
tools=$(cd -- "$(dirname -- "$0")" && pwd)
lib=$tools/../lib
work=$(mktemp -d "$lib/.dx-$host-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
if [[ $host != test-host || ${1-} != --helpers ]]; then
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  if [[ ! -f $sdk/lib/libwasmtime.a ]]; then
    echo 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' >&2
    exit 2
  fi
  # Both hosts give the isolated evaluator exactly the same engine options.
  while read -r key value; do
    [[ $key =~ ^-[A-Z]$ && $value =~ ^[a-z0-9=,-]+$ ]] || exit 1
    printf '"%s", "%s",\n' "$key" "$value"
  done < "$tools/scalar-options.txt" > "$work/scalar-options.h"
  sources=("$tools/$host.c")
  if [[ $host == build-host ]]; then
    sources+=(-DDX_INSTALLED_HOST -DDX_SCRIPT -DDX_CLOCK -DDX_PROCESS "$tools/native-command.c")
  fi
  "${CC:-cc}" -I"$work" -std=c11 -O2 -s -I"$sdk/include" "${sources[@]}" "$sdk/lib/libwasmtime.a" \
    -ldl -lm -lpthread -o "$work/$host"
fi
if [[ $host == test-host ]]; then
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir "$tools/../compiler::." --dir "$tools/../std::std" \
    "$lib/dx.wasm" --std-preopen --entry test-output.dx build </dev/null >"$work/test-output.wasm"
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir "$tools::." --dir "$tools/../std::std" \
    "$lib/dx.wasm" --std-preopen --entry test-files.dx build </dev/null >"$work/test-files.wasm"
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir "$tools/../compiler::." --dir "$tools/../std::std" \
    "$lib/dx.wasm" --std-preopen --entry test-record.dx build </dev/null >"$work/test-record.wasm"
  mv -T -- "$work/test-record.wasm" "$lib/test-record.wasm"
  mv -T -- "$work/test-files.wasm" "$lib/test-files.wasm"
  mv -T -- "$work/test-output.wasm" "$lib/test-output.wasm"
fi
if [[ $host == build-host ]]; then
  # All entry points share a single copy of the statically linked engine.
  for runner in clock-host process-host clock-process-host read-host write-host tcp-host; do
    ln -- "$work/$host" "$work/$runner"
    mv -T -- "$work/$runner" "$lib/$runner"
  done
fi
if [[ $host != test-host || ${1-} != --helpers ]]; then mv -T -- "$work/$host" "$lib/$host"; fi
