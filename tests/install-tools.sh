#!/usr/bin/env bash
# Starts with a system PATH and uses saved upstream archives for every host tool.
set -euCo pipefail
unset CDPATH DX_COMPILER WASMTIME_C_API
repo=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
source "$repo/tools/scratch.sh"
release=$(cd -P -- "$1" && pwd)
archives=$(cd -P -- "$2" && pwd)
export archives
work=$(scratch_directory private-tools)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir home bin bad kit tmp
export HOME="$work/home" TMPDIR="$work/tmp" PATH="$work/bin:/usr/bin:/bin"
export DX_CACHE_DIR="$work/cache" XDG_CACHE_HOME="$work/user cache" XDG_DATA_HOME="$work/data"
if type -P wasmtime >/dev/null; then echo 'Expected a system PATH without Wasmtime.' >&2; exit 1; fi
if [[ $OSTYPE == darwin* ]]; then hasher=(shasum -a 256)
else hasher=(sha256sum)
fi
tar -xzf "$release/dx-tools.tar.gz" -C kit
# Use the real kit with two different version markers, including on an unreleased checkout.
versioned() {
  local tag=$1
  printf '%s\n' "$tag" >| kit/dx-tools/tools/version.txt
  tar -czf "$tag.tar.gz" -C kit dx-tools
  local digest
  digest=$("${hasher[@]}" < "$tag.tar.gz")
  pinned=(--release "$tag" --sha256 "${digest%% *}" --archive "$work/$tag.tar.gz")
  printf '%s  dx-tools.tar.gz\n' "${digest%% *}" > "$tag.tar.gz.sha256"
}
versioned v1.2.3
# Offer only the initial kit and runtime, then deny even attempted downloads.
cat > bin/curl <<'SH'
#!/usr/bin/env bash
set -eu
while [[ $1 != https://* ]]; do shift; done
[[ $2 == -o ]] || exit 1
echo "$1" >> "$HOME/fetches"
[[ ! -f $HOME/offline ]] || exit 1
file=${1##*/}
case $1 in
  https://github.com/dialect-x/dx/releases/latest/download/dx-tools.tar.gz*)
    cat < "$HOME/../v1.2.3${file#dx-tools}" > "$3" ;;
  https://github.com/bytecodealliance/wasmtime/releases/download/v*/wasmtime-*.tar.xz)
    cat < "$archives/$file" > "$3" ;;
  *) exit 1 ;;
esac
SH
chmod +x bin/curl
# Save a kit before dX or Wasmtime exists on this machine.
mkdir "trip kit"
bash -s -- --save "trip kit/runtime.tar" < "$repo/install.sh" > saved
[[ ! -e $HOME/.local && $(wc -l < "$HOME/fetches") -eq 3 ]] || exit 1
check_saved() {
  local digest
  digest=$("${hasher[@]}" < "$1")
  grep -Fxq "SHA-256  ${digest%% *}" "$2"
  grep -Fxq -- "--release ${pinned[1]} --sha256 ${pinned[3]}" "$2"
  # The first ustar header must leave both 32-byte account name fields empty.
  dd if="$1" bs=1 skip=265 count=64 2>/dev/null | cmp - <(dd if=/dev/zero bs=64 count=1 2>/dev/null)
}
check_saved 'trip kit/runtime.tar' saved
if bash "$repo/install.sh" --save "trip kit/runtime.tar" 2> err; then exit 1; fi
grep -Fq 'Output already exists' err
check_saved 'trip kit/runtime.tar' saved
[[ $(wc -l < "$HOME/fetches") -eq 3 ]] || exit 1
tar -xf "trip kit/runtime.tar" -C "trip kit"
saved="$work/trip kit/dx-offline"
cmp "$saved/dx-tools.tar.gz" v1.2.3.tar.gz
[[ -f $saved/host/dx-target && ! -e $saved/host/bin ]] || exit 1
platform=$(<"$saved/host/dx-target")
case "$(uname -s) $(uname -m)" in
  'Linux x86_64') expected=linux-amd64 ;;
  'Linux aarch64'|'Linux arm64') expected=linux-arm64 ;;
  'Darwin arm64') expected=darwin-arm64 ;;
  *) exit 1 ;;
esac
[[ $platform == "$expected" ]] || exit 1
set -- "$saved"/host/*.tar.*
[[ $# == 1 && $1 == */wasmtime-*.tar.xz ]] || exit 1
cmp "$1" "$archives/${1##*/}"
: >| "$HOME/fetches"

prefix="$work/Pat's project"
cmd=$prefix/bin/dx
bash -s -- --prefix "$prefix" < "$repo/install.sh"
"$cmd" doctor | grep -Fx 'Host tools  runtime (private)'
[[ $(wc -l < "$HOME/fetches") -eq 3 ]] || exit 1
: > "$HOME/offline"
: >| "$HOME/fetches"
# Move the kit, install from another directory and check it again even on a matching release.
mv "trip kit" "Pat's files"
saved="$work/Pat's files/dx-offline"
second_prefix="$work/second project"
bash "$saved/install.sh" --prefix "$second_prefix"
second_cmd=$second_prefix/bin/dx
"$second_cmd" doctor | grep -Fx 'Host tools  runtime (private)'
second_link=$(readlink "$second_cmd")
reject_saved() {
  if bash "$saved/install.sh" --prefix "$second_prefix" >| out 2>| err; then exit 1; fi
  grep -Fq "$1" err || { cat err >&2; exit 1; }
  [[ $(readlink "$second_cmd") == "$second_link" && ! -s $HOME/fetches ]] || exit 1
}
printf 'wrong\n' >| "$saved/host/dx-target"
reject_saved 'Expected host archives for'
printf '%s\n' "$platform" >| "$saved/host/dx-target"
set -- "$saved"/host/*.tar.*
echo truncated >| "$1"
reject_saved 'Wrong SHA-256'
"$second_cmd" --version | grep -F 'dX v1.2.3 '
if bash "$saved/install.sh" --tools system >| out 2>| err; then exit 1; fi
grep -Fq 'Usage: bash dx-offline/install.sh' err

# Two compressed archives for one tag must survive a rollback to the original launcher.
gzip -dc v1.2.3.tar.gz | gzip -n -1 > repacked.tar.gz
if cmp -s repacked.tar.gz v1.2.3.tar.gz; then exit 1; fi
repacked=$("${hasher[@]}" < repacked.tar.gz)
"$second_cmd" upgrade --release v1.2.3 --sha256 "${repacked%% *}" --archive repacked.tar.gz
other_link=$(readlink "$second_cmd")
[[ $other_link != "$second_link" ]] || exit 1
"$second_cmd" upgrade --save repacked.tar --installed > repacked
grep -Fxq -- "--release v1.2.3 --sha256 ${repacked%% *}" repacked
tar -xOf repacked.tar dx-offline/dx-tools.tar.gz | cmp - repacked.tar.gz
ln -s "$second_link" "$second_prefix/bin/rollback"
mv -f "$second_prefix/bin/rollback" "$second_cmd"
"$second_cmd" upgrade --save rollback.tar --installed > rollback
check_saved rollback.tar rollback
cmp rollback.tar "Pat's files/runtime.tar"
[[ $(readlink "$second_cmd") == "$second_link" && ! -s $HOME/fetches ]] || exit 1

# Refuse incomplete installations and recover a missing or damaged archive with a pinned upgrade.
reject_copy() {
  local reason=$1
  shift
  if "$second_cmd" upgrade --save refused.tar "$@" >| out 2>| err; then exit 1; fi
  grep -Fq "$reason" err || { cat err >&2; exit 1; }
  [[ ! -e refused.tar && $(readlink "$second_cmd") == "$second_link" && ! -s $HOME/fetches ]] || exit 1
}
reject_copy 'Usage:' --installed --release v1.2.3
reject_copy 'Usage:' --check --installed
reject_copy 'for offline installation' --tools native --installed
if "$second_cmd" upgrade --installed >| out 2>| err; then exit 1; fi
grep -Fq 'Usage:' err
if bash "$repo/install.sh" --prefix "$work/absent" --save absent.tar --installed >| out 2>| err; then exit 1; fi
grep -Fq 'No managed dX installation' err
[[ ! -e absent && ! -e absent.tar ]] || exit 1
retained=${second_link%/*}/dx-tools.tar.gz
rm "$retained"
reject_copy 'No saved dX archive' --installed
cp repacked.tar.gz "$retained"
reject_copy 'Saved dX archive changed' --installed
"$second_cmd" upgrade "${pinned[@]}"
[[ $(readlink "$second_cmd") != "$second_link" ]] || exit 1
"$second_cmd" upgrade --save repaired.tar --installed > repaired
cmp repaired.tar rollback.tar

first=$(readlink "$cmd")
private=${first%/*}/dx-tools/lib/managed
[[ -x $private/bin/wasmtime && ! -e $private/bin/wasm-tools ]] || exit 1
cat > path.dx <<'DX'
(import std/cli)

(fn main [] unit/T
  (match (cli/env "PATH")
    ((Some value) (cli/println value))
    (_ (cli/exit 1))))
DX
printf '%s\n' "$PATH" > expected
"$cmd" run --env PATH path.dx | cmp - expected
# Never strip a directory the caller put first, including the one the launcher also uses.
with_private_first=$private/bin:$PATH
PATH=$with_private_first "$cmd" run --env PATH path.dx | cmp - <(printf '%s\n' "$with_private_first")
"$cmd" example tasks reports
"$cmd" test reports | grep -Fx '3 passed, 0 failed, 0 file errors'

# Reject an incomplete cache and a bad supplied archive without disturbing the working launcher.
reject() {
  local reason=$1
  shift
  if "$cmd" upgrade "$@" "${pinned[@]}" >| out 2>| err; then exit 1; fi
  grep -Fq "$reason" err || { cat err >&2; exit 1; }
  [[ $(readlink "$cmd") == "$first" && ! -s $HOME/fetches ]] || exit 1
}
reject 'for offline installation' --tools native
for file in "$archives"/wasm-tools-*.tar.gz; do printf 'wrong bytes' > "bad/${file##*/}"; done
reject 'Wrong SHA-256' --tools native --tools-from bad
"$cmd" run --env PATH path.dx | cmp - expected

# Saving with a local dX archive can use the prefix cache offline.
(umask 077; TZ=Pacific/Honolulu "$cmd" upgrade --save cached.tar "${pinned[@]}") > cached
check_saved cached.tar cached
"$cmd" update --save installed.tar --installed > installed
check_saved installed.tar installed
cmp cached.tar installed.tar
cmp cached.tar "Pat's files/runtime.tar"
mkdir cached-kit
tar -xf cached.tar -C cached-kit
set -- cached-kit/dx-offline/host/*.tar.*
[[ $# == 1 && $1 == */wasmtime-*.tar.xz ]] || exit 1
cmp "$1" "$archives/${1##*/}"
reject 'for offline installation' --save incomplete.tar --tools native
[[ ! -e incomplete.tar ]] || exit 1
# Saving native tools must leave the original launcher and archives in place.
reject 'Wrong SHA-256' --save bad.tar --tools native --tools-from bad
[[ ! -e bad.tar ]] || exit 1
"$cmd" upgrade --save native.tar --target "$platform" --tools native --tools-from "$archives" "${pinned[@]}" > result
check_saved native.tar result
set -- "$prefix/share/dx/archives/"*
[[ $# == 1 && $1 == */wasmtime-*.tar.xz ]] || exit 1
[[ $(readlink "$cmd") == "$first" && ! -s $HOME/fetches ]] || exit 1
tar -xf native.tar
set -- dx-offline/host/*.tar.*
[[ $# == 3 && $(<dx-offline/host/dx-target) == "$platform" ]] || exit 1
for file in "$@"; do cmp "$file" "$archives/${file##*/}"; done
cmp dx-offline/dx-tools.tar.gz v1.2.3.tar.gz

# Request new tools even though the compiler and kit digest are unchanged.
bash dx-offline/install.sh --prefix "$prefix"
"$cmd" doctor | grep -Fx 'Host tools  native (private)'
second=$(readlink "$cmd")
"$cmd" update --tools native --tools-from dx-offline/host "${pinned[@]}"
[[ $(readlink "$cmd") == "$second" ]] || exit 1
[[ ${first%/*}/dx-tools.tar.gz -ef ${second%/*}/dx-tools.tar.gz ]] || exit 1
"$cmd" upgrade --save native-copy.tar --installed > native-copy
cmp native.tar native-copy.tar
"$cmd" upgrade --save runtime-copy.tar --tools runtime --installed > runtime-copy
cmp cached.tar runtime-copy.tar
host=${second%/*}/dx-tools/lib/managed
[[ $first != "$second" && $private/bin/wasmtime -ef $host/bin/wasmtime ]] || exit 1
"$cmd" run --env PATH --read-dir . path.dx | cmp - expected
with_private_first=$host/bin:$PATH
PATH=$with_private_first "$cmd" run --env PATH --read-dir . path.dx | cmp - <(printf '%s\n' "$with_private_first")
cat > shell.dx <<'DX'
(import std/cli)
(import std/process)

(fn main [] unit/T
  (match (process/run "/bin/bash" (cli/args))
    ((Ok (Exited code)) (cli/exit code))
    (_ (cli/exit 125))))
DX
# A child installing system tools must see the caller's PATH, even under a working private launcher.
if "$cmd" run --env PATH --env HOME --env TMPDIR --allow-run /bin/bash shell.dx \
    "$repo/install.sh" --prefix "$work/other" --tools system "${pinned[@]}" >| out 2>| err; then exit 1; fi
grep -Fq 'Missing required command: wasmtime' err || { cat err >&2; exit 1; }
[[ ! -e other/bin/dx && ! -L other/bin/dx ]] || exit 1
run_report() {
  "$cmd" run --read-dir reports --allow-run /usr/bin/sort --allow-run /usr/bin/uniq reports duplicates |
    cmp - <(printf 'Ada\nLin\n')
}
run_report
"$cmd" build --read-dir reports --allow-run /usr/bin/sort --allow-run /usr/bin/uniq reports --format native -o report
./report list | cmp - <(printf 'Ada\nLin\nSam\n')

# Upgrade without network access or an explicit tool choice, then repeat the same install.
versioned v1.2.4
"$cmd" upgrade "${pinned[@]}"
third=$(readlink "$cmd")
fresh=${third%/*}/dx-tools/lib/managed
[[ $third != "$second" && $(<"$fresh/mode") == native ]] || exit 1
"$cmd" upgrade --save newer.tar --installed > newer
check_saved newer.tar newer
tar -xOf newer.tar dx-offline/dx-tools.tar.gz | cmp - v1.2.4.tar.gz
for file in bin/wasmtime bin/wasm-tools sdk/lib/libwasmtime.a; do
  [[ $host/$file -ef $fresh/$file ]] || exit 1
done
"$cmd" upgrade "${pinned[@]}"
[[ $(readlink "$cmd") == "$third" && ! -s $HOME/fetches && ! -e $HOME/.local/bin/dx ]] || exit 1
run_report

# Even an executable can be damaged.
# Check its contents before doctor can invoke it and keep the earlier installation intact.
printf '%s\n' '#!/bin/sh' 'echo called >> "$HOME/changed-runtime"' 'exit 1' > replacement
chmod +x replacement
mv -f replacement "$fresh/bin/wasmtime"
if "$cmd" doctor >| out 2>| err; then exit 1; fi
grep -Fq 'Private host tools changed' err
[[ ! -e $HOME/changed-runtime && $(readlink "$cmd") == "$third" ]] || exit 1
cmp "$private/bin/wasmtime" "$host/bin/wasmtime"
rm "$fresh/sdk/include/wasmtime.h"
"$cmd" upgrade "${pinned[@]}"
fourth=$(readlink "$cmd")
repaired=${fourth%/*}/dx-tools/lib/managed
[[ $fourth != "$third" && -s $repaired/sdk/include/wasmtime.h && ! -e $HOME/changed-runtime ]] || exit 1
cmp "$private/bin/wasmtime" "$repaired/bin/wasmtime"
"$cmd" doctor | grep -Fx 'Host tools  native (private)'
rm "$repaired/bin/wasmtime"
if "$cmd" run path.dx >| out 2>| err; then exit 1; fi
grep -Fq 'Run dx upgrade' err
"$cmd" upgrade --help | grep -F -- '--tools runtime'
"$cmd" upgrade --tools runtime "${pinned[@]}"
"$cmd" doctor | grep -Fx 'Host tools  runtime (private)'
"$cmd" run --env PATH path.dx | cmp - expected
# Switch back to an explicitly selected system runtime even when the dX archive matches.
PATH="$private/bin:$PATH" "$cmd" upgrade --tools system "${pinned[@]}"
last=$(readlink "$cmd")
[[ ! -e ${last%/*}/dx-tools/lib/managed && ! -s $HOME/fetches ]] || exit 1
PATH="$private/bin:$PATH" "$cmd" doctor | grep -F "$private/bin/wasmtime"
"$cmd" upgrade --save from-system.tar --installed > from-system
check_saved from-system.tar from-system
grep -Fq 'with runtime tools' from-system
[[ $(readlink "$cmd") == "$last" && ! -s $HOME/fetches ]] || exit 1
echo 'Private host tools passed online selection, offline upgrades, repairs and guest PATH checks.'
