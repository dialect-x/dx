# Replaces a unique literal in a fixture and stores the result in the named variable.
replace_fixture() {
  # Bash 3.2 rescans long substitutions and can include the shell quotes in the result.
  local text=$2 before=$3 after=$4 tail start
  tail=${text#*"$before"}
  if [[ $tail == "$text" || $tail == *"$before"* || $before == "$after" ]]; then
    printf 'Expected one change to %s in the fixture\n' "$before" >&2
    exit 1
  fi
  start=$((${#text} - ${#before} - ${#tail}))
  printf -v "$1" '%s%s%s' "${text:0:start}" "$after" "$tail"
}
