#!/usr/bin/env bash
# Checks literal search, folded Unicode, binary boundaries and live updates.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx search XXXXXX")
source "$repo/tests/stdio-session.sh"
cd "$work"
mkdir -p .local .claude/skills _build .checks
flags=(--compiler "$compiler")
for file in .local/test.dx _build/file.dx x.txt .claude/skills/help.md; do
  printf aaaab > "$file"
done
printf 'aaab\r\naaaaab aaaab\r🙂 aaaab\n\naaaab' > 'a b.dx'
printf 'aaaab\0' > binary
ln -s "$PWD" cycle

# Keep expected streams out of the default search roots.
check() {
  local expected=$1 diagnostic=$2 status=0
  shift 2
  "$repo/dx" search ${flags[@]+"${flags[@]}"} "$@" < .checks/in > .checks/out 2> .checks/err || status=$?
  if [[ $status != "$expected" ]]; then
    cat .checks/err >&2
    echo "Search returned $status, expected $expected" >&2
    exit 1
  fi
  cmp .checks/expected .checks/out
  if [[ -n $diagnostic ]]; then grep -Fq "$diagnostic" .checks/err
  else cmp /dev/null .checks/err
  fi
}
text_case() {
  printf %s "$1" > .checks/in
  printf %s "$2" > .checks/expected
  shift 2
  check 0 '' "$@"
}
error_case() {
  : > .checks/in
  : > .checks/expected
  check 2 "$@"
}

# A bare help flag is the term even without an explicit compiler argument.
printf 'dx --help\n' > flags.txt
(flags=(); text_case '' $'flags.txt:1:dx --help\n' --help)
rm flags.txt
text_case '' $'a b.dx:2:aaaaab aaaab\na b.dx:3:🙂 aaaab\na b.dx:5:aaaab\nx.txt:1:aaaab\n.claude/skills/help.md:1:aaaab\n' aaaab
text_case '' $'a b.dx\nx.txt\n' -l aaaab .
text_case '' $'x.txt:1:aaaab\n' aaaab x.txt
text_case $'a\n🙂🙂' $'-:2:🙂🙂\n' 🙂 -
text_case $'.*\nother' $'-:1:.*\n' '.*' -

# Shift prefixes and line endings across every vector lane.
lanes() {
  local term=$1 match=$2 i line suffix
  local ends=($'\r' $'\n' $'\r\n')
  shift 2
  : > .checks/in
  : > .checks/expected
  for ((i=0; i<32; i++)); do
    printf -v line '%*s' "$i" ''
    line=${line// /x}$match
    printf -v suffix '%*s' "$((31-i))" ''
    line+=${suffix// /y}
    printf '%s%s%s\nb\n' "$line" "${ends[i%3]}" "${term%?}" >> .checks/in
    printf -- '-:%d:%s\n' "$((3*i+1))" "$line" >> .checks/expected
  done
  check 0 '' "$@" "$term" -
}
lanes aaaab aaaaab
lanes ASSB aßB -i
lanes SSB ßb -i
printf -v punctuation '{%.0s' {1..48}
text_case "$punctuation"$'\none[\n' $'-:2:one[\n' -i '[' -

# End exactly at the first memory page and cross an output cut with malformed UTF-8.
padding=$(printf '%65530s' '' | tr ' ' x)
printf %s "$padding" > .checks/in
: > .checks/expected
check 1 '' -l needle -
text_case "needle${padding:6}" $'-\n' -l needle -
letters=$(printf '%150000s' '' | tr ' ' a)
term=${letters:0:66000}
text_case "${letters:0:100000}" $'-\n' -l "$term" -
huge=${term}🙂$term
text_case "$huge"$'\r\n'"$term" "-:1:$huge"$'\n'"-:2:$term"$'\n' "$term" -
prefix=${padding}xx
text_case "${prefix}🙂$prefix"$'\xf0\x90\x80!z' "-:1:${prefix}🙂${prefix}�!z"$'\n' x -
mkdir -p 'tree/🙂 folder'
printf '%sb' "$letters" > 'tree/🙂 folder/β'
printf aaaab > tree/z
ln -s z tree/link
text_case aaaab $'tree/z\ntree/🙂 folder/β\ntree/link\n-\n' -l aaaab ./tree// tree/link -
text_case '' $'tree/🙂 folder/β\n' -l "${letters:0:65535}" tree
text_case '' $'a b.dx\ntree/z\ntree/🙂 folder/β\nx.txt\nx.txt\n' -l aaaab . x.txt

text_case $'x\r\n🙂Straße\rSTRASSE' $'-:2:🙂Straße\n-:3:STRASSE\n' -i STRASSE -
text_case ss $'-:1:ss\n' --ignore-case ß -
text_case $'𐐨\n𐐨' $'-\n' -l -i 𐐀 -
text_case '' $'tree/z\ntree/🙂 folder/β\n' -i -l AAAAB tree
printf 'e\xcc\x81' > .checks/in
: > .checks/expected
check 1 '' -i é -
text_case $'x\r\naAßB🙂\rASSBΓ' $'-:2:aAßB🙂\n-:3:ASSBΓ\n' -i ASSB -
text_case $'🙂\nx𐐨İ!' $'-:2:x𐐨İ!\n' -i $'𐐀i\xcc\x87' -
boundary=${letters:0:65535}K😀
text_case "$boundary" "-:1:$boundary"$'\n' -i ak😀 -
broken=$'A\xe2\x82B\r\n\xed\xa0\x80\r\xf0\x90\x80'
text_case "$broken" $'-:1:A�B\n-:2:���\n-:3:�\n' -i � -
: > .checks/expected
check 1 '' � -
text_case "$broken" $'-:1:A�B\n' -i a�b -
printf 'MATCH\n\0' > .checks/in
: > .checks/expected
check 1 '' -i match -
text_case '' $'a b.dx\ntree/z\ntree/🙂 folder/β\nx.txt\n' -i -l aaaab .
text_case $'-I\n-i' $'-:2:-i\n' -- -i -
text_case --stdio $'-:1:--stdio\n' -- --stdio -
error_case absent --stdio absent
error_case 'DIR -- PATH' --stdio x.txt
error_case 'relative paths' --stdio . --
for path in - '' /x.txt; do error_case 'relative paths' --stdio . -- "$path"; done

empty='{"ok":true,"matches":[]}'
text_case $'AAAAB\r\nno results' '{"ok":true,"matches":["a b.dx","tree/z","tree/🙂 folder/β","x.txt",".claude/skills/help.md"]}'$'\n'"$empty"$'\n' -i -l --stdio
printf Straße > ./-
text_case $'STRASSE\né\n' '{"ok":true,"matches":["-:1:Straße"]}'$'\n'"$empty"$'\n' -i --stdio .
text_case aaaab '{"ok":true,"matches":["tree/z","tree/🙂 folder/β","tree/z","tree/🙂 folder/β"]}'$'\n' -l --stdio ./tree// tree
text_case aaaab '{"ok":true,"matches":["tree/z:1:aaaab","tree/z:1:aaaab"]}'$'\n' --stdio tree -- z z
text_case aaaab '{"ok":false,"diagnostic":"Cannot read tree/../x.txt"}'$'\n' --stdio tree -- ../x.txt

# An error drops partial matches and leaves the same process ready for edits.
start_timed_session 15 "$repo/dx" search "${flags[@]}" --stdio . -- x.txt live
ask() {
  printf %s "$1" >&3
  expect_line "$2" 15
}
ask $'aaaab\r' '{"ok":false,"diagnostic":"Cannot read live"}'
printf 'aaaab\r\n--stdio\n  🙂  ' > live
ask $'\naaaab\n' '{"ok":true,"matches":["x.txt:1:aaaab","live:1:aaaab"]}'
ask $'--stdio\n' '{"ok":true,"matches":["live:2:--stdio"]}'
ask $'  🙂  \n' '{"ok":true,"matches":["live:3:  🙂  "]}'
ask $'\n' '{"ok":false,"diagnostic":"Expected a nonempty search term"}'
printf 'other\r\n--stdio\n  🙂  ' > live
ask $'aaaab\n' '{"ok":true,"matches":["x.txt:1:aaaab"]}'
ask "${letters:0:65536}"$'\n' "$empty"
ask $'other\n' '{"ok":true,"matches":["live:1:other"]}'
rm live
mkdir live
printf other > live/new
ask $'other\n' '{"ok":true,"matches":["live/new:1:other"]}'
stop_session

# Reject binary input even when the NUL follows a matching line in any vector lane.
mkdir lanes
python3 -I - <<'PY'
from pathlib import Path

for i in range(64):
    data = bytearray(b'a' * 128)
    data[5] = 10
    data[64 + i] = 0
    Path('lanes', str(i)).write_bytes(data)
Path('lanes/text').write_bytes(b'aaaaa\n' + b'b' * 122)
PY
text_case aaaaa '{"ok":true,"matches":["lanes/text"]}'$'\n' -l --stdio lanes

# Compare malformed UTF-8 and escaped names against an independent JSON encoder.
quoted=$'a"\\\t🙂'
python3 -I - "$quoted" <<'PY'
import json
from pathlib import Path
import sys

def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()

def reply(matches):
    return encode(dict(ok=True, matches=matches)) + b'\n'

name = sys.argv[1]
controls = bytes(i for i in range(1, 32) if i not in (10, 13))
lead = b'hit' + b'x' * (65536 - len(encode(name)) - 7)
raw = lead + b'\xf0\x90\x80"\xed\xa0\x80\\' + controls + '\r\nhit🙂\nlast hit'.encode()
Path(name).write_bytes(raw)
lines = raw.decode(errors='replace').replace('\r\n', '\n').split('\n')
rows = [f'{name}:{i}:{line}' for i, line in enumerate(lines, 1)]
Path('.checks/expected').write_bytes(reply(rows * 2) + reply([]) + reply(['x.txt:1:aaaab']))
Path('.checks/quoted').write_bytes(reply([name]))
PY
printf 'hit\nnone\naaaab' > .checks/in
check 0 '' --stdio . -- x.txt "$quoted" "$quoted"
printf HIT > .checks/in
mv .checks/quoted .checks/expected
check 0 '' -i -l --stdio . -- "$quoted"
text_case hit '{"ok":false,"diagnostic":"Cannot read absent"}'$'\n' --stdio . -- "$quoted" absent
: > .checks/in
: > .checks/expected
check 1 '' 'no results'
error_case absent missing absent
error_case 'Usage: dx search' ''

# Cross output pages and decimal widths on both sides of a row larger than a page.
name='目录 🙂.txt'
python3 -I - "$name" <<'PY'
import json
from pathlib import Path
import sys

name = sys.argv[1]
lines = ['🙂needle'] * 10001
lines[5000] += 'x' * 65536
Path(name).write_bytes('\r\n'.join(lines).encode())
def rows_for(path):
    return [f'{path}:{i}:{line}' for i, line in enumerate(lines, 1)]

rows = rows_for('./' + name)
for output, label in [(rows_for(Path(name).absolute()), 'absolute'), (rows, 'relative')]:
    Path('.checks', label).write_bytes(('\n'.join(output) + '\n').encode())
reply = json.dumps(dict(ok=True, matches=rows), ensure_ascii=False, separators=(',', ':'))
Path('.checks/session').write_bytes((reply + '\n{"ok":true,"matches":[]}\n').encode())
PY
cp .checks/relative .checks/expected
check 0 '' needle "./$name"
printf 'needle\nabsent' > .checks/in
mv .checks/session .checks/expected
check 0 '' --stdio . -- "./$name"
: > .checks/in
mv .checks/relative .checks/expected
check 2 absent -i NEEDLE "./$name" absent
mv .checks/absolute .checks/expected
check 0 '' needle "$PWD/$name"

# Close the reader before launch so the writer sees a broken pipe deterministically.
python3 -I - "$repo/dx" search "${flags[@]}" needle "$name" <<'PY'
import os
import subprocess
import sys

reader, writer = os.pipe()
os.close(reader)
with os.fdopen(writer, 'wb') as stream:
    subprocess.run(sys.argv[1:], stdin=subprocess.DEVNULL, stdout=stream, check=True, timeout=15)
PY
# A full device loses matches, so it must not look like a reader that stopped early.
if [[ -c /dev/full ]]; then
  status=0
  "$repo/dx" search "${flags[@]}" needle "$name" </dev/null >/dev/full 2>.checks/full || status=$?
  [[ $status == 2 ]] || { echo "Expected status 2 from a full device, got $status" >&2; exit 1; }
  printf 'stdout error 51\n' | cmp - .checks/full
fi
