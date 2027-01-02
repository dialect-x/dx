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
prefix="$work/Pat's project"
cmd=$prefix/bin/dx
bash -s -- --prefix "$prefix" < "$repo/install.sh"
"$cmd" doctor | grep -Fx 'Host tools  runtime (private)'
[[ $(wc -l < "$HOME/fetches") -eq 3 ]] || exit 1
: > "$HOME/offline"
: >| "$HOME/fetches"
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

# Request new tools even though the compiler and kit digest are unchanged.
"$cmd" update --tools native --tools-from "$archives" "${pinned[@]}"
"$cmd" doctor | grep -Fx 'Host tools  native (private)'
second=$(readlink "$cmd")
host=${second%/*}/dx-tools/lib/managed
[[ $first != "$second" && $private/bin/wasmtime -ef $host/bin/wasmtime ]] || exit 1
"$cmd" run --env PATH --read-dir . path.dx | cmp - expected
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
for file in bin/wasmtime bin/wasm-tools sdk/lib/libwasmtime.a; do
  [[ $host/$file -ef $fresh/$file ]] || exit 1
done
"$cmd" upgrade "${pinned[@]}"
[[ $(readlink "$cmd") == "$third" && ! -s $HOME/fetches && ! -e $HOME/.local/bin/dx ]] || exit 1
run_report

# A matching dX archive alone cannot repair a missing runtime or SDK.
rm "$fresh/sdk/include/wasmtime.h"
"$cmd" upgrade "${pinned[@]}"
fourth=$(readlink "$cmd")
repaired=${fourth%/*}/dx-tools/lib/managed
[[ $fourth != "$third" && -s $repaired/sdk/include/wasmtime.h ]] || exit 1
rm "$repaired/bin/wasmtime"
if "$cmd" run path.dx >| out 2>| err; then exit 1; fi
grep -Fq 'Run dx upgrade' err
"$cmd" upgrade --tools runtime "${pinned[@]}"
"$cmd" doctor | grep -Fx 'Host tools  runtime (private)'
"$cmd" run --env PATH path.dx | cmp - expected
# Switch back to an explicitly selected system runtime even when the dX archive matches.
PATH="$private/bin:$PATH" "$cmd" upgrade --tools system "${pinned[@]}"
last=$(readlink "$cmd")
[[ ! -e ${last%/*}/dx-tools/lib/managed && ! -s $HOME/fetches ]] || exit 1
PATH="$private/bin:$PATH" "$cmd" doctor | grep -F "$private/bin/wasmtime"
echo 'Private host tools passed online selection, offline upgrades, repairs and guest PATH checks.'
