#!/usr/bin/env bash
# Times installed test workers on the same inputs with fresh and reused caches.
set -euCo pipefail
unset CDPATH DX_COMPILER
if [[ $# != 1 ]]; then
  echo 'Usage: bench/portable-tests.sh RELEASE_DIRECTORY' >&2
  exit 2
fi
root=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
release=$(cd -P -- "$1" && pwd)
bash "$root/tools/check-release.sh" --local "$release"
source "$root/tools/scratch.sh"
work=$(scratch_directory portable-tests)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
tar -xzf "$release/dx-tools.tar.gz"
dx=$work/dx-tools/dx
mkdir tests block
cp "$root/tests/csv-fixture.dx" tests/
suites=(argument ascii base64 byte-array csv decimal iter json-decode list map path text)
for name in "${suites[@]}"; do cp "$root/tests/$name.test.dx" tests/; done
for name in node npm npx; do
  printf '%s\n' '#!/bin/sh' 'echo "$0" >> "${0%/*}/calls"' 'exit 91' > "block/$name"
  chmod +x "block/$name"
done
export PATH="$work/block:$PATH"
for jobs in 1 3; do
  mkdir "home-$jobs"
  export HOME=$work/home-$jobs
  export XDG_CACHE_HOME=$HOME/.cache XDG_CONFIG_HOME=$HOME/.config DX_CACHE_DIR=$HOME/dx
  for pass in cold warm; do
    TIMEFORMAT="dx test --jobs $jobs $pass %3R s"
    time "$dx" test --jobs "$jobs" tests > "$jobs-$pass"
    cmp 1-cold "$jobs-$pass"
  done
done

# Compare all names after timing so discovery cannot populate a measured cache.
"$dx" test --list tests > listing
total=$(wc -l < listing)
[[ $total -gt 0 && $(cut -d: -f1 listing | sort -u | wc -l) -eq ${#suites[@]} ]] || exit 1
sed -E 's/^([^:]+):[0-9]+:[0-9]+ /ok \1 · /' listing > expected
printf '%d passed, 0 failed, 0 file errors\n' "$total" >> expected
# A listing omits the repetition count printed after a property test.
sed 's/ (100 cases)$//' 1-cold | cmp expected -
if [[ -s block/calls ]]; then cat block/calls >&2; exit 1; fi
tail -n 1 1-cold
if type -P sha256sum >/dev/null; then sha256sum 1-cold
else shasum -a 256 1-cold
fi
