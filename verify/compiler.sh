# Uses the command runner's compiler or builds one from the checkout seed.
if [[ -z ${DX_COMPILER-} ]]; then
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$work/dx.wasm"
  DX_COMPILER=$work/dx.wasm
fi
export DX_COMPILER DX_CACHE_DIR="$work/cache"
