# Compare exact output and error streams, including the final newline.
source "$work/recovery.sh"
build_checker
label=$("${engine[@]}" --dir "$work::." "$work/check.wasm")
wasm-tools parse "$work/labels.wat" -o "$work/labels.wasm"
check_input() {
  local input=$1 expected=$2 out=$3 err=$4 status=0
  shift 4
  "${engine[@]}" "$work/recover.wasm" "$@" <"$input" >"$work/result" 2>"$work/error" || status=$?
  if [[ $status != "$expected" ]] || ! cmp "$out" "$work/result" || ! cmp "$err" "$work/error"; then
    echo "Unexpected recovery result for $input (status $status)" >&2
    cat "$work/error" >&2
    exit 1
  fi
  rm "$work/result" "$work/error"
}
check_input "$work/labels.wasm" 0 "$work/expected.dx" /dev/null "$label" ''
check_input "$work/labels.wasm" 1 /dev/null "$work/unknown.err" '' "$label!"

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
