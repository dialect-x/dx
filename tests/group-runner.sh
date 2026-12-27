# Runs the caller's run_group callback with an index into names.
# The caller supplies a private work directory, an optional jobs limit and a timings flag.
if [[ -z $jobs ]]; then jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1); fi
if [[ ! $jobs =~ ^[1-9][0-9]*$ ]]; then jobs=1; fi
if (( ${#jobs} > 15 )); then jobs=${#names[@]}; fi

# Workers send a short completion record so any free slot can start the next group.
mkfifo "$work/finished"
exec 3<> "$work/finished"
pids=()
statuses=()
failed=0
run_script() {
  local i=$1 status=0
  { time run_group "$i" 3>&- 2> "$work/$i.err"; } > "$work/$i.out" 2> "$work/$i.time" || status=$?
  printf '%s %s\n' "$i" "$status" >&3
}

report_group() {
  local i=$1 status=${statuses[$1]}
  cat "$work/$i.out"
  cat "$work/$i.err" >&2
  # Bash 3.2 can pass zero to an EXIT trap after an unset variable stops the script.
  if (( !status && BASH_VERSINFO < 4 )) && [[ -s $work/$i.err ]] &&
      LC_ALL=C grep -Eq '\.(sh|bash): line [0-9]+: [^:]+: unbound variable$' "$work/$i.err"; then
    status=1
  fi
  if "$timings"; then report_command_time "${names[i]}" "$(< "$work/$i.time")"; fi
  if (( status )); then
    echo "${names[i]} failed ($status)" >&2
    failed=1
  fi
}

run_groups() {
  local next=0 active=0 count=${#names[@]} i status
  while (( next < count || active )); do
    while (( next < count && active < jobs )); do
      run_script "$next" &
      pids+=("$!")
      next=$((next + 1))
      active=$((active + 1))
    done
    read -r i status <&3
    wait "${pids[i]}"
    statuses[i]=$status
    active=$((active - 1))
    if "$timings"; then report_group "$i"; fi
  done
  if ! "$timings"; then
    for i in "${!names[@]}"; do report_group "$i"; done
  fi
}
