#!/usr/bin/env bash
# Exercises the public release and installer routes with local downloads.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
package=$(cd -P -- "$1" && pwd)
export package
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin
cat > bin/curl <<'CURL'
#!/usr/bin/env bash
set -euCo pipefail
while [[ $1 != -o ]]; do shift; done
url=${3#https://github.com/dialect-x/dx/releases/}
echo "$url" >> requests
case $url in
  download/v1.2.3/*|latest/download/*) ;;
  *) exit 90 ;;
esac
if [[ $url == "${missing-}" ]]; then exit 22; fi
if [[ $url == "${corrupt-}" ]]; then echo wrong > "$2"; exit 0; fi
cat "$package/${url##*/}" > "$2"
CURL
chmod +x bin/curl
export PATH="$work/bin:$PATH"
check=$repo/tools/check-release.sh
reject() {
  local status=$1
  shift
  if "$check" "$@" >|out 2>|err; then exit 1; else [[ $? == "$status" ]] || exit 1; fi
}
for tag in v1.2 v1.2.03 v1.2.3-rc.1 1.2.3 v1.2.3/other; do
  reject 2 "$tag" "$package"
done
reject 2 --latest
reject 2 --local
reject 2 --latest --local "$package"
"$check" --local "$package" >/dev/null
[[ ! -e requests ]] || exit 1
files=(dx.wasm dx.wasm.sha256 dx-tools.tar.gz dx-tools.tar.gz.sha256)
"$check" v1.2.3 "$package" >/dev/null
printf 'download/v1.2.3/%s\n' "${files[@]}" > expected
cmp requests expected
: >| requests
"$check" --latest v1.2.3 "$package" >/dev/null
printf 'latest/download/%s\n' "${files[@]}" >> expected
cmp requests expected
for file in "${files[@]}"; do
  corrupt=download/v1.2.3/$file reject 1 --latest v1.2.3 "$package"
  grep -Fq "/download/v1.2.3/$file" err
  corrupt=latest/download/$file reject 1 --latest v1.2.3 "$package"
  grep -Fq "/latest/download/$file" err
done
missing=download/v1.2.3/dx.wasm reject 22 v1.2.3 "$package"
missing=latest/download/dx-tools.tar.gz reject 22 --latest v1.2.3 "$package"

# Even a pair of valid checksums can describe two different compilers.
mkdir 'wrong package'
cp "$package"/dx-tools.tar.gz{,.sha256} 'wrong package/'
echo wrong > 'wrong package/dx.wasm'
cp "$package/dx.wasm.sha256" 'wrong package/'
: >| requests
reject 1 v1.2.3 'wrong package'
grep -Fq 'Invalid local checksum for dx.wasm' err
reject 1 --local 'wrong package'
grep -Fq 'Invalid local checksum for dx.wasm' err
(
  cd 'wrong package'
  if type -P sha256sum >/dev/null; then sha256sum dx.wasm
  else shasum -a 256 dx.wasm
  fi
) >| 'wrong package/dx.wasm.sha256'
reject 1 v1.2.3 'wrong package'
grep -Fq 'different compiler' err
reject 1 --local 'wrong package'
grep -Fq 'different compiler' err
[[ ! -s requests ]] || exit 1

# Reject links to matching bytes and a disabled launcher before starting the compiler.
mkdir -p partial/lib partial/tools
printf '\0asm\1' > partial/lib/dx.wasm
ln -s "$repo/tools/eval-helpers.txt" partial/tools/eval-helpers.txt
printf '%s\n' '#!/bin/sh' 'exit 90' > partial/dx
check=$repo/tools/bootstrap.sh
reject 1 --check-package partial partial/lib/dx.wasm
grep -Fq 'Expected only regular files and directories' err
rm partial/tools/eval-helpers.txt
cp "$repo/tools/eval-helpers.txt" partial/tools/
reject 1 --check-package partial partial/lib/dx.wasm
grep -Fq 'Expected an executable launcher' err
chmod +x partial/dx
# Check that a truncated seed fails before any compiler or tool can be published.
reject 1 --check-package partial partial/lib/dx.wasm
grep -Fq 'failed to parse WebAssembly module' err
[[ ! -s out && ! -e partial/lib/adapter.wasm ]] || exit 1

# The first verification job has the command and Wasmtime but no native host SDK.
unset WASMTIME_C_API
export DX_COMPILER="$package/dx.wasm" DX_CACHE_DIR="$work/cache" XDG_DATA_HOME="$work/data"
export launcher="$repo/dx"
# The Apple checkout uses the JavaScript host for plain builds and the installed launcher uses the scalar relay.
if [[ $OSTYPE == darwin* && ${2-} != --checkout ]]; then
  tar -xzf "$package/dx-tools.tar.gz"
  export launcher="$work/dx-tools/dx"
fi
mkdir -p tools docs/spec releases
cp "$repo/tools/check-milestones.sh" "$repo/tools/release-plan.dx" tools/
printf '%s\n' '#!/bin/sh' 'exec "$launcher" "$@"' > dx
cat > bin/gh <<'GH'
#!/usr/bin/env bash
set -eu
[[ $1 == api ]]
case $2 in
  */tags\?*) printf 'v1.2.3\ttag\nv1.2.4\ttag\n' ;;
  */releases\?*) printf 'v1.2.3\trelease\tdx-tools.tar.gz,dx-tools.tar.gz.sha256,dx.wasm,dx.wasm.sha256\n' ;;
  */releases/latest) printf 'v1.2.3\tlatest\n' ;;
  */milestones\?*) printf 'v1.2.3\tmilestone\tclosed\tone\nv1.2.4\tmilestone\topen\ttwo\n' ;;
  *) exit 90 ;;
esac
GH
chmod +x dx bin/gh
cat > docs/spec/milestones.md <<'MD'
| v1.2.3 | [Commands](one) | [Released](https://github.com/dialect-x/dx/releases/tag/v1.2.3) |
| v1.2.4 | [Tools](two) | [Next release](#v124-release-milestone) |
## v1.2.4 release milestone
MD
printf '# dX v1.2.4\n\nCheck the tools.\n' > releases/v1.2.4.md
check=$work/tools/check-milestones.sh
printf '%s\n' v1.2.3 > tools/version.txt
reject 1 --candidate v1.2.4
grep -Fxq 'v1.2.4 does not match tools/version.txt' err
printf '%s\n' v1.2.4 >| tools/version.txt
"$check" --candidate v1.2.4 | grep -Fxq 'Release milestones agree with GitHub'
reject 1
grep -Fxq 'v1.2.4 has a tag without a public release' err
