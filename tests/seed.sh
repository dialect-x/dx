#!/usr/bin/env bash
# Exercises seed publication with a local release and no Node runtime.
set -euCo pipefail
unset CDPATH
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory seed)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{tools,bin}
cp "$repo/tools/seed.sh" "$work/tools/"
cp "$1" "$work/dx.wasm"
cd "$work"
if type -P sha256sum >/dev/null; then sha256sum dx.wasm > checksum
else shasum -a 256 dx.wasm > checksum
fi
read -r digest name < checksum
printf 'v1.2.3 %s\n' "$digest" > tools/seed.txt
printf '%s\n' '#!/bin/sh' 'exit 91' > bin/node
cat > bin/curl <<'CURL'
#!/usr/bin/env bash
set -eu
base=https://github.com/dialect-x/dx/releases
echo "$4" >> requests
case $4 in
  "$base/download/v1.2.3/dx.wasm"|"$base/latest/download/dx.wasm")
    case ${failure-} in
      download) echo partial; exit 22 ;;
      corrupt) echo incomplete; exit 0 ;;
    esac
    if [[ -n ${peer-} ]]; then
      touch "$ready"
      for ((i=0; i<500; i++)); do
        if [[ -e $peer ]]; then break; fi
        sleep 0.01
      done
      [[ -e $peer ]] || exit 90
    fi
    cat dx.wasm ;;
  "$base/latest/download/dx.wasm.sha256")
    case ${failure-} in
      checksum) exit 22 ;;
      name) sed 's/dx.wasm/other.wasm/' checksum ;;
      *) cat checksum ;;
    esac ;;
  *) exit 92 ;;
esac
CURL
chmod +x bin/{curl,node}
export PATH="$PWD/bin:$PATH"
# An exported CDPATH makes cd print the directory it finds.
export CDPATH=.
reject_seed() {
  local expected=$1 status=0
  shift
  tools/seed.sh "$@" >| output 2>| error || status=$?
  if [[ $status != "$expected" || -s output || -e failed.wasm ]]; then
    printf 'Expected seed failure %s without output but got status %s for %s\n' "$expected" "$status" "$*" >&2
    cat output error >&2
    exit 1
  fi
}
reject_seed 2 --latest
mkdir directory
ln -s absent dangling
for target in dx.wasm directory dangling; do
  reject_seed 1 "$target"
  grep -Fq 'Output already exists' error
done
[[ ! -e requests && -L dangling && ! -e absent ]] || exit 1
failure=download reject_seed 22 failed.wasm
failure=corrupt reject_seed 1 failed.wasm
grep -Fq 'checksum mismatch' error
tools/seed.sh >/dev/null
cmp dx.wasm lib/dx.wasm
[[ $(wc -l < requests) -eq 3 ]] || exit 1
for reason in download checksum; do failure=$reason reject_seed 22 --latest failed.wasm; done
for reason in corrupt name; do
  failure=$reason reject_seed 1 --latest failed.wasm
  grep -Fq 'checksum mismatch' error
done
tools/seed.sh --latest 'release candidate.wasm' >/dev/null
cmp dx.wasm 'release candidate.wasm'

# Both downloads pass the initial existence check before either can publish.
ready=a peer=b tools/seed.sh 'new lib/command.wasm' > first 2> first-error &
first=$!
ready=b peer=a tools/seed.sh 'new lib/command.wasm' > second 2> second-error &
second=$!
a=0 b=0
wait "$first" || a=$?
wait "$second" || b=$?
[[ -f a && -f b && ( $a:$b == 0:1 || $a:$b == 1:0 ) ]] || exit 1
cmp dx.wasm 'new lib/command.wasm'
[[ -z $(find . -name '.seed-*' -print -quit) ]] || exit 1
