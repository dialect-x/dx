# Runs the selected compiler with one Wasmtime process per stable set of directory grants.
# The launcher loads this after native session selection.

# The session subshell owns one background job.
# A macOS reader can stay blocked even after the last FIFO writer closes.
retire_worker() {
  local delay ignored
  exec 3>&-
  # Wait for a normal EOF without polling while the worker is still exiting.
  IFS= read -r -n 1 -t 1 ignored <&4 || :
  exec 4<&-
  # Bash 3.2 reports the same status for timeout and EOF.
  # A worker can also close stdout before it exits.
  for delay in 0.005 0.05 0.1 1; do
    kill -0 "$worker" 2>/dev/null || return 0
    sleep "$delay"
  done
  # Signal only the job still tracked as this session's worker.
  if [[ $(jobs -p %+ 2>/dev/null) == "$worker" ]]; then
    kill -KILL %+ 2>/dev/null || :
  fi
}

close_session() {
  if [[ -n $worker ]]; then
    if [[ $OSTYPE == darwin* ]]; then
      retire_worker
      wait "$worker" 2>/dev/null || :
    else
      if fifo_sessions; then exec 3>&- 4<&-
      else exec {send}>&- {receive}<&-
      fi
      wait "$worker" || :
    fi
    worker=
  fi
  if fifo_sessions; then return 0; fi
  if [[ -n $project ]]; then exec {project}<&-; project=; fi
  if [[ -n $standard ]]; then exec {standard}<&-; standard=; fi
  if [[ -n $grant ]]; then exec {grant}<&-; grant=; fi
}

session_directories() {
  local -a flags=(-L -c '%d:%i' --)
  if apple_tools; then flags=(-L -f '%d:%i'); fi
  stat "${flags[@]}" "$directory" "$repo/std" "${workspace:-$directory}"
}

same_session() {
  [[ -n $worker && ! -L $manifest ]] || return 1
  if fifo_sessions; then
    [[ -n $project && $(session_directories) == "$project" ]] || return 1
  else
    [[ $directory -ef /proc/self/fd/$project && $repo/std -ef /proc/self/fd/$standard &&
       ( -z $workspace || $workspace -ef /proc/self/fd/$grant ) ]] || return 1
  fi
  if (( ${find_library:-0} )); then return 0; fi
  if [[ $library == yes ]]; then [[ -f $manifest ]]; else [[ ! -e $manifest ]]; fi
}

# Select the worker heap once from the entry and first request.
session_heap() {
  local size=0 value=0 heap=67108864
  available_memory 2>/dev/null || value=0
  if (( value >= 1048576 )) && [[ -f $entry && ! -L $entry ]]; then
    if apple_tools; then size=$(stat -f %z -- "$entry" 2>/dev/null) || size=0
    else size=$(stat -c %s -- "$entry" 2>/dev/null) || size=0
    fi
  fi
  if [[ $mode == build ]]; then
    heap=33554432
    if (( value >= 1048576 )); then
      heap=134217728
      if (( size >= 32768 )); then heap=268435456; fi
      if (( size >= 65536 && value >= 33554432 )) && [[ ${entry%/*} -ef $repo/compiler ]]; then heap=1610612736; fi
    fi
  elif [[ ${entry%/*} -ef $repo/compiler ]]; then
    heap=268435456
    if [[ $entry == *.test.dx ]]; then heap=536870912; fi
    if (( value >= 33554432 )) && [[ $entry == *.test.dx || $size -ge 65536 ]]; then heap=1610612736; fi
  elif (( value >= 1048576 && (size >= 32768 || ${#request} >= 32768) )); then heap=268435456
  elif (( value >= 33554432 )); then heap=134217728
  fi
  plain_compiler=("${compiler_runner[@]}" -O gc-heap-initial-size="$heap")
}

open_session() {
  local label=$entry compiler=$standalone dir heap root_fd input output
  local -a source=()
  close_session
  inspection_file "$workspace" --skip-size || return 1
  # Keep the bootstrap engine already selected by inspection_file on macOS.
  if [[ $mode != test ]] && (( checkout_session )) && ! apple_bootstrap_entry "$entry"; then session_heap; fi
  library=no
  if [[ ${source[2]-} == --library ]]; then library=yes; fi
  local -a request_args=("$operation" "$dir" "$repo")
  if [[ $mode == test ]]; then
    request_args=(-- tests "$test_label" "$filter" "$first_seed" "$cases")
    table_plan=
  fi
  if fifo_sessions; then
    project=$(session_directories) || return 1
    open_worker_pipes "${plain_compiler[@]}" ${extra[@]+"${extra[@]}"} --dir "$dir::." --dir "$repo/std::std" \
      "$work/dx.wasm" --std-preopen "${source[@]}" session "${request_args[@]}" || return 1
    same_session
    return
  fi
  exec {project}<"$directory" || return 1
  exec {standard}<"$repo/std" || return 1
  if [[ -n $workspace ]]; then exec {grant}<"$workspace" || return 1; fi
  root_fd=$project
  if [[ $library == yes && -n $workspace ]]; then root_fd=$grant; fi
  [[ $dir -ef /proc/self/fd/$root_fd ]] || return 1
  coproc "${plain_compiler[@]}" "${extra[@]}" --dir "/proc/self/fd/$root_fd::." --dir "/proc/self/fd/$standard::std" \
    "/proc/self/fd/$image" --std-preopen "${source[@]}" session "${request_args[@]}"
  # Keep both pipe ends until the outstanding reply has been read, even on worker exit.
  worker=$COPROC_PID input=${COPROC[1]} output=${COPROC[0]}
  exec {send}>&"$input" {receive}<&"$output"
  exec {input}>&- {output}<&-
  same_session
}

# Keep failed worker writes out of the public reply stream.
send_worker() {
  if "$@" 2>/dev/null >&"$send"; then return 0; fi
  # Bash 3.2 can flush the failed printf again on the next nonempty write.
  builtin printf '\n' >/dev/null
  return 1
}

session_loop() {
  local LC_ALL=C directory=${entry%/*} manifest=${entry%/*}/lib.dx
  local worker= project= standard= grant= library= request reply send receive
  local table_plan=
  if [[ -n $workspace && $workspace != /* ]]; then workspace=$PWD/$workspace; fi
  trap '' PIPE
  while IFS= read -r request; do
    if [[ $mode == test ]]; then
      session_test_request "$request"
    elif [[ $mode == build && $request != build && $request != 'build-import '* ]]; then
      printf '%s\n' '{"ok":false,"diagnostic":"expected build"}'
    elif ! same_session && ! open_session 2>/dev/null; then
      close_session
      printf '{"ok":false,"diagnostic":"Cannot open %s session inputs"}\n' "$mode"
    elif [[ $mode == build ]]; then
      if ! build_reply "${request#build}"; then
        close_session
        printf '%s\n' '{"ok":false,"diagnostic":"Build worker failed"}'
      fi
    elif send_worker builtin printf '%b\n' "$request" &&
         IFS= read -r reply <&"$receive" && [[ $reply == '{"ok":'* ]]; then
      builtin printf '%s\n' "$reply"
    else
      close_session
      printf '%s\n' '{"ok":false,"diagnostic":"Check worker failed"}'
    fi
  done
  close_session
}

portable_session() {
  local image label=$entry compiler=$standalone dir heap operation=inspect tools=$repo/tools
  local -a source=() extra=() options=()
  if [[ $mode == build || $mode == test ]]; then
    scalar_commands || return 0
    source "$tools/scalar-exchange.sh" || return 0
    if [[ $mode == build ]]; then
      type -P mv chmod stat >/dev/null || return 0
      source "$tools/publish-module.sh"
      operation=publish
    fi
    extra=(--env DX_SCALAR_HOST=binary)
  fi
  # Leave unsupported layouts to the general launcher before reading the first request.
  inspection_file "$workspace" --skip-size || return 0
  # Keep the published compiler path for output checks and copy its pinned image.
  if [[ $mode == build && -n $local_seed ]]; then session_compiler; fi
  stream_work || exit 1
  if [[ $mode == build && -n $local_seed ]]; then cp -- "$session_image" "$work/dx.wasm"
  elif [[ -n $local_seed ]]; then
    if prepare_checkout "$work/dx.wasm" </dev/null; then :
    elif [[ $? == 1 ]]; then exit 1
    else release_stream_tool; return 0
    fi
  else cp -- "$standalone" "$work/dx.wasm"
  fi
  if ! fifo_sessions; then exec {image}<"$work/dx.wasm"; fi
  local framer=$repo/lib/session-line.wasm
  if (( checkout_session )); then
    local run_module compiler_choice=default
    if fifo_sessions; then
      private_checkout_tool "$work/dx.wasm" session-line tools || exit 1
    else
      prepare_compiler_tool "/proc/self/fd/$image" session-line tools </dev/null || { release_stream_tool; return 0; }
    fi
    framer=$run_module
  elif [[ $mode == check ]] && ! fifo_sessions; then release_stream_tool
  fi
  if [[ $mode == test ]]; then
    if (( portable_checkout )); then
      local wrapper_image=$work/dx.wasm
      if ! fifo_sessions; then wrapper_image=/proc/self/fd/$image; fi
      prepare_compiler_tool "$wrapper_image" test-wrapper </dev/null || { release_stream_tool; return 0; }
      portable_wrapper=$run_module
    fi
    mkdir -- "$work/table" || exit 1
  fi
  set -o pipefail
  "${wasm_runner[@]}" "$framer" | session_loop
  exit
}
