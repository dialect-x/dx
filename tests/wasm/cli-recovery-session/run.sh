# Rebuild successive revisions of one entry in a single Wasmtime process.
source "$work/recovery.sh"
build_checker
recover_edit() {
  local name=$1
  shift
  "${engine[@]}" "$work/recover.wasm" "$@" <"$work/$name.wasm" >"$work/$name.dx"
  compile_edit "$name"
}
compile_edit() {
  local name=$1 reply
  shift
  cp "$work/$name.dx" "$work/private-functions.dx"
  printf 'module\n' >&3
  IFS= read -r -t 30 reply <&4
  printf '%s\n' "$reply" | "${engine[@]}" --dir "$work::." "$work/check.wasm" "$name-rebuilt.wasm" "$@" || {
    echo "Failed to rebuild $name with reply $reply" >&2
    exit 1
  }
}

(
  mkfifo "$work/requests" "$work/replies"
  "${engine[@]}" --dir "$work::." --dir std::std "$selected" --std-preopen --entry private-functions.dx session \
    <"$work/requests" >"$work/replies" &
  compiler_pid=$!
  stop_session() {
    exec 3>&- 4<&-
    kill "$compiler_pid" 2>/dev/null || :
    wait "$compiler_pid" || :
  }
  trap stop_session EXIT
  exec 3>"$work/requests" 4<"$work/replies"

  source "$fixtures/edits.sh"
  exec 3>&-
  if IFS= read -r extra <&4; then echo "Unexpected compiler reply $extra" >&2; exit 1; fi
  exec 4<&-
  wait "$compiler_pid"
  trap - EXIT
)
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/check.wast"
