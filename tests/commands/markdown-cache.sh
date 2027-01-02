#!/usr/bin/env bash
# Checks independent invalidation of two saved fences and an imported helper.
set -euCo pipefail
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-markdown-cache.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
cat > guide.md <<'MD'
~~~dx
(import helper)
(test "imported" (= (helper/value) 42))
~~~
~~~dx
(test "local" (= 1 1))
~~~
MD
printf '%s\n' '(export/fn value [] i32/T 42)' > helper.dx
touch -t 202001010000 guide.md helper.dx
"$repo/dx" test --jobs 2 guide.md > initial
grep -Fxq '2 passed, 0 failed, 0 file errors' initial

# Pin both files so a replaced entry cannot reuse its old inode.
shopt -s nullglob
records=(cache/{,explicit/}{,portable/}dx-test-v1/*.wasm cache/dx-tests-v4/*.bin)
[[ ${#records[@]} == 2 ]] || false
ln "${records[0]}" first
ln "${records[1]}" second
sed 's/(= 1 1)/(= 1 2)/' guide.md > changed
touch -r guide.md changed
mv changed guide.md
status=0
"$repo/dx" test --jobs 1 guide.md > edited 2> edited.err || status=$?
[[ $status == 1 ]] || false
grep -Fxq '1 passed, 1 failed, 0 file errors' edited
grep -Fq 'guide.md:6:15: FAIL local' edited.err
if [[ first -ef ${records[0]} ]]; then
  imported=${records[0]} local_record=${records[1]}
  [[ ! second -ef $local_record ]] || false
else
  imported=${records[1]} local_record=${records[0]}
  [[ second -ef $imported ]] || false
fi
if [[ $imported == *.wasm ]]; then
  grep -Fxq helper.dx "${imported%.wasm}.inputs"
  [[ -f ${local_record%.wasm}.inputs ]] || false
  if grep -Fxq helper.dx "${local_record%.wasm}.inputs"; then exit 1; fi
fi
ln "$local_record" local-after
ln "$imported" imported-before

sed 's/42/41/' helper.dx > changed
touch -r helper.dx changed
mv changed helper.dx
status=0
"$repo/dx" test --jobs 2 guide.md > final 2> final.err || status=$?
[[ $status == 1 ]] || false
grep -Fxq '0 passed, 2 failed, 0 file errors' final
grep -Fq 'guide.md:3:18: FAIL imported' final.err
grep -Fq 'guide.md:6:15: FAIL local' final.err
[[ local-after -ef $local_record && -f $imported && ! imported-before -ef $imported ]] || false
