#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx config XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
root="$PWD/configs"
mkdir "$root"
grant=(--dir "$root::.")
runner=(wasmtime run)
if command -v timeout >/dev/null; then runner=(timeout 15 wasmtime run); fi
: > empty

# Check both streams as bytes, including final newlines.
run() {
  local expected=$1 stdout=$2 stderr=$3 module=$4 status=0
  shift 4
  "${runner[@]}" ${grant[@]+"${grant[@]}"} "$PWD/$module.wasm" "$@" </dev/null >out 2>err || status=$?
  if [[ $status != "$expected" ]]; then
    cat err >&2
    echo "$module $* returned $status, expected $expected" >&2
    exit 1
  fi
  cmp "$stdout" out
  cmp "$stderr" err
}

progress() {
  printf '{"event":"progress","phase":"%s","processed":%d,"failed":%d}\n' "$@"
}

"$repo/dx" build "$repo/app/check-directory.dx" -o check.wasm
run 0 empty empty check
valid='{"host":"localhost","port":8080}'
invalid='{"host":"","port":-1}'
config="{\"servers\":[$valid]}"
for name in .hidden node_modules _build a clean; do
  mkdir "$root/$name"
  if [[ $name == clean ]]; then
    printf %s "$config" > "$root/$name/config.json"
  else
    printf '{' > "$root/$name/config.json"
  fi
done
printf '{"servers":[%s,%s]}' "$valid" "$invalid" > "$root/z.json"
printf '{\xff' > "$root/b.json"
printf '{}' > "$root/a.json"
printf '{"servers":[]}' > "$root/"$'a/quoted"\n.json'
printf '{' > "$root/.ignored.json"
printf '{' > "$root/wrong.txt"
ln -s z.json "$root/alias.json"
ln -s .. "$root/a/loop"
run 0 empty empty check --json clean
cat > failures <<'JSON'
{"event":"failure","phase":"check","file":"a/config.json","issues":[{"path":[],"reason":"invalid JSON at offset 1"}],"truncated":false}
{"event":"failure","phase":"check","file":"a/quoted\"\n.json","issues":[{"path":["servers"],"reason":"expected at least one server"}],"truncated":false}
{"event":"failure","phase":"check","file":"a.json","issues":[{"path":["servers"],"reason":"missing field"}],"truncated":false}
{"event":"failure","phase":"check","file":"b.json","issues":[{"path":[],"reason":"invalid UTF-8 at byte 1"}],"truncated":false}
{"event":"failure","phase":"check","file":"z.json","issues":[{"path":["servers",1,"host"],"reason":"expected a nonempty host"},{"path":["servers",1,"port"],"reason":"expected a port from 1 through 65535"}],"truncated":false}
JSON
run 1 empty failures check --json
progress check 6 5 >> failures
run 1 empty failures check --progress --json
echo 'check: 1 processed, 0 failed' > clean
run 0 empty clean check --progress clean
cat > plain <<'TEXT'
"a/config.json": invalid JSON at offset 1
"a/quoted\"\n.json": $["servers"]: expected at least one server
"a.json": $["servers"]: missing field
"b.json": invalid UTF-8 at byte 1
"z.json": $["servers"][1]["host"]: expected a nonempty host
"z.json": $["servers"][1]["port"]: expected a port from 1 through 65535
TEXT
run 1 empty plain check
listing_error() {
  printf '{"event":"failure","phase":"check","file":"%s","issues":[{"path":[],"reason":"cannot list directory, I/O error %d"}],"truncated":false}\n' "$@"
}
listing_error missing 44 > missing
run 1 empty missing check --json missing
listing_error . 8 > denied
(grant=(); run 1 empty denied check --json)

"$repo/dx" build "$repo/app/format-json.dx" -o formatter.wasm
target=$root/0.json
stage=$target.dx-stage
printf '%s\r\n' '{"x":1.00e2,"x":"\u0061"}' > original
cp original "$target"
cat > formatted <<'JSON'
{
  "x": 1.00e2,
  "x": "\u0061"
}
JSON
cat > scan-errors <<'TEXT'
"a/config.json": invalid JSON at UTF-16 offset 1
"b.json": invalid UTF-8 at byte 1
TEXT
run 1 empty scan-errors formatter --write
cat > blocked <<'JSON'
{"event":"failure","phase":"scan","file":"a/config.json","issues":[{"path":[],"reason":"invalid JSON at UTF-16 offset 1"}],"truncated":false}
{"event":"failure","phase":"scan","file":"b.json","issues":[{"path":[],"reason":"invalid UTF-8 at byte 1"}],"truncated":false}
JSON
progress scan 7 2 >> blocked
run 1 empty blocked formatter --write --progress --json
cmp original "$target"
printf '%s\n' 'format-json: --check and --write cannot be combined' "Try 'format-json --help' for usage." > usage
run 2 empty usage formatter --write --check
rm "$root/a/config.json" "$root/b.json"
cat > preview <<'JSON'
"0.json"
{
  "x": 1.00e2,
  "x": "\u0061"
}
"a/quoted\"\n.json"
{
  "servers": []
}
"a.json"
{}
"clean/config.json"
{
  "servers": [
    {
      "host": "localhost",
      "port": 8080
    }
  ]
}
"z.json"
{
  "servers": [
    {
      "host": "localhost",
      "port": 8080
    },
    {
      "host": "",
      "port": -1
    }
  ]
}
JSON
grep '^"' preview > paths
run 0 preview empty formatter
progress scan 5 0 > scanned
run 0 preview scanned formatter --progress --json
echo 'scan: 5 processed, 0 failed' > summary
run 0 preview summary formatter --progress
run 1 paths empty formatter --check
cmp original "$target"

# Preserve both files when the staging path is already occupied.
printf occupied > "$stage"
echo '"0.json": cannot create stage (errno 20)' > occupied
run 1 empty occupied formatter -w
cp scanned conflict
echo '{"event":"failure","phase":"write","file":"0.json","issues":[{"path":[],"reason":"cannot create stage (errno 20)"}],"truncated":false}' >> conflict
progress write 1 1 >> conflict
run 1 empty conflict formatter --write --json --progress
printf occupied | cmp - "$stage"
cmp original "$target"
rm "$stage"
cp scanned written
progress write 5 0 >> written
run 0 empty written formatter --write --json --progress
cmp formatted "$target"
[[ ! -e $stage ]] || exit 1
printf '{' | cmp - "$root/.ignored.json"

# A second write must preserve the original inode and leave the stage alone.
ln "$target" before
printf 'still occupied' > "$stage"
run 0 empty empty formatter --check
run 0 empty empty formatter -w
cp scanned unchanged
progress write 0 0 >> unchanged
run 0 empty unchanged formatter --write --json --progress
[[ before -ef $target ]] || exit 1
cmp formatted "$target"
printf 'still occupied' | cmp - "$stage"

mkdir "$root/batch"
for ((i=0; i<100; i++)); do printf %s "$config" > "$root/batch/$i.json"; done
progress check 100 0 > batch
run 0 empty batch check --json --progress batch
printf %s "$config" > "$root/batch/z.json"
progress check 101 0 >> batch
run 0 empty batch check --json --progress batch
