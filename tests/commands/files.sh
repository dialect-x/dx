#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-files.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
arg=$(printf 'λ%.0s' {1..35000})
# The first 4096-byte read ends inside the emoji.
# Include binary bytes as well.
{ printf 'a%.0s' {1..4095}; printf '🙂%s\0\377' "$arg"; } > pipeline-input
check_pipeline() {
  cat pipeline-input | "$@" > out
  cmp pipeline-input out
  "$@" < /dev/null > out
  [[ ! -s out ]] || exit 1
}
check_pipeline "$repo/dx" run "$repo/tests/fixtures/cli/copy.dx"
status=0
"$repo/dx" run "$repo/tests/fixtures/cli/copy.dx" first second < pipeline-input > out || status=$?
[[ $status == 2 && ! -s out ]] || exit 1
"$repo/dx" build "$repo/tests/fixtures/cli/copy.dx" -o copy.wasm
check_pipeline wasmtime run -W gc=y,function-references=y,tail-call=y copy.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$repo/tests/fixtures/cli/copy.dx" --format native -o copy-command
  check_pipeline env -i PATH=/nonexistent ./copy-command
fi

# The first range starts inside the emoji and continues into a second transfer page.
mkdir ranges
cp pipeline-input ranges/input
ln -s input ranges/link
cat > range.dx <<'DX'
(import std/cli)

(fn write-range [(offset i32/T) (count i32/T)] unit/T
  (match (cli/read-file-range "link" (i64/from-i32 offset) count)
    ((Ok bytes) (cli/write-bytes bytes))
    ((Err _) (cli/exit 1))))

(fn main [] unit/T
  (do
    (match (cli/read-file-range-at 3 "link" (i64/from-i32 0) 1 :follow false)
      ((Ok _) (cli/exit 2)) ((Err _) ()))
    (write-range 4096 65523)
    (write-range 74099 10)
    (write-range 75000 1)))
DX
dd if=pipeline-input bs=1 skip=4096 count=65523 > expected-range 2> dd-log
printf '\000\377' >> expected-range
"$repo/dx" build range.dx -o range.wasm
wasmtime run --dir ranges::. range.wasm | cmp - expected-range
if [[ ${1-} == --native ]]; then
  "$repo/dx" run --read-dir ranges range.dx | cmp - expected-range
  "$repo/dx" build --read-dir ranges range.dx --format native -o range
  env -i PATH=/nonexistent ./range | cmp - expected-range
fi

# Relay arbitrary bytes without adding a newline or mixing streams.
cat > diagnostic.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/read-stdin-bytes 131072)
    ((Ok bytes) (do (cli/write-bytes (byte-array/literal 65)) (cli/write-stderr-bytes bytes)))
    (_ (cli/exit 2))))
DX
check_diagnostic() {
  "$@" < pipeline-input > out 2> err
  printf A | cmp - out
  cmp pipeline-input err
  "$@" < /dev/null > out 2> err
  printf A | cmp - out
  [[ ! -s err ]] || exit 1
}
check_diagnostic "$repo/dx" run diagnostic.dx
"$repo/dx" build diagnostic.dx -o diagnostic.wasm
check_diagnostic wasmtime run -W gc=y,function-references=y,tail-call=y diagnostic.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build diagnostic.dx --format native -o diagnostic-command
  check_diagnostic env -i PATH=/nonexistent ./diagnostic-command
fi
# File-backed stdin gives a full first chunk.
# An error leaves the second chunk unread.
cat > stop.dx <<'DX'
(import std/cli)
(import std/result)
(fn main [] unit/T
  (match (cli/fold-stdin 17 (lambda [acc chunk] (variant result/T Err (+ acc (byte-array/length chunk)))))
    ((Err code) (match (cli/read-bytes)
      ((Ok rest) (if (and (= code 4113) (= (byte-array/length rest) 1)) () (cli/exit 1)))
      (_ (cli/exit 2))))
    (_ (cli/exit 3))))
DX
head -c 4097 pipeline-input > stop-input
"$repo/dx" run stop.dx < stop-input
{ printf 'a%.0s' {1..4095}; printf '🙂%s' "$arg"; } > unicode-input
"$repo/dx" build "$repo/tests/fixtures/cli/utf8-length.dx" -o length.wasm
measure=(wasmtime run -W gc=y,function-references=y,tail-call=y length.wasm)
[[ $("${measure[@]}" < unicode-input) == 39097 ]] || exit 1
printf '\360\237' >> unicode-input
status=0
"${measure[@]}" < unicode-input > out 2> err || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
grep -Fxq 'Invalid UTF-8 at byte 74099' err
cat > write-file.dx <<'DX'
(import std/cli)
(import std/text)
(fn fill [(data byte-array/T) (i i32/T)] byte-array/T
  (if (= i (byte-array/length data)) data
    (do (byte-array/set data i (i32/& i 255)) (fill data (+ i 1)))))
(fn main [] unit/T
  (let/* [(args (cli/args))
    (size (match (text/parse-i32 (array/get args 1)) ((Some n) n) (_ (trap))))]
    (match (cli/write-file (array/get args 0) (fill (byte-array/repeat 0 size) 0))
      ((Ok _) ())
      ((Err errno) (cli/exit errno)))))
DX
mkdir 'write dir'
cat > overwrite.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/overwrite-file-at 3 "existing" (byte-array/literal 65))
    ((Ok _) ())
    ((Err code) (cli/exit code))))
DX
"$repo/dx" build overwrite.dx -o overwrite.wasm
overwrite_existing() { wasmtime run --dir 'write dir::.' overwrite.wasm; }
if overwrite_existing; then exit 1; fi
[[ ! -e 'write dir/existing' ]] || exit 1
printf original > 'write dir/target'
ln -s target 'write dir/existing'
if overwrite_existing; then exit 1; fi
[[ $(<'write dir/target') == original ]] || exit 1
rm 'write dir/existing'
ln 'write dir/target' 'write dir/existing'
overwrite_existing
[[ $(<'write dir/target') == A ]] || exit 1
cat > create-new.dx <<'DX'
(import std/cli)
(fn main [] unit/T
  (match (cli/with-create-new "created" (lambda [(writer cli/Writer)]
    (cli/write-chunk writer (byte-array/repeat 90 3))))
    ((Ok _) ())
    ((Err e) (cli/exit e))))
DX
"$repo/dx" build create-new.dx -o create-new.wasm
create_new() { wasmtime run --dir 'write dir::.' create-new.wasm; }
create_new
printf ZZZ > expected-created
cmp expected-created 'write dir/created'
printf original > 'write dir/created'
status=0
create_new || status=$?
[[ $status == 20 ]] || exit 1
printf original > expected-created
cmp expected-created 'write dir/created'
check_writer() {
  local destination='write dir/δ'
  for size in 8201 17 0; do
    "$@" 'δ' "$size"
    python3 -c 'import pathlib, sys; n = int(sys.argv[2]); assert pathlib.Path(sys.argv[1]).read_bytes() == (bytes(range(256)) * (n // 256 + 1))[:n]' "$destination" "$size"
  done
}
"$repo/dx" build write-file.dx -o write-file.wasm
wasmtime run --dir 'write dir::.' copy.wasm 'copied' < pipeline-input
cmp pipeline-input 'write dir/copied'
wasmtime run --dir 'write dir::.' copy.wasm 'copied' < /dev/null
[[ ! -s 'write dir/copied' ]] || exit 1
check_writer wasmtime run --dir 'write dir::.' write-file.wasm
if [[ ${1-} == --native ]]; then
  # Pass the module independently of binary stdin and script arguments.
  sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  mkdir -p 'test sdk/lib'
  ln -s "$sdk/include" 'test sdk/include'
  for library in libwasmtime.so libwasmtime.dylib libwasmtime.a; do
    [[ -f $sdk/lib/$library ]] || continue
    ln -s "$sdk/lib/$library" "test sdk/lib/$library"
    WASMTIME_C_API="$work/test sdk" "$repo/dx" run --write-dir 'write dir' \
      "$repo/tests/fixtures/cli/copy.dx" "$library.out" < pipeline-input
    cmp pipeline-input "write dir/$library.out"
    unlink "test sdk/lib/$library"
  done
  "$repo/dx" run --write-dir 'write dir' write-file.dx from-source 1
  [[ $(wc -c < 'write dir/from-source') -eq 1 ]] || exit 1
  "$repo/dx" build --write-dir 'write dir' write-file.dx --format native -o writer
  check_writer env -i PATH=/nonexistent ./writer
  printf 'original' > 'write dir/saved'
  if "$repo/dx" run --read-dir 'write dir' write-file.dx saved 2; then exit 1; fi
  [[ $(cat 'write dir/saved') == original ]] || exit 1
  if ./writer ../outside-write 1; then exit 1; fi
  [[ ! -e outside-write ]] || exit 1
fi
if [[ ${1-} == --native ]]; then
  mkdir 'input dir'
  cp pipeline-input 'input dir/λ🙂'
  touch 'input dir/empty'
  ln -s ../pipeline-input 'input dir/outside'
  check_files() {
    "$@" 'λ🙂' > out
    cmp pipeline-input out
    "$@" empty > out
    [[ ! -s out ]] || exit 1
    for path in missing ../pipeline-input outside "$work/pipeline-input"; do
      if "$@" "$path" > out; then exit 1; fi
      [[ ! -s out ]] || exit 1
    done
  }
  "$repo/dx" run --read-dir 'input dir' "$repo/tests/fixtures/cli/cat.dx" 'λ🙂' > out
  cmp pipeline-input out
  if "$repo/dx" run "$repo/tests/fixtures/cli/cat.dx" 'λ🙂' > out; then exit 1; fi
  "$repo/dx" build --read-dir 'input dir' "$repo/tests/fixtures/cli/cat.dx" --format native -o reader
  check_files env -i PATH=/nonexistent ./reader
  # Check the host grant independently of the access rights requested by std/cli.
  cat > create.dx <<'DX'
(import std/cli)
(import/fn attempt "wasi_snapshot_preview1" "path_open" [i32/T i32/T i32/T i32/T i32/T i64/T i64/T i32/T i32/T] i32/T)
(fn main [] unit/T
  (do (memory/store-byte cli/scratch 16 120)
    (if (= (attempt 3 0 16 1 1 (i64/from-i32 64) (i64/from-i32 0) 0 8) 0) (cli/exit 99) ())))
DX
  "$repo/dx" run --read-dir 'input dir' create.dx
  [[ ! -e 'input dir/x' ]] || exit 1
  # A writable scratch preopen accepts the exact same request.
  mkdir writable
  "$repo/dx" build create.dx -o create.wasm
  status=0
  wasmtime run -W gc=y,function-references=y,tail-call=y --dir writable::. create.wasm || status=$?
  [[ $status == 99 && -f writable/x ]] || exit 1
fi

mkdir -p edit/sub
edit_script="$repo/tests/fixtures/cli/replace.dx"
"$repo/dx" build "$edit_script" -o replace.wasm
edit() { wasmtime run --dir edit::. replace.wasm "$@"; }
refuse_edit() {
  local status=0
  "$@" > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -q '^replace: ' err
}
printf 'a🙂a\r\na' > original
printf 'β🙂β\r\nβ' > expected
cp original edit/sub/δ
edit sub/δ a β > out
cmp expected out
cmp original edit/sub/δ
printf 'existing' > edit/sub/δ.dx-stage
refuse_edit edit --write sub/δ a β
grep -Fq 'cannot create stage' err
cmp original edit/sub/δ
printf existing | cmp - edit/sub/δ.dx-stage
unlink edit/sub/δ.dx-stage
ln -s δ edit/sub/link
refuse_edit edit --write sub/link a β
[[ -L edit/sub/link && ! -e edit/sub/link.dx-stage ]] || exit 1
ln -s δ edit/sub/δ.dx-stage
refuse_edit edit --write sub/δ a β
[[ -L edit/sub/δ.dx-stage ]] || exit 1
unlink edit/sub/δ.dx-stage
cmp original edit/sub/δ
printf 'bad\377' > edit/bad
refuse_edit edit --write bad a b
printf 'bad\377' | cmp - edit/bad
refuse_edit edit --write sub/δ '' b
refuse_edit edit --write ../original a β
cmp original edit/sub/δ
ln edit/sub/δ old-inode
edit --write sub/δ missing x
[[ edit/sub/δ -ef old-inode ]] || exit 1
edit --write sub/δ a β > out
[[ ! -s out && ! -e edit/sub/δ.dx-stage ]] || exit 1
cmp expected edit/sub/δ
cmp original old-inode
if [[ ${1-} == --native ]]; then
  "$repo/dx" run --read-dir edit "$edit_script" sub/δ β a > out
  cmp original out
  refuse_edit "$repo/dx" run --read-dir edit "$edit_script" --write sub/δ β a
  cmp expected edit/sub/δ
  [[ ! -e edit/sub/δ.dx-stage ]] || exit 1
  "$repo/dx" run --write-dir edit "$edit_script" --write sub/δ β a
  cmp original edit/sub/δ
fi
