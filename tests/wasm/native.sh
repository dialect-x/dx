# Builds a host when the Wasmtime C SDK is installed.
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
build_native() {
  local name=$1
  local -a libs
  if [[ -f $sdk/lib/libwasmtime.so || -f $sdk/lib/libwasmtime.dylib ]]; then
    libs=("-L$sdk/lib" "-Wl,-rpath,$sdk/lib" -lwasmtime)
  else
    libs=("$sdk/lib/libwasmtime.a" -ldl -lm -lpthread)
  fi
  "${CC:-cc}" -std=c11 -Wall -Wextra -I"$sdk/include" "-I$work" "${2:-$fixtures/$name.c}" "${libs[@]}" -o "$work/$name"
}
