# Shares one bounded evaluator between stdin builds and resident publications.
options=()
while read -r flag value; do
  [[ $flag =~ ^-[A-Z]$ && $value =~ ^[a-z0-9=,-]+$ ]] || return 2
  options+=("$flag" "$value")
done < "$tools/scalar-options.txt"

# Keep a wall time limit on compilation and execution even without GNU timeout.
if [[ $OSTYPE == darwin* ]]; then
  scalar_deadline=(perl -e 'alarm 3; exec @ARGV; exit 125')
else
  scalar_deadline=(timeout --foreground -s KILL 3)
fi

# Only the wrapper and the temporary computation are visible to the engine.
evaluate_scalar() {
  local kind=$1 status=0 result=ok file=$work/value bytes
  # The outer redirection keeps signal notices out of the compiler's source diagnostic.
  {
    (
      cd "$work" || exit 125
      ulimit -c 0 && ulimit -f 4 || exit 125
      exec env -i PATH="$PATH" "${scalar_deadline[@]}" wasmtime run ${wasmtime_cache[@]+"${wasmtime_cache[@]}"} "${options[@]}" \
        --preload expr=expression.wasm --invoke value "$tools/scalar-$kind.wat"
    ) </dev/null >| "$work/value" 2>| "$work/failure" || status=$?
  } 2>/dev/null
  case $status in
    0) ;;
    124|137|142) result=timeout ;;
    153) result=overflow ;;
    125|126|127) result=start ;;
    *) result=fail file=$work/failure ;;
  esac
  bytes=
  # Transport errors carry no payload, including a truncated output stream.
  if [[ $result == ok || $result == fail ]]; then
    bytes=$(od -An -v -tx1 "$file") || return 2
    # Join the hex pairs from od without repeatedly rescanning a long reply on Bash 3.2.
    local IFS=$' \t\n'
    printf -v bytes '%s' $bytes
  fi
  printf 'DXRESULT2 %s %s %s %s\n' "$id" "$snapshot" "$result" "${bytes:--}"
}

# The caller owns the identity set for one build, including nested computations.
scalar_reply() {
  local line=$1 id size kind header
  local request='^DXSCALAR2 ([0-9a-f]{64}) ([0-9a-f]{64}) (i32|i64|text|bool) ([1-9][0-9]{0,6})$'
  [[ $line =~ $request ]] || return 2
  id=${BASH_REMATCH[1]} kind=${BASH_REMATCH[3]} size=${BASH_REMATCH[4]}
  if [[ ! $snapshot ]]; then snapshot=${BASH_REMATCH[2]}; fi
  [[ $snapshot == "${BASH_REMATCH[2]}" && $seen != *" $id "* ]] || return 2
  (( count < 128 && size >= 8 && size <= 1048576 )) || return 2
  count=$((count + 1))
  seen+=" $id "
  head -c "$size" >| "$work/expression.wasm" || return 2
  [[ $(wc -c < "$work/expression.wasm") -eq $size ]] || return 2
  header=$(od -An -tx1 -N8 "$work/expression.wasm")
  [[ ${header//[[:space:]]/} == 0061736d01000000 ]] || return 2
  evaluate_scalar "$kind"
}
