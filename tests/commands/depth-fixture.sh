# Generates a private external project and keeps Wasmtime's default stack limit.
prepare_depth() {
  local group=$1
  shift
  [[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
  compiler=$2
  if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
  source "$repo/tests/commands/binary.sh"
  work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
  trap 'rm -rf -- "$work"' EXIT
  work=$(cd "$work" && pwd -P)
  (cd "$repo" && ./dx build --compiler "$compiler" tests/fixtures/script-depth.dx -o "$work/generate.wasm")
  cd "$work"
  wasmtime run --dir . generate.wasm "$group" "$PWD"
}

# Checks stdout and rejects diagnostics even on successful calls.
check_depth() {
  local expected=$1 mode=$2
  shift 2
  printf stream | "$repo/dx" "$mode" --compiler "$compiler" "$@" 2>diagnostic | cmp - "$expected"
  cmp diagnostic /dev/null
  rm diagnostic
}

# Queries all marked offsets in the same snapshot.
positions() {
  local offset offsets=()
  while IFS= read -r offset; do offsets+=("$offset"); done <"$1.offsets"
  check_depth "$1.expected" type --with-definition "$1.dx" --offsets "${offsets[@]}"
}
