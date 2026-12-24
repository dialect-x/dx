# Runs the installed checker with one Wasmtime process per stable set of directory grants.
# Loaded by the Linux launcher after native session selection.
close_checker() {
  if [[ -n $worker ]]; then
    exec {send}>&- {receive}<&-
    wait "$worker" || :
    worker=
  fi
  if [[ -n $project ]]; then exec {project}<&-; project=; fi
  if [[ -n $standard ]]; then exec {standard}<&-; standard=; fi
  if [[ -n $grant ]]; then exec {grant}<&-; grant=; fi
}

same_checker() {
  [[ -n $worker && $directory -ef /proc/self/fd/$project &&
     $repo/std -ef /proc/self/fd/$standard && ! -L $manifest &&
     ( -z $workspace || $workspace -ef /proc/self/fd/$grant ) ]] || return 1
  if [[ $library == yes ]]; then [[ -f $manifest ]]; else [[ ! -e $manifest ]]; fi
}

open_checker() {
  local label=$entry compiler=$standalone dir heap root_fd input output
  local -a source=()
  close_checker
  inspection_file "$workspace" --skip-size || return 1
  exec {project}<"$directory" || return 1
  exec {standard}<"$repo/std" || return 1
  if [[ -n $workspace ]]; then exec {grant}<"$workspace" || return 1; fi
  library=no
  root_fd=$project
  if [[ ${source[2]-} == --library ]]; then
    library=yes
    if [[ -n $workspace ]]; then root_fd=$grant; fi
  fi
  [[ $dir -ef /proc/self/fd/$root_fd ]] || return 1
  coproc CHECKER {
    exec "${plain_compiler[@]}" --dir "/proc/self/fd/$root_fd::." --dir "/proc/self/fd/$standard::std" \
      "/proc/self/fd/$image" --std-preopen "${source[@]}" session inspect "$dir" "$repo"
  }
  # Keep both pipe ends until the outstanding reply has been read, even on worker exit.
  worker=$CHECKER_PID input=${CHECKER[1]} output=${CHECKER[0]}
  exec {send}>&"$input" {receive}<&"$output"
  exec {input}>&- {output}<&-
  same_checker
}

checker_loop() {
  local LC_ALL=C directory=${entry%/*} manifest=${entry%/*}/dx.lib
  local worker= project= standard= grant= library= request reply send receive
  trap '' PIPE
  while IFS= read -r request; do
    if ! same_checker && ! open_checker 2>/dev/null; then
      close_checker
      printf '%s\n' '{"ok":false,"diagnostic":"Cannot open check session inputs"}'
    elif builtin printf '%b\n' "$request" 2>/dev/null >&"$send" &&
         IFS= read -r reply <&"$receive" && [[ $reply == '{"ok":'* ]]; then
      builtin printf '%s\n' "$reply"
    else
      close_checker
      printf '%s\n' '{"ok":false,"diagnostic":"Check worker failed"}'
    fi
  done
  close_checker
}

portable_checker() {
  local image work= label=$entry compiler=$standalone dir heap
  local -a source=()
  # Leave unsupported layouts to the general checker before reading the first request.
  inspection_file "$workspace" --skip-size || return 0
  stream_work || exit 1
  cp -- "$standalone" "$work/dx.wasm"
  exec {image}<"$work/dx.wasm"
  release_stream_tool
  set -o pipefail
  "${wasm_runner[@]}" "$repo/lib/session-line.wasm" | checker_loop
  exit
}
