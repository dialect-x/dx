#!/usr/bin/env bash
# Check the cold fallback and warm selector with a validator missing one required feature.
set -euCo pipefail
[[ $OSTYPE == darwin* || ( $OSTYPE == linux* &&
    ( $HOSTTYPE == x86_64 || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]] || exit 0
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-select-cache.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
unset DX_COMPILER DX_CACHE_TRACE
export DX_CACHE_DIR=$work/cache
export DX_TEST_PATH=$PATH PATH=$work:$PATH
printf '%s\n' '(fn answer [] i32/T 42)' >sample.dx
cat >wasm-tools <<'TOOL'
#!/usr/bin/env bash
set -eu
# A cold macOS checkout validates its compiler before probing the query features.
if [[ $1 == validate && ${2-} == --features ]]; then
  [[ $3 == *custom-descriptors* ]] || exit 1
  if [[ $4 == - ]]; then echo probe >>calls
  else echo artifact >>calls
  fi
  if [[ ${DX_TEST_VALIDATOR-} == reject && $4 != - ]]; then exit 1; fi
  if [[ -z ${DX_TEST_VALIDATOR-} ]]; then
    printf '%s\n' 'unknown feature custom-descriptors' 'additional lines' >&2
    exit 2
  fi
fi
PATH=$DX_TEST_PATH exec wasm-tools "$@"
TOOL
chmod +x wasm-tools
unset DX_TEST_VALIDATOR
select_answer() {
  "$repo/dx" select --forms '(form fn answer)' "$1" >"$2.out" 2>"$2.err"
  cmp sample.dx "$2.out"
}
select_answer sample.dx quiet
[[ ! -s quiet.err ]] || false
printf 'probe\n' | cmp - calls
export DX_CACHE_TRACE=1
select_answer - traced <sample.dx
printf 'probe\nprobe\n' | cmp - calls
printf '%s\n' 'dx select: wasm-tools validation unavailable, using a private build without updating the cache' \
  'unknown feature custom-descriptors' | cmp - traced.err

# The probe never replaces validation of the actual command.
mv calls rejected-probes
export DX_TEST_VALIDATOR=reject
select_answer sample.dx rejected
printf 'probe\nartifact\n' | cmp - calls
mv calls rejected-build
export DX_TEST_VALIDATOR=accept
select_answer sample.dx cold
[[ ! -s cold.err ]] || false
grep -Fxq artifact calls
mv calls initial
unset DX_TEST_VALIDATOR
select_answer sample.dx warm
[[ ! -s warm.err && ! -e calls ]] || false
