#!/usr/bin/env bash
# Exercises the public release and installer routes with local downloads.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
package=$(cd -P -- "$1" && pwd)
export package
source "$repo/tools/scratch.sh"
work=$(scratch_directory release-downloads)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
expected_files() {
  local file name
  sed 's|^|dx-tools/|' "$repo/tests/release-files.txt"
  for file in "$repo"/std/*.dx; do
    [[ $file == *.test.dx || ! -f $file || -L $file ]] || printf 'dx-tools/std/%s\n' "${file##*/}"
  done
  while IFS= read -r name; do
    printf 'dx-tools/lib/eval-%s.wasm\n' "$name"
  done < "$repo/tools/eval-helpers.txt"
}
# Expect one entry per parent directory and preserve duplicate paths in the archive.
expected_files | awk -F/ '
  {
    print
    parent = ""
    for (i = 1; i < NF; i++) {
      parent = parent $i "/"
      if (!seen[parent]++) print parent
    }
  }
' | LC_ALL=C sort > expected-members
tar -tzf "$package/dx-tools.tar.gz" | LC_ALL=C sort > members
# Only the two editable browser modules may contain JavaScript outside HTML.
printf '%s\n' dx-tools/host/gpu/web/{frame,voyage}.mjs > browser
if ! grep -Ei '\.[cm]?js$' members | diff -u browser -; then
  echo 'Expected only the Dusk browser modules in the JavaScript inventory' >&2
  exit 1
fi
diff -u expected-members members
tar -xzf "$package/dx-tools.tar.gz"
# Check the copied sources as well as their names so a stale installer cannot hide behind a valid checksum.
while IFS= read -r member; do
  case $member in */) continue ;; esac
  [[ -f $member && ! -L $member ]] || { echo "Expected a regular file at $member" >&2; exit 1; }
  # The compiler produces the library artifacts and operation examples during distribution.
  case $member in dx-tools/lib/*|dx-tools/tools/operation/*) continue ;; esac
  cmp "$repo/${member#dx-tools/}" "$member"
done < members
if grep -En '(^|[[:space:];])(exec[[:space:]]+)?node[[:space:]]+(-[ep]|--eval|--print)([[:space:]]|=)' dx-tools/{dx,install.sh,tools/*.sh} >&2; then
  echo 'Unexpected inline JavaScript in the release archive' >&2
  exit 1
fi
mkdir bin
cat > bin/curl <<'CURL'
#!/usr/bin/env bash
set -euCo pipefail
while [[ $1 != -o ]]; do shift; done
url=${3#https://github.com/dialect-x/dx/releases/}
if [[ ! ${2%/*}/../.. -ef $TMPDIR ]]; then
  echo 'Expected the release checker to download under TMPDIR.' >&2
  exit 1
fi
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
mkdir 'download scratch'
TMPDIR='download scratch/' "$check" v1.2.3 "$package" >/dev/null
rmdir 'download scratch'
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

# Use a separate fixture so the CLI package can still be tested with only its own files.
(
  mkdir editors
  for file in "${files[@]}"; do cp "$package/$file" editors/; done
  package=$PWD/editors
  reject 1 --with-editor --local "$package"
  for file in dx-lsp.tar.gz dx.vsix; do
    echo "$file" > "$package/$file"
    (
      cd "$package"
      if type -P sha256sum >/dev/null; then sha256sum "$file"
      else shasum -a 256 "$file"
      fi
    ) > "$package/$file.sha256"
    files+=("$file" "$file.sha256")
  done
  : >| requests
  "$check" --with-editor --latest v1.2.3 "$package" >/dev/null
  printf 'download/v1.2.3/%s\n' "${files[@]}" >| expected
  printf 'latest/download/%s\n' "${files[@]}" >> expected
  cmp requests expected
  corrupt=download/v1.2.3/dx.vsix reject 1 --with-editor --latest v1.2.3 "$package"
  corrupt=latest/download/dx-lsp.tar.gz reject 1 --with-editor --latest v1.2.3 "$package"
  missing=latest/download/dx.vsix.sha256 reject 22 --with-editor --latest v1.2.3 "$package"
  echo wrong >> "$package/dx-lsp.tar.gz"
  reject 1 --with-editor --local "$package"
  grep -Fq 'Invalid local checksum for dx-lsp.tar.gz' err
)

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

# A valid compiler frame followed by a failed companion must leave no installation.
(
  mkdir interrupted
  export engine=$(type -P wasmtime)
  cat > interrupted/wasmtime <<'ENGINE'
#!/bin/bash
set -eu
for arg in "$@"; do
  if [[ $arg == lookup.dx ]]; then
    printf '%d\n' "$(wc -c < "$package/dx.wasm")"
    cat "$package/dx.wasm"
    error='Companion build failed'
    printf -- '-%d\n%s' "${#error}" "$error"
    exit 0
  fi
done
exec "$engine" "$@"
ENGINE
  chmod +x interrupted/wasmtime
  export PATH="$work/interrupted:$PATH"
  check=$repo/tools/distribute.sh
  reject 1 "$package/dx.wasm" interrupted/bundle
  [[ ! -s out && ! -e interrupted/bundle ]] || exit 1
  printf '%s\n' 'Companion build failed' | cmp - err
)

# The first verification job has the command and Wasmtime but no native host SDK.
unset WASMTIME_C_API
export DX_COMPILER="$package/dx.wasm" DX_CACHE_DIR="$work/cache" XDG_DATA_HOME="$work/data"
export launcher="$repo/dx"
# Use the installed launcher in the package test and the checkout in the independent comparison.
if [[ $OSTYPE == darwin* && ${2-} != --checkout ]]; then
  export launcher="$work/dx-tools/dx"
fi
mkdir -p tools docs/spec releases
cp "$repo/tools/check-milestones.sh" "$repo/tools/release-plan.dx" "$repo/tools/scratch.sh" tools/
printf '%s\n' '#!/bin/sh' 'exec "$launcher" "$@"' > dx
cat > bin/gh <<'GH'
#!/usr/bin/env bash
set -eu
[[ $1 == api ]] || exit 1
case $2 in
  */tags\?*)
    printf 'v0.38.0\ttag\nv0.39.0\ttag\n'
    printf 'v0.38.0\tcommit\t%064d\nv0.39.0\tcommit\t%064d\n' "${target:-1}" 2 ;;
  */releases\?*)
    printf 'v0.38.0\trelease\tdx-tools.tar.gz,dx-tools.tar.gz.sha256,dx.wasm,dx.wasm.sha256\n'
    printf 'v0.38.0\tdigests\t%064d\t%064d\t%064d\t%064d\n' 3 4 5 "${checksum:-6}"
    if [[ -n ${published-} ]]; then
      printf '%s\trelease\tdx-lsp.tar.gz,dx-lsp.tar.gz.sha256,dx-tools.tar.gz,dx-tools.tar.gz.sha256,dx.vsix,dx.vsix.sha256,dx.wasm,dx.wasm.sha256\n' "$published"
      printf '%s\tdigests\t%064d\t%064d\t%064d\t%064d\t%064d\t%064d\t%064d\t%064d\n' "$published" 7 8 3 4 9 "${editor:-10}" 5 6
    fi ;;
  */releases/latest) printf '%s\tlatest\n' "${published:-v0.38.0}" ;;
  */milestones\?*) printf 'v0.38.0\tmilestone\tclosed\tone\nv0.39.0\tmilestone\t%s\ttwo\n' "${milestone_state:-open}" ;;
  *) exit 90 ;;
esac
GH
chmod +x dx bin/gh
cat > docs/spec/milestones.md <<'MD'
| v0.38.0 | [Commands](one) | [Released](https://github.com/dialect-x/dx/releases/tag/v0.38.0) |
| v0.39.0 | [Tools](two) | [Next release](#v0390-release-milestone) |
## v0.39.0 release milestone
MD
printf '# dX v0.39.0\n\nCheck the tools.\n' > releases/v0.39.0.md
printf 'v0.38.0 %064d %064d %064d %064d %064d\n' 1 3 4 5 6 > releases/downloads.txt
check=$work/tools/check-milestones.sh
printf '%s\n' unreleased > tools/version.txt
reject 1 --candidate v0.39.0
grep -Fxq 'v0.39.0 does not match tools/version.txt' err
printf '%s\n' v0.38.0 >| tools/version.txt
reject 1 --candidate v0.39.0
grep -Fxq 'v0.39.0 does not match tools/version.txt' err
printf '%s\n' v0.39.0 >| tools/version.txt
"$check" --candidate v0.39.0 | grep -Fxq 'Release milestones agree with GitHub'
reject 1
grep -Fxq 'v0.39.0 has a tag without a public release' err
reject 1 --record v0.39.0
grep -Fxq 'v0.39.0 has no new public downloads to record' err
target=7 reject 1 --candidate v0.39.0
grep -Fxq 'v0.38.0 has a changed commit or download' err
checksum=8 reject 1 --candidate v0.39.0
grep -Fxq 'v0.38.0 has a changed commit or download' err
export published=v0.39.0
printf 'v0.39.0 %064d %064d %064d %064d %064d %064d %064d %064d %064d\n' 2 3 4 5 6 7 8 9 10 > expected-row
printf '%s' "$(cat releases/downloads.txt)" > truncated
mv truncated releases/downloads.txt
reject 1 --record v0.39.0
grep -Fxq 'Expected a final newline in releases/downloads.txt' err
[[ ! -s out ]] || exit 1
printf '\n' >> releases/downloads.txt
"$check" --record v0.39.0 > new-row
cmp new-row expected-row
cat new-row >> releases/downloads.txt
editor=11 reject 1 --candidate v0.39.0
grep -Fxq 'v0.39.0 has a changed commit or download' err
"$check" --candidate v0.39.0 | grep -Fxq 'Release milestones agree with GitHub'
reject 1 --record v0.39.0
grep -Fxq 'v0.39.0 has no new public downloads to record' err

# A verified release can leave the roadmap correct while the README still names the previous version.
export milestone_state=closed
sed 's|\[Next release\](#v0390-release-milestone)|[Released](https://github.com/dialect-x/dx/releases/tag/v0.39.0)|' docs/spec/milestones.md > closed.md
mv closed.md docs/spec/milestones.md
printf '%s\n' 'Install [v0.38.0](https://github.com/dialect-x/dx/releases/latest).' > README.md
reject 1
grep -Fxq 'v0.39.0 must label the single latest release link in README.md' err
printf '%s\n' 'Install [v0.39.0](https://github.com/dialect-x/dx/releases/latest).' >| README.md
reject 1
grep -Fxq 'v0.39.0 needs a release notes link in README.md' err
printf '%s\n' '[Try the editor](releases/v0.39.0.md).' >> README.md
"$check" | grep -Fxq 'Release milestones agree with GitHub'
