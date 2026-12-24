# Prints a Bash %2R duration in the same format as the full command runner.
report_command_time() {
  local seconds=${2/,/.}
  # Bash 5.3 can print 1.:0 when rounding 1.996 seconds to two places.
  if [[ $seconds == *.:0 ]]; then
    seconds=$((${seconds%.*} + 1)).00
  fi
  printf '%s %ss\n' "$1" "$seconds" >&2
}
