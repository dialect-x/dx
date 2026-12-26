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
  if "$check" "$@" >|out 2>|err; then exit 1; else [[ $? == "$status" ]]; fi
}
for tag in v1.2 v1.2.03 v1.2.3-rc.1 1.2.3 v1.2.3/other; do
  reject 2 "$tag" "$package"
done
reject 2 --latest
[[ ! -e requests ]]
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
(
  cd 'wrong package'
  if type -P sha256sum >/dev/null; then sha256sum dx.wasm
  else shasum -a 256 dx.wasm
  fi
) >| 'wrong package/dx.wasm.sha256'
reject 1 v1.2.3 'wrong package'
grep -Fq 'different compiler' err
[[ ! -s requests ]]
