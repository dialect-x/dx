# Shares selector output checks across directory and explicit path sessions.
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
cd -P -- "$(dirname -- "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx views.XXXXXXXX")
source tests/commands/query-fixture.sh
prepare() {
  ./dx build --compiler "$compiler" "$1" -o "$work/expect.wasm"
  cd "$work"
  wasmtime run -W gc=y,function-references=y,tail-call=y --dir . expect.wasm
  mkdir source
  cd source
}

# Compare each fresh result once and check both resident replies against the same bytes.
compare() {
  local id=$1 expr=$2
  ask_exact "../$id.reply" "$expr"
  if [[ $mode == directory ]]; then
    # Keep captures outside the directory being listed by (file).
    local status=0 expected=0 output="../$id.out" diagnostic=/dev/null
    "$query_dx" select --compiler "$compiler" --json "$expr" . >|../actual 2>|../error || status=$?
    if [[ -f ../$id.err ]]; then
      expected=2
      diagnostic="../$id.err"
      # Only a fresh command may emit complete rows before a later file fails.
      output=/dev/null
      if [[ $# == 3 ]]; then output="../$3.out"; fi
    elif [[ ! -s $output ]]; then
      expected=1
    fi
    if [[ $status != "$expected" ]]; then
      echo "Unexpected status $status for $expr" >&2
      cat ../error >&2
      exit 1
    fi
    diff -u "$output" ../actual
    diff -u "$diagnostic" ../error
  fi
}

replay() {
  local mode
  for mode in directory explicit; do
    local args=(select --compiler "$compiler" --stdio .)
    if [[ $mode == explicit ]]; then args+=(-- .); fi
    start_session "$query_dx" "${args[@]}"
    sequence
    stop_session
  done
}
