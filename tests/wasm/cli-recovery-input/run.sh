# Compare exact output and error streams, including the final newline.
source "$work/recovery.sh"
wasm-tools parse - -o "$work/lane.wasm" <<'WAT'
(module
  (func (export "lane") (param v128) (result i32) local.get 0 i8x16.extract_lane_u 15)
  (func (export "ok") (result i32) i32.const 42))
WAT
wasm-tools parse - -o "$work/fence.wasm" <<'WAT'
(module (func (export "sync") atomic.fence))
WAT
build_checker
label=$("${engine[@]}" --dir "$work::." "$work/check.wasm")
source "$fixtures/start.sh"
for tag in attribute-tag:17 short-tag:18 extra-tag:17; do
  reject_recovery "${tag%:*}" x
  echo "invalid Wasm tag section at byte ${tag#*:}" | cmp - "$work/${tag%:*}.err"
done
wasm-tools parse "$work/labels.wat" -o "$work/labels.wasm"
input_driver=("$work/recover.wasm")
check_input() {
  local input=$1 expected=$2 out=$3 err=$4 status=0
  shift 4
  "${engine[@]}" "${input_driver[@]}" "$@" <"$input" >"$work/result" 2>"$work/error" || status=$?
  if [[ $status != "$expected" ]] || ! cmp "$out" "$work/result" || ! cmp "$err" "$work/error"; then
    echo "Unexpected recovery result for $input (status $status)" >&2
    cat "$work/error" >&2
    exit 1
  fi
  rm "$work/result" "$work/error"
}
check_input "$work/labels.wasm" 0 "$work/expected.dx" /dev/null "$label" ''
check_input "$work/labels.wasm" 1 /dev/null "$work/unknown.err" '' "$label!"

# A failed request preserves earlier output and stops before the next file.
queue_recovery labels first "$label" ''
queue_recovery labels missing '' "$label!"
queue_recovery labels later "$label"
status=0
recover_queued >"$work/batch.out" 2>"$work/batch.err" || status=$?
[[ $status == 1 && ! -s $work/batch.out && ! -e $work/missing.dx && ! -e $work/later.dx ]] || exit 1
cmp "$work/expected.dx" "$work/first.dx"
cmp "$work/unknown.err" "$work/batch.err"

# The same driver handles individual diagnostics without treating file or export names as modes.
(
  input_driver=("$work/batch-recovery.wasm" --stdin)
  check_input "$work/labels.wasm" 0 "$work/expected.dx" /dev/null "$label" ''
  check_input "$work/labels.wasm" 1 /dev/null "$work/unknown.err" '' "$label!"
  cp "$work/labels.wasm" "$work/--stdin.wasm"
  queue_recovery --stdin --files "$label" ''
  recover_queued
  cmp "$work/expected.dx" "$work/--files.dx"
)

# A single request cannot run ahead of an earlier batch failure.
queue_recovery labels failed '' "$label!"
status=0
recover_source labels skipped '' 2>"$work/order.err" || status=$?
[[ $status == 1 && ! -e $work/failed.dx && ! -e $work/skipped.dx ]] || exit 1
cmp "$work/unknown.err" "$work/order.err"

# A new batch must start empty and must not overwrite a previous result.
queue_recovery labels first ''
status=0
recover_queued >"$work/retry.out" 2>"$work/retry.err" || status=$?
[[ $status == 1 && ! -s $work/retry.out ]] || exit 1
echo 'Cannot create first.dx' | cmp - "$work/retry.err"
cmp "$work/expected.dx" "$work/first.dx"

wasm-tools parse - -o "$work/options.wasm" <<'WAT'
(module (func (export "--custom-descriptors") (export "--files") (export "--stdin") (result i32) i32.const 7))
WAT
recover_source options single -- --custom-descriptors
queue_recovery options batched -- --custom-descriptors
recover_queued
cmp "$work/single.dx" "$work/batched.dx"
recover_source options modes --files --stdin
(
  input_driver=("$work/batch-recovery.wasm" --stdin)
  check_input "$work/options.wasm" 0 "$work/modes.dx" /dev/null --files --stdin
)

# Invalid immediates in unselected functions must not prevent recovery.
for name in lane fence; do
  wasm-tools validate "$work/$name.wasm"
  status=0
  wasm-tools validate "$work/$name-bad.wasm" 2>"$work/$name.validation" || status=$?
  [[ $status == 1 ]] || exit 1
done
check_input "$work/lane-bad.wasm" 1 /dev/null "$work/lane.err" lane
recover_module lane-bad unaffected ok
binary_module unaffected >"$work/unaffected.wast"
echo '(assert_return (invoke "ok") (i32.const 42))' >>"$work/unaffected.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/unaffected.wast"
check_input "$work/fence-bad.wasm" 1 /dev/null "$work/fence.err" sync

malformed() {
  printf '%b' "$1" >"$work/bad.wasm"
  printf '%s\n' "$2" >"$work/bad.err"
  check_input "$work/bad.wasm" 1 /dev/null "$work/bad.err"
  check_input "$work/bad.wasm" 1 /dev/null "$work/bad.err" answer
  rm "$work/bad.wasm" "$work/bad.err"
}
header='\x00asm\x01\x00\x00\x00'
malformed '' 'unexpected end of Wasm input at byte 0'
malformed '\x00' 'unexpected end of Wasm input at byte 0'
malformed '\x01\x02\x03\x04' 'invalid Wasm magic at byte 0'
malformed '\x00asm\x01\x00' 'unexpected end of Wasm input at byte 4'
malformed '\x00asm\x02\x00\x00\x00' 'unsupported Wasm version at byte 4'
malformed "$header"'\x01\x80\x80\x80\x80\x80' 'Wasm section length exceeds five bytes at byte 13'
malformed "$header"'\x01\x80\x80\x80\x80\x10' 'Wasm section length exceeds u32 at byte 13'
malformed "$header"'\x01\x02\x00' 'truncated Wasm section payload at byte 10'
malformed "$header"'\x0e\x00' 'unknown Wasm section at byte 8'
malformed "$header"'\x01\x01\x00\x01\x01\x00' 'duplicate or out-of-order Wasm section at byte 11'
# An element section with one segment uses the invalid flags value eight.
printf '%b' "$header"'\x09\x02\x01\x08' >"$work/elements.wasm"
reject_recovery elements
echo 'invalid Wasm element section' | cmp - "$work/elements.err"
source "$fixtures/exports.sh"
