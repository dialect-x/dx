# Shares the inventory between the launcher and the archive builder.
# A command starts with its runnable entry and a project contains editable files only.
example_inventory() {
  local LC_ALL=C action=$1 requested=${2-} dest=${3-} name kind previous= file part
  local -a row files=()
  while read -r -a row; do
    if (( ${#row[@]} < 3 )) || [[ ! ${row[0]} =~ ^[a-z][a-z0-9-]*$ || ! $previous < ${row[0]} ]]; then
      echo 'Invalid example list' >&2
      return 1
    fi
    name=${row[0]}
    previous=$name
    kind=${row[1]}
    if [[ $kind != project && ( $kind != command || ${row[2]} != "$name.dx" ) ]]; then
      echo "Invalid example entry for $name" >&2
      return 1
    fi
    case $action in
      list) printf '%s\n' "$name" ;;
      commands) if [[ $kind == command ]]; then printf '%s\n' "$name"; fi ;;
      entry)
        if [[ $kind == command && $name == "$requested" ]]; then
          example_entry=$repo/app/$name.dx
          return
        fi ;;
      copy) if [[ $name == "$requested" ]]; then files=("${row[@]:2}"); fi ;;
      install) files+=("${row[@]:2}") ;;
    esac
  done < "$repo/tools/examples.txt"
  if [[ -z $previous ]] || (( ${#row[@]} )); then echo 'Invalid example list' >&2; return 1; fi
  case $action in
    list|commands|entry) return 0 ;;
  esac
  if (( ! ${#files[@]} )); then
    echo 'Unknown example. Use dx example --list to see the available names.' >&2
    return 2
  fi

  # Validate every source before creating the caller's directory.
  for file in "${files[@]}"; do
    if [[ ! $file =~ ^([a-z0-9][a-z0-9.-]*/)*[A-Za-z0-9][A-Za-z0-9.-]*$ || ! -f $repo/app/$file ]]; then
      echo "Invalid example file $file" >&2
      return 1
    fi
    part=app/$file
    while [[ $part == */* ]]; do
      if [[ -L $repo/$part ]]; then echo "Unexpected link in $part" >&2; return 1; fi
      part=${part%/*}
    done
  done
  if [[ -L $repo/app ]]; then echo 'Unexpected link in app' >&2; return 1; fi
  mkdir -- "$dest" || return 1
  for file in "${files[@]}"; do
    if [[ $file == */* ]]; then mkdir -p -- "$dest/${file%/*}" || return 1; fi
    cp -- "$repo/app/$file" "$dest/$file" || return 1
  done
}
