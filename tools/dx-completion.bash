# Use a fixed executable in a registered completion function.
# _my_command_complete() { _dx_complete /path/to/my-command; }
# complete -F _my_command_complete my-command
# Bash passes words as typed, so remove the quoting without expanding any text.
_dx_unquote() {
  local rest=$1 mode='' char
  REPLY=
  while [[ -n $rest ]]; do
    char=${rest:0:1}
    rest=${rest:1}
    case $mode$char in
      "''"|'""') mode='' ;;
      "'"|'"') mode=$char ;;
      \\|'"\')
        # Inside double quotes a backslash only escapes these four characters.
        if [[ -z $mode || $rest == ['\"$`']* ]]; then
          char=${rest:0:1}
          rest=${rest:1}
        fi
        REPLY+=$char ;;
      *) REPLY+=$char ;;
    esac
  done
}
_dx_complete() {
  local REPLY
  local -a words=()
  local i word candidate quoted strip=''
  COMPREPLY=()
  for ((i = 1; i <= COMP_CWORD; i++)); do
    word=${COMP_WORDS[i]-}
    # Bash normally treats '=' as a word break.
    # Rejoin option assignments for the parser and only replace the part after '=' in Readline.
    if [[ $word == -* && ${COMP_WORDS[i+1]-} == = && i -lt COMP_CWORD ]]; then
      ((i += 1))
      word+="="
      if (( i < COMP_CWORD )); then
        ((i += 1))
        word+=${COMP_WORDS[i]-}
      fi
      if (( i == COMP_CWORD )); then strip=${word%%=*}=; fi
    fi
    # Readline replaces only the text after an open quote, so leave a quoted current word alone.
    if [[ $word == *['\"'\']* ]] && { (( i < COMP_CWORD )) || [[ $word != *[\"\']* ]]; }; then
      _dx_unquote "$word"
      word=$REPLY
    fi
    words+=("$word")
  done
  while IFS= read -r -d '' candidate; do
    printf -v quoted '%q' "${candidate#"$strip"}"
    COMPREPLY+=("$quoted")
  done < <("$@" --dx-complete "${words[@]}" 2>/dev/null)
}
