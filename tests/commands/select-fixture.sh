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
    local command=(select --compiler "$compiler" --json "$expr" .)
    if [[ -f ../$id.err ]]; then
      invoke 2 "${command[@]}"
      diff -u "../$id.err" error
    elif [[ -s ../$id.out ]]; then
      check "../$id.out" "${command[@]}"
    else
      [[ -f ../$id.out ]]
      invoke 1 "${command[@]}"
      [[ ! -s error ]]
    fi
    rm actual error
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
