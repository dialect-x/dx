#!/usr/bin/env bash
# Relays the compiler's binary expression frames when the native build host is absent.
set -euCo pipefail
set +o posix
export LC_ALL=C
work=$1
tools=$2
shift 2
options=()
while read -r flag value; do
  [[ $flag =~ ^-[A-Z]$ && $value =~ ^[a-z0-9=,-]+$ ]] || exit 2
  options+=("$flag" "$value")
done < "$tools/scalar-options.txt"

# Only the wrapper and the temporary computation are visible to the engine.
evaluate() {
  local kind=$1 status=0 result=ok file=$work/value bytes
  # The outer redirection keeps signal notices out of the compiler's source diagnostic.
  {
    (
      ulimit -c 0 && ulimit -f 4 || exit 125
      exec env -i PATH="$PATH" timeout --foreground -s KILL 3 wasmtime run "${options[@]}" \
        --preload expr=expression.wasm --invoke value "$tools/scalar-$kind.wat"
    ) </dev/null >| "$work/value" 2>| "$work/failure" || status=$?
  } 2>/dev/null
  case $status in
    0) ;;
    124|137) result=timeout ;;
    153) result=overflow ;;
    125|126|127) result=start ;;
    *) result=fail file=$work/failure ;;
  esac
  bytes=
  # Transport errors carry no payload, including a truncated output stream.
  if [[ $result == ok || $result == fail ]]; then
    bytes=$(od -An -v -tx1 "$file")
    bytes=${bytes//[[:space:]]/}
  fi
  printf 'DXRESULT2 %s %s %s %s\n' "$id" "$snapshot" "$result" "${bytes:--}"
}

exchange() {
  local line id snapshot= size kind seen= count=0 header
  local request='^DXSCALAR2 ([0-9a-f]{64}) ([0-9a-f]{64}) (i32|i64|text|bool) ([1-9][0-9]{0,6})$'
  while IFS= read -r -n 180 line; do
    if [[ $line =~ ^DXWASM1\ ([1-9][0-9]{0,9})$ ]]; then
      size=${BASH_REMATCH[1]}
      head -c "$((size + 1))" > output
      [[ $(wc -c < output) == "$size" ]] || exit 2
      return 0
    fi
    if [[ $line == DXERROR1 ]]; then exit 1; fi
    [[ $line =~ $request ]] || exit 2
    id=${BASH_REMATCH[1]} kind=${BASH_REMATCH[3]} size=${BASH_REMATCH[4]}
    if [[ ! $snapshot ]]; then snapshot=${BASH_REMATCH[2]}; fi
    [[ $snapshot == "${BASH_REMATCH[2]}" && $seen != *" $id "* ]] || exit 2
    (( count < 128 && size >= 8 && size <= 1048576 )) || exit 2
    count=$((count + 1))
    seen+=" $id "
    head -c "$size" >| expression.wasm
    [[ $(wc -c < expression.wasm) == "$size" ]] || exit 2
    header=$(od -An -tx1 -N8 expression.wasm)
    [[ ${header//[[:space:]]/} == 0061736d01000000 ]] || exit 2
    evaluate "$kind"
  done
  exit 2
}

# Keep the reply channel outside the compiler's source directory.
mkdir "$work/evaluate" && mkfifo "$work/evaluate/replies" || exit 2
set +e
"$@" < "$work/evaluate/replies" | (set -e; cd "$work/evaluate"; exchange) > "$work/evaluate/replies"
results=("${PIPESTATUS[@]}")
set -e
if [[ ${results[1]} == 1 ]]; then exit 1; fi
if [[ ${results[*]} != '0 0' ]]; then
  if [[ -e $work/evaluate/expression.wasm ]]; then echo 'Invalid compile-time exchange' >&2; exit 1; fi
  exit 2
fi
cat "$work/evaluate/output"
