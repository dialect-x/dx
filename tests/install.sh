#!/usr/bin/env bash
set -euC -o pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
export RELEASE=$(cd -- "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME="$work/home with spaces" DX_CACHE_DIR="$work/cache"
unset DX_COMPILER DX_MOONBIT
mkdir -p "$HOME/.local/bin" "$work/bin"
export PATH="$HOME/.local/bin:$work/bin:$PATH"
cd "$work"
cat > bin/curl <<'FAKE'
#!/usr/bin/env bash
set -eu
while [[ $1 != https://* ]]; do shift; done
[[ $1 == https://github.com/dialect-x/dx/releases/latest/download/* && $2 == -o ]]
case ${FAULT-}:${1##*/} in
  invalid:*.sha256) printf 'not a digest\n' > "$3" ;;
  mismatch:*.sha256) printf '%064d  dx-tools.tar.gz\n' 0 > "$3" ;;
  offline:*) exit 22 ;;
  *) cp -- "$RELEASE/${1##*/}" "$3" ;;
esac
FAKE
chmod +x bin/curl
bin=$HOME/.local/bin/dx
echo existing > "$bin"
if bash < "$repo/install.sh"; then exit 1; fi
[[ $(cat "$bin") == existing ]]
rm "$bin"
ln -s /missing "$bin"
if bash < "$repo/install.sh"; then exit 1; fi
[[ $(readlink "$bin") == /missing ]]
rm "$bin"
bash < "$repo/install.sh"
current=$(readlink "$bin")
dx help std/array/map | grep -F 'Transforms every array element.'
dx upgrade --help | grep -F 'dx upgrade'
dx upgrade
[[ $(readlink "$bin") == "$current" ]]
for fault in offline invalid mismatch; do
  if FAULT=$fault dx upgrade; then exit 1; fi
  [[ $(readlink "$bin") == "$current" ]]
done
# A valid archive checksum cannot establish that the packaged compiler works.
mkdir broken
tar -xzf "$RELEASE/dx-tools.tar.gz" -C broken
printf invalid >| broken/dx-tools/lib/dx.wasm
(
  cd broken
  tar -czf dx-tools.tar.gz dx-tools
  if [[ $(uname -s) == Darwin ]]; then
    shasum -a 256 dx-tools.tar.gz > dx-tools.tar.gz.sha256
  else
    sha256sum dx-tools.tar.gz > dx-tools.tar.gz.sha256
  fi
)
if RELEASE="$work/broken" dx upgrade 2> broken.log; then exit 1; fi
[[ -s broken.log && $(readlink "$bin") == "$current" ]]
[[ $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -maxdepth 1 -type d | wc -l) -eq 1 ]]
# Make the installed checksum stale while keeping a running process on the old tree.
echo old >| "${current%/*}/archive.sha256"
dx upgrade
updated=$(readlink "$bin")
[[ $updated != "$current" && -x $current ]]
cmp "$RELEASE/dx.wasm" "${updated%/*}/dx-tools/lib/dx.wasm"
dx upgrade
[[ $(readlink "$bin") == "$updated" ]]
printf '%s\n' '#!/usr/bin/env dx' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > sample.dx
chmod +x sample.dx
[[ $(./sample.dx) == 42 ]]
[[ $(dx run sample.dx) == 42 ]]
echo 'Managed dX installation, upgrade and failed downloads passed'
