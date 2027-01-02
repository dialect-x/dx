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
  [[ $(tr -d '[:space:]' <out) == 16777216 ]] || false
  printf 'exit 0\nexit 0\nexit 0\n' | cmp - err
  (trap '' PIPE; run_pipeline '' "$yes_bin" x '|' "$head_bin" -n 1)
  printf 'x\n' | cmp - out
  printf 'signal 13\nexit 0\n' | cmp - err

  # Preserve empty arguments and literal shell characters and keep stderr out of the pipe.
  run_pipeline '' /usr/bin/printf '<%s><%s>\n' '' '$(false); *' '|' /bin/sh -c '/bin/cat; echo notice >&2; exit 127'
  printf '%s\n' '<><$(false); *>' | cmp - out
  printf 'notice\nexit 0\nexit 127\n' | cmp - err
  run_pipeline '' /bin/sh -c 'exit 42' '|' /bin/sh -c 'kill -TERM $$' '|' /bin/sh -c 'exit 255'
  [[ ! -s out ]] || false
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
    [[ ! -s out ]] || false
    grep -Eq '^(denied|invalid|host [0-9]+)$' err
  done
  run_pipeline '' /bin/sh -c 'echo started > marker' '|' /bin/cat '|' /bin/../bin/sh -c true
  grep -Fxq denied err
  [[ ! -e marker && ! -s out ]] || false
  run_pipeline '' /bin/sh -c 'echo started > marker' '|' cat
  grep -Fxq invalid err
  [[ ! -e marker && ! -s out ]] || false
  run_pipeline '' /bin/cat '|' '|'
  grep -Fxq invalid err
  run_pipeline '' "$sleep_bin" 30 '|' "$PWD/missing"
  grep -Fxq 'host 2' err
done

"$repo/dx" run --allow-run /bin/cat "$fixture" . /bin/cat </dev/null >out 2>err
[[ ! -s out ]] || false
grep -Fxq denied err

# Stream at the stage limit with fewer free descriptors than a full set of pipes.
chain=(/bin/cat)
for ((i=1; i<32; i++)); do chain+=('|' /bin/cat); done
(ulimit -n 48; "${timed[@]}" ./pipeline '' "${chain[@]}") <'grant/inner/project files/item' >out 2>err
cmp 'grant/inner/project files/item' out
[[ $(grep -c '^exit 0$' err) == 32 ]] || false
./pipeline '' "${chain[@]}" '|' /bin/cat </dev/null >out 2>err
grep -Fxq large err
[[ ! -s out ]] || false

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
[[ ! -s err ]] || false
ps -A -o ppid= | awk -v host="$host" '$1 == host { found=1 } END { exit found }'
exec 9>&-
wait "$host"
host=
echo 'Verified pipeline streaming, grants, stage statuses and partial launch cleanup'

# Read one header without losing the next child's input to the WASI read buffer.
header=$repo/tests/fixtures/cli/input-record.dx
"$repo/dx" build --allow-run /bin/cat "$header" --format native -o header
printf 'abc\n' >record
head -c 65536 /dev/zero >payload
printf '\377\nrest' >>payload
cat payload >>record
{ cat payload; printf abc; } >expected
for format in run native; do
  if [[ $format == run ]]; then
    command=("$repo/dx" run --allow-run /bin/cat "$header")
  else
    command=(./header)
  fi
  read_header() {
    "${timed[@]}" "${command[@]}" "$@" >out 2>err
  }
  read_header invalid <record
  grep -Fxq 'complete 3' err
  cmp expected out
  cat record | read_header
  cmp expected out
  printf '\377x\000abc' | read_header nul
  printf 'abc\377x' | cmp - out
  grep -Fxq 'complete 2' err
  printf 'eof' | read_header
  grep -Fxq 'last 3' err
  printf eof | cmp - out
  read_header empty </dev/null
  grep -Fxq end err
  [[ ! -s out ]] || false
  printf '\nnext' | read_header empty
  grep -Fxq 'complete 0' err
  printf next | cmp - out
  printf 'abcdtail\n' | read_header
  grep -Fxq overflow err
  printf 'tail\n' | cmp - out
  read_header <.
  grep -Eq '^host [1-9][0-9]*$' err
  [[ ! -s out ]] || false

  # Keep the writer open until the guest has announced its record.
  mkfifo "record-$format"
  exec 9<>"record-$format"
  "${timed[@]}" "${command[@]}" <"record-$format" 9>&- >out 2>"status-$format" &
  host=$!
  printf 'id\n' >&9
  for ((i=0; i<300; i++)); do
    if [[ -s status-$format ]] || ! kill -0 "$host" 2>/dev/null; then break; fi
    sleep 0.02
  done
  grep -Fxq 'complete 2' "status-$format"
  printf 'later' >&9
  exec 9>&-
  wait "$host"
  host=
  printf 'laterid' | cmp - out
done
# Grow past the first memory page and accept the full inclusive bound.
{ head -c 1048576 /dev/zero; printf '\377ok'; } | read_header binary
grep -Fxq 'complete 1048576' err
{ printf ok; head -c 1048576 /dev/zero; } | cmp - out
echo 'Verified exact stdin handoff, record boundaries and open writers'

# Check per-stage edits in both the launcher and an independently packaged native command.
planned=$repo/tests/fixtures/cli/pipeline-stages.dx
export DX_SENT=original DX_REMOVE=retained
base='inner/project files'
folder="$PWD/grant/$base"
target="$folder/report file"
printf old > "$work/preexisting"
ln -s "$work/preexisting" "$folder/linked"
ln -s "$work" "$folder/through"
mkdir "$folder/output files"
mkfifo "$folder/fifo"
{
  printf 'abc\000'
  "$head_bin" -c 16777208 /dev/zero
  printf '\377end'
} > "$folder/input bytes"
plans=(--write-dir "$PWD/grant" --env DX_SENT --env DX_REMOVE --allow-run /bin/sh --allow-run /bin/cat --allow-run "$sleep_bin"
  --allow-run "$yes_bin" --allow-run "$head_bin" --allow-run /usr/bin/printenv --allow-run /usr/bin/tr)
{ printf '\377\000in'; head -c 262136 /dev/zero; printf 'end\000'; } >capture-in
"$repo/dx" build "${plans[@]}" "$planned" --format native -o staged
for format in run native; do
  if [[ $format == run ]]; then
    command=("$repo/dx" run "${plans[@]}" "$planned")
  else
    command=(./staged)
  fi
  # Each byte sent to the two streams has a distinct destination in the two orders.
  printf stale > "$target"
  run_pipeline combined "$base" 'report file'
  [[ ! -s out && ! -s err ]] || false
  printf ABx | cmp - "$target"
  run_pipeline separate "$base" 'report file'
  printf x | cmp - out
  [[ ! -s err ]] || false
  printf AB | cmp - "$target"
  run_pipeline append "$base" 'report file'
  [[ ! -s out && ! -s err ]] || false
  printf ABABx | cmp - "$target"
  run_pipeline append "$base" "output files/$format file"
  [[ ! -s out && ! -s err ]] || false
  printf ABx | cmp - "$folder/output files/$format file"

  # Opening the same path twice gives independent offsets and each earlier truncate still happens.
  printf keep > "$folder/discarded"
  run_pipeline independent "$base" 'report file'
  [[ ! -s out && ! -s err && -f "$folder/discarded" && ! -s "$folder/discarded" ]] || false
  printf xB | cmp - "$target"

  run_pipeline environment '' 'nightly build 🌱'
  printf '%s\n' '<nightly build 🌱><first=stage><><unset><unset>' '<unset><original><unset><retained><unset>' | cmp - out
  [[ ! -s err ]] || false
  run_pipeline statuses '' unused
  [[ ! -s out && ! -s err ]] || false

  # A replacement in the middle must close the original writer so the last stage sees EOF.
  for action in copy redirect; do
    run_pipeline "$action" "$base" 'output files/binary result'
    [[ ! -s out && ! -s err ]] || false
    cmp "$folder/input bytes" "$folder/output files/binary result"
  done
  run_pipeline input '' "$base/report file"
  printf xB | cmp - out
  [[ ! -s err ]] || false

  printf 'caller\n' | run_pipeline order '' "$base/report file"
  printf 'xBA\000Bcaller\n' | cmp - out
  [[ ! -s err ]] || false
  run_pipeline limit '' ''
  { printf '\377'; "$head_bin" -c 1048525 /dev/zero; printf A; } | cmp - out
  [[ ! -s err ]] || false
  (trap '' PIPE; run_pipeline supplied "$yes_bin" "$head_bin")
  printf '\000\377\303\251\n\000\n' | cmp - out
  [[ ! -s err ]] || false

  # Inspect the captured bytes only after the guest checked every status.
  run_pipeline report '' ''
  printf 'TWO WORDS\n' | cmp - out
  [[ ! -s err ]] || false
  run_pipeline file "$base" 'capture file'
  printf x | cmp - out
  printf AB | cmp - "$folder/capture file"
  [[ ! -s err ]] || false
  run_pipeline bytes '' '' <capture-in
  cmp capture-in out
  [[ ! -s err ]] || false
  (trap '' PIPE; run_pipeline line "$yes_bin" "$head_bin")
  printf 'x\n' | cmp - out
  [[ ! -s err ]] || false

  # A later denied command or invalid path must prevent the first stage from truncating anything.
  printf safe > "$folder/untouched"
  run_pipeline denied "$base" unused
  [[ ! -s out && ! -s err ]] || false
  for path in '..' '../other' 'output files/../bad' 'linked' 'output files' 'fifo'; do
    run_pipeline write "$base" "$path"
    [[ ! -s out && ! -s err ]] || false
  done
  for path in '/absolute' '' '.' 'output files/'; do
    run_pipeline invalid "$base" "$path"
    [[ ! -s out && ! -s err ]] || false
  done
  run_pipeline parent "$base" 'through/preexisting'
  [[ ! -s out && ! -s err ]] || false
  run_pipeline read "$base" 'linked'
  [[ ! -s out && ! -s err ]] || false
  printf safe | cmp - "$folder/untouched"
  printf old | cmp - "$work/preexisting"
done

"$repo/dx" run --allow-run /bin/cat --read-dir "$PWD/grant" "$planned" input "$base" 'input bytes' >out
cmp out "$folder/input bytes"
"$repo/dx" run --allow-run /bin/cat --read-dir "$PWD/grant" "$planned" read-only "$base" 'report file'
printf xB | cmp - "$target"
"$repo/dx" run --allow-run /bin/cat "$planned" no-grant '' 'preexisting'

# Repeated opens must fit with few descriptors available and with an inherited stream closed.
(ulimit -n 48; "${timed[@]}" ./staged replace "$base" 'report file' <&-) >out 2>err
[[ ! -s out ]] || false
printf x | cmp - err
printf AB | cmp - "$target"

# Count children while the same host stays alive after repeated failures under a low descriptor limit.
check_stage_cleanup() {
  local gate="stage-gate-$1" state="stage-state-$1" diagnostics="stage-error-$1"
  mkfifo "$gate"
  exec 9<>"$gate"
  (ulimit -n 48; exec ./staged "$@") <"$gate" 9>&- >"$state" 2>"$diagnostics" &
  host=$!
  for ((i=0; i<500; i++)); do
    if [[ -s $state ]] || ! kill -0 "$host" 2>/dev/null; then break; fi
    sleep 0.02
  done
  printf ready | cmp - "$state"
  [[ ! -s $diagnostics ]] || false
  ps -A -o ppid= | awk -v host="$host" '$1 == host { found=1 } END { exit found }'
  exec 9>&-
  wait "$host"
  host=
}
check_stage_cleanup partial '' "$sleep_bin"
[[ -f grant/started ]] || false
check_stage_cleanup overflow "$sleep_bin" "$yes_bin"
echo 'Verified stage environments, ordered stream actions, file grants and open failure cleanup'
echo 'Verified bounded capture, ordered statuses, stream routing and overflow cleanup'
