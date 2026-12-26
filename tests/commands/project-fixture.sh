# Runs a selected compiler from a private project using the physical paths in diagnostics.
unset CDPATH
repo=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx external script XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
work=$PWD
