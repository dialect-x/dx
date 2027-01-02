#!/usr/bin/env bash
# Exercises the process pipeline through the launcher and the native command.
set -euo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-pipeline.XXXXXXXX")
host=
cleanup() {
  if [[ -n $host ]]; then kill "$host" 2>/dev/null || :; wait "$host" 2>/dev/null || :; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cd "$work"
export DX_CACHE_DIR="$work/cache" DX_SENT=visible DX_HIDDEN=hidden
timed=(timeout 10)
if [[ $OSTYPE == darwin* ]]; then
  timed=(perl -e 'alarm 10; exec { $ARGV[0] } @ARGV; exit 125')
fi
fixture=$repo/tests/fixtures/cli/pipeline.dx
sleep_bin=$(type -P sleep)
head_bin=$(type -P head)
wc_bin=$(type -P wc)
yes_bin=$(type -P yes)
mkdir -p 'grant/inner/project files'
printf 'selected\000file\n' > 'grant/inner/project files/item'
ln -s "$PWD" grant/outside
flags=(--read-dir "$PWD/grant" --env DX_SENT)
for program in /bin/sh /bin/cat /usr/bin/printf "$head_bin" "$wc_bin" "$yes_bin" "$sleep_bin" "$PWD/missing"; do
  flags+=(--allow-run "$program")
done
"$repo/dx" build "${flags[@]}" "$fixture" --format native -o pipeline
for format in run native; do
  if [[ $format == run ]]; then
    command=("$repo/dx" run "${flags[@]}" "$fixture")
  else
    command=(./pipeline)
  fi
  run_pipeline() {
    "${timed[@]}" "${command[@]}" "$@" >out 2>err
  }
  # Send more bytes than fit in a pipe without passing them through the guest.
  run_pipeline '' "$head_bin" -c 16777216 /dev/zero '|' /bin/cat '|' "$wc_bin" -c
  [[ $(tr -d '[:space:]' <out) == 16777216 ]]
  printf 'exit 0\nexit 0\nexit 0\n' | cmp - err
  (trap '' PIPE; run_pipeline '' "$yes_bin" x '|' "$head_bin" -n 1)
  printf 'x\n' | cmp - out
  printf 'signal 13\nexit 0\n' | cmp - err

  # Preserve empty arguments and literal shell characters and keep stderr out of the pipe.
  run_pipeline '' /usr/bin/printf '<%s><%s>\n' '' '$(false); *' '|' /bin/sh -c '/bin/cat; echo notice >&2; exit 127'
  printf '%s\n' '<><$(false); *>' | cmp - out
  printf 'notice\nexit 0\nexit 127\n' | cmp - err
  run_pipeline '' /bin/sh -c 'exit 42' '|' /bin/sh -c 'kill -TERM $$' '|' /bin/sh -c 'exit 255'
  [[ ! -s out ]]
  printf 'exit 42\nsignal 15\nexit 255\n' | cmp - err

  # Each stage sees the same directory and only the granted environment.
  run_pipeline 'inner/project files' /bin/sh -c 'printf "%s %s " "$DX_SENT" "${DX_HIDDEN-unset}"; /bin/cat item' '|' \
    /bin/sh -c 'printf "%s %s " "$DX_SENT" "${DX_HIDDEN-unset}"; /bin/cat; /bin/cat item'
  { printf 'visible unset visible unset '; cat 'grant/inner/project files/item' 'grant/inner/project files/item'; } | cmp - out
  printf 'exit 0\nexit 0\n' | cmp - err
  run_pipeline . /bin/cat 'inner/project files/item'
  cmp 'grant/inner/project files/item' out
  printf 'exit 0\n' | cmp - err
  run_pipeline '' /bin/cat '|' /bin/cat <'grant/inner/project files/item'
  cmp 'grant/inner/project files/item' out
  run_pipeline '' /usr/bin/printf ready '|' /bin/cat <&-
  printf ready | cmp - out
  for bad in '..' 'inner/../inner' 'outside' /; do
    run_pipeline "$bad" /bin/sh -c 'echo started'
    [[ ! -s out ]]
    grep -Eq '^(denied|invalid|host [0-9]+)$' err
  done
  run_pipeline '' /bin/sh -c 'echo started > marker' '|' /bin/cat '|' /bin/../bin/sh -c true
  grep -Fxq denied err
  [[ ! -e marker && ! -s out ]]
  run_pipeline '' /bin/sh -c 'echo started > marker' '|' cat
  grep -Fxq invalid err
  [[ ! -e marker && ! -s out ]]
  run_pipeline '' /bin/cat '|' '|'
  grep -Fxq invalid err
  run_pipeline '' "$sleep_bin" 30 '|' "$PWD/missing"
  grep -Fxq 'host 2' err
done

"$repo/dx" run --allow-run /bin/cat "$fixture" . /bin/cat </dev/null >out 2>err
[[ ! -s out ]]
grep -Fxq denied err

# Stream at the stage limit with fewer free descriptors than a full set of pipes.
chain=(/bin/cat)
for ((i=1; i<32; i++)); do chain+=('|' /bin/cat); done
(ulimit -n 48; "${timed[@]}" ./pipeline '' "${chain[@]}") <'grant/inner/project files/item' >out 2>err
cmp 'grant/inner/project files/item' out
[[ $(grep -c '^exit 0$' err) == 32 ]]
./pipeline '' "${chain[@]}" '|' /bin/cat </dev/null >out 2>err
grep -Fxq large err
[[ ! -s out ]]

# Keep the host alive so both leaked descriptors and unreaped stages are observable.
mkfifo gate
exec 9<>gate
(ulimit -n 48; exec ./pipeline :repeat "$sleep_bin" 30 '|' /bin/cat '|' "$PWD/missing") <gate 9>&- >state 2>err &
host=$!
for ((i=0; i<300; i++)); do
  if [[ -s state ]] || ! kill -0 "$host" 2>/dev/null; then break; fi
  sleep 0.02
done
grep -Fxq ready state
[[ ! -s err ]]
ps -A -o ppid= | awk -v host="$host" '$1 == host { found=1 } END { exit found }'
exec 9>&-
wait "$host"
host=
echo 'Verified pipeline streaming, grants, stage statuses and partial launch cleanup'
