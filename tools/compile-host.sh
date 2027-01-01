# Both host build scripts supply the binary name.
tools=$(cd -- "$(dirname -- "$0")" && pwd)
lib=$tools/../lib
if [[ $host == script-host ]]; then
  lib=$lib/${OSTYPE%%[-0-9]*}-arm64
  [[ ! -L $lib ]] || exit 1
  mkdir -p "$lib"
fi
work=$(mktemp -d "$lib/.dx-$host-XXXXXXXX")
displays=
cleanup_build() {
  if [[ -n $displays ]]; then wait "$displays" || :; fi
  rm -rf -- "$work"
}
trap cleanup_build EXIT
if [[ $host == test-host && -n ${before-} ]]; then
  # Compile the display modules while the native engine links.
  build_displays &
  displays=$!
fi
if [[ $host != test-host || ${1-} != --helpers ]]; then
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  if [[ ! -f $sdk/lib/libwasmtime.a ]]; then
    echo 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' >&2
    exit 2
  fi
  if [[ $host == script-host ]]; then
    sources=(-DDX_SCRIPT_ONLY)
  else
    # Both compiler hosts give the isolated evaluator exactly the same engine options.
    while read -r key value; do
      [[ $key =~ ^-[A-Z]$ && $value =~ ^[a-z0-9=,-]+$ ]] || exit 1
      printf '"%s", "%s",\n' "$key" "$value"
    done < "$tools/scalar-options.txt" > "$work/scalar-options.h"
    sources=("$tools/$host.c")
  fi
  if [[ $host != test-host ]]; then
    sources+=(-DDX_INSTALLED_HOST -DDX_SCRIPT -DDX_CLOCK -DDX_PROCESS "$tools/native-command.c")
  fi
  if [[ $OSTYPE == darwin* ]]; then flags=(-Wl,-dead_strip,-x,-S)
  else flags=(-std=c11 -s -ldl -lm -lpthread)
  fi
  "${CC:-cc}" -I"$work" -O2 -I"$sdk/include" "${sources[@]}" "$sdk/lib/libwasmtime.a" \
    "${flags[@]}" -o "$work/$host"
fi
if [[ $host == test-host && ${1-} != --bundled ]]; then
  build_helper compiler test-output
  build_helper tools test-files
  build_helper compiler test-record
  if [[ -n $displays ]]; then
    wait "$displays"
    displays=
  fi
  mv -T -- "$work/test-record.wasm" "$lib/test-record.wasm"
  mv -T -- "$work/test-files.wasm" "$lib/test-files.wasm"
  mv -T -- "$work/test-output.wasm" "$lib/test-output.wasm"
fi
if [[ $host != test-host ]]; then
  # All entry points share a single copy of the statically linked engine.
  runners=(process-host clock-process-host read-host write-host tcp-host)
  if [[ $host == build-host ]]; then runners+=(clock-host); fi
  for runner in "${runners[@]}"; do
    ln -- "$work/$host" "$work/$runner"
    if [[ $OSTYPE == darwin* ]]; then
      perl -e 'rename $ARGV[0], $ARGV[1] or die "Cannot publish $ARGV[1]: $!\n"' -- "$work/$runner" "$lib/$runner"
    else
      mv -T -- "$work/$runner" "$lib/$runner"
    fi
  done
  if [[ $host == script-host ]]; then exit 0; fi
fi
if [[ $host != test-host || ${1-} != --helpers ]]; then mv -T -- "$work/$host" "$lib/$host"; fi
