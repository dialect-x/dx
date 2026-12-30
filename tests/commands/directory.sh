#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

mkdir -p 'grant dir/empty' 'grant dir/many' outside
touch 'grant dir/λ🙂' 'grant dir/.hidden' 'outside/secret'
ln -s empty 'grant dir/link'
ln -s ../outside 'grant dir/escape'
printf '%s\n' .hidden empty/ escape@ link@ many/ λ🙂 > expected
# Keep the complete records larger than one 65,520-byte directory page.
printf -v suffix '%0128d' 0
# Bash 3.2 drops the leading zeros in a brace range.
for ((i=1; i<=420; i++)); do
  printf -v name '%03d-%s-λ🙂' "$i" "$suffix"
  : >"grant dir/many/$name"
  printf '%s\n' "$name"
done > many

source_file="$repo/support/app/list-directory.dx"
"$repo/dx" build "$source_file" -o list.wasm
check_directory() {
  local status=0
  "$@" --help > out
  grep -Fxq '      Relative directory. (default: .)' out
  "$@" --dx-complete --h > out
  printf '%s\0' --help | cmp - out
  "$@" --dx-complete . > out
  [[ ! -s out ]] || exit 1
  "$@" empty extra > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fxq "list-directory: unexpected argument 'extra'" err
  "$@" > out
  cmp expected out
  "$@" empty > out
  [[ ! -s out ]] || exit 1
  "$@" many > out
  cmp many out
  for path in missing λ🙂 link escape ../outside "$work/outside"; do
    if "$@" "$path" > out 2> err; then exit 1; fi
    [[ ! -s out ]] || exit 1
    grep -Fxq "Cannot list directory: $path" err
  done
}
check_directory wasmtime run --dir 'grant dir::.' list.wasm

# Compare the generated WASI 0.3 command against the same names, grants and argument diagnostics.
(
  cd "$repo/support/app/list-directory-p3"
  "$repo/dx" deps --workspace "$repo" --wit --target command --check-adapters main
  "$repo/dx" build --workspace "$repo" --target command -o "$work/list-p3.wasm"
)
p3=(wasmtime run -W gc=y,tail-call=y,function-references=y -S p3)
if command -v timeout >/dev/null; then p3=(timeout 30 "${p3[@]}"); fi
check_directory "${p3[@]}" --dir 'grant dir::.' list-p3.wasm
"${p3[@]}" --dir outside::/other --dir 'grant dir::.' list-p3.wasm > out
cmp expected out
if "${p3[@]}" list-p3.wasm > out 2> err; then exit 1; fi
[[ ! -s out ]] || exit 1
grep -Fxq 'Cannot list directory: .' err

if "$repo/dx" run "$source_file" > out 2> err; then exit 1; fi
[[ ! -s out ]] || exit 1
grep -Fxq 'Cannot list directory: .' err
summary="$repo/support/app/file-summary.dx"
"$repo/dx" test "$summary"
"$repo/dx" build "$summary" -o summary.wasm
mkdir -p report/sub report/empty
touch report/.env report/.settings.json report/sub/archive.tar.gz report/sub/🙂.json 'report/with.a,b'
ln -s sub report/link
wasmtime run --dir report::. summary.wasm > summary.csv
printf '%s\n' extension,count ,1 '"a,b",1' gz,1 json,2 | cmp - summary.csv
wasmtime run --dir report::. summary.wasm empty > summary.csv
printf '%s\n' extension,count | cmp - summary.csv
if wasmtime run summary.wasm > summary.csv 2> summary.err; then exit 1; fi
[[ ! -s summary.csv ]] || exit 1
grep -Fxq 'Cannot list directory: .' summary.err

if [[ ${1-} == --native ]]; then
  (
    # Two fresh hosts should reuse one module while granting different roots.
    export WASMTIME_C_API=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
    export HOME=$work XDG_CACHE_HOME="$work/cache" XDG_CONFIG_HOME="$work/config"
    if [[ $OSTYPE == darwin* ]]; then cache=$HOME/Library/Caches/BytecodeAlliance.wasmtime
    else cache=$XDG_CACHE_HOME/wasmtime
    fi
    # Keep the CLI's compiler cache separate from the embedded engine's guest cache.
    if [[ -n ${DX_COMPILER-} ]]; then
      real_wasmtime=$(command -v wasmtime)
      export real_wasmtime
      mkdir compiler-bin
      cat >compiler-bin/wasmtime <<'SH'
#!/bin/sh
export HOME="$HOME/compiler" XDG_CACHE_HOME="$XDG_CACHE_HOME/compiler"
exec "$real_wasmtime" "$@"
SH
      chmod +x compiler-bin/wasmtime
      export PATH="$work/compiler-bin:$PATH"
    fi
    real_tools=$(command -v wasm-tools)
    export real_tools
    # Populate a new proof through the directory path and change the grant on reuse.
    export DX_CACHE_DIR="$work/command cache"
    "$repo/dx" run --read-dir 'grant dir' "$source_file" > out
    cmp expected out
    mkdir shims
    if type -P sha256sum >/dev/null; then
      printf '#!/bin/sh\nexit 72\n' >shims/node
      chmod +x shims/node
    fi
    cat >shims/wasm-tools <<'SH'
#!/bin/sh
case $1 in
  parse|strip) touch assembled; exit 71 ;;
  validate) touch validated ;;
esac
exec "$real_tools" "$@"
SH
    chmod +x shims/wasm-tools
    PATH="$work/shims:$PATH" "$repo/dx" run --read-dir outside "$source_file" > out
    printf 'secret\n' | cmp - out
    [[ ! -e assembled && -f validated ]] || exit 1
    # The pinned SDK uses a directory per engine build.
    # Stats are updated asynchronously, so check the module files themselves.
    if grep -q '^#define WASMTIME_FEATURE_CACHE' "$WASMTIME_C_API/include/wasmtime/conf.h"; then
      [[ $(find "$cache/modules" -type f ! -name '*.*' -size +0c | wc -l) -eq 1 ]] || exit 1
    fi
  )
  "$repo/dx" build --read-dir 'grant dir' "$source_file" --format native -o list
  check_directory env -i PATH=/nonexistent ./list
fi

# Compare traversal on a directory where every file contains the search term.
mkdir -p tree/{a/sub,.hidden,node_modules,_build,empty}
for name in 'a/sub/β.dx' 'a/z.dx' 'a/α.txt' 'b c.dx' '.skip' \
  '.hidden/test.dx' 'node_modules/test.dx' '_build/test.dx'; do
  printf 'marker\n' > "tree/$name"
done
ln -s .. tree/a/cycle
ln -s 'b c.dx' tree/alias
printf '%s\n' 'a/sub/β.dx' a/z.dx a/α.txt 'b c.dx' > expected
(cd tree && "$repo/dx" search -l marker .) > search
cmp expected search
finder="$repo/tools/find-files.dx"
"$repo/dx" build "$finder" -o finder.wasm
find_files() { wasmtime run --dir tree::. finder.wasm "$@"; }
find_files > found
cmp search found
find_files -s .dx a > found
printf '%s\n' 'a/sub/β.dx' a/z.dx | cmp - found
find_files --glob 'a/**/?.dx' a > found
printf '%s\n' 'a/sub/β.dx' a/z.dx | cmp - found
find_files --first -g 'a/?.dx' > found
printf '%s\n' a/z.dx | cmp - found
find_files -s .txt -g 'a/**' > found
printf '%s\n' a/α.txt | cmp - found
status=0
find_files -g '🙂/\q' > found 2> err || status=$?
[[ $status == 2 && ! -s found ]] || exit 1
grep -Fxq 'find-files: invalid glob escape at offset 3' err
find_files -h > found
grep -E '^  -' found | cut -c3-4 > flags
printf '%s\n' -f -s -g -h | cmp - flags
grep -Fq -- '--suffix <TEXT> (repeatable)' found
grep -Fq "Relative directory. (default: .)" found
find_files --help | cmp found -
status=0
find_files --suffix > found 2> err || status=$?
[[ $status == 2 && ! -s found ]] || exit 1
grep -Fxq 'find-files: missing value for --suffix' err
find_files -fs.dx a > found
printf '%s\n' 'a/sub/β.dx' | cmp - found
find_files -s.dx --suffix=.txt -s .dx > found
cmp search found
find_files -s.missing --suffix= > found
cmp search found
find_files --first -s.missing -s.txt > found
printf '%s\n' a/α.txt | cmp - found
find_files --first --suffix=.txt > found
printf '%s\n' a/α.txt | cmp - found
find_files --suffix=.missing > found
[[ ! -s found ]] || exit 1
if find_files ../outside > found 2> err; then exit 1; fi
[[ ! -s found ]] || exit 1
grep -Fxq 'Cannot list directory: ../outside' err
if [[ ${1-} == --native ]]; then
  "$repo/dx" run --read-dir tree "$finder" > found
  cmp search found
fi
