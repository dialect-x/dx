# Register a fixed executable or a launcher plus script with compdef.
# _greet_complete() { _dx_complete /path/to/greet; }
# compdef _greet_complete greet
_dx_complete() {
  emulate -L zsh
  local -a args candidates
  local reply
  # Zsh keeps --name=value together.
  # Only send words through the cursor.
  args=("${(@Q)words[2,CURRENT-1]}" "${(Q)PREFIX}")
  reply=$("$@" --dx-complete "${args[@]}" 2>/dev/null) || return 1
  [[ $reply == *$'\0' ]] || return 1
  candidates=("${(@0)reply}")
  candidates[-1]=()
  # Let Zsh quote candidate text for the current editing context.
  compadd -V dx -- "${candidates[@]}"
}
