# Isolates command edits and compares exact output including final newlines.
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx edit XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
work=$PWD

invoke() {
  local code=$1 output=$2 stdin=$3 status=0
  shift 3
  "$repo/dx" "$@" <"$stdin" >out 2>err || status=$?
  if [[ $status != "$code" ]] || ! printf %s "$output" | cmp - out; then
    printf 'Unexpected result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}
