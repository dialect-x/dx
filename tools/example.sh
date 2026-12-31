# Shares the inventory between the launcher and the archive builder.
# Packages start at their manifest and workspaces preserve the checkout layout.
example_inventory() {
  local LC_ALL=C action=$1 requested=${2-} dest=${3-} name kind previous= file part
  local base strip= target seen=' '
  local -a row files=()
  while read -r -a row; do
    if (( ${#row[@]} < 3 )) || [[ ! ${row[0]} =~ ^[a-z][a-z0-9-]*$ || ! $previous < ${row[0]} ]]; then
      echo 'Invalid example list' >&2
      return 1
    fi
    name=${row[0]}
    previous=$name
    kind=${row[1]}
    if [[ $kind != project && $kind != package && $kind != workspace && ( $kind != command || ${row[2]} != "$name.dx" ) ]]; then
      echo "Invalid example entry for $name" >&2
      return 1
    fi
    case $action in
      list) printf '%s\n' "$name" ;;
      commands) if [[ $kind == command ]]; then printf '%s\n' "$name"; fi ;;
      entry)
        if [[ $kind == command && $name == "$requested" ]]; then
          example_entry=$repo/examples/$name.dx
          return
        fi ;;
      copy|install)
        if [[ $action == copy && $name != "$requested" ]]; then continue; fi
        case $kind in
          package) base=examples/$name/ ;;
          workspace) base= ;;
          *) base=examples/ ;;
        esac
        if [[ $action == copy ]]; then strip=$base; fi
        for file in "${row[@]:2}"; do files+=("$base$file"); done ;;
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
    if [[ ! $file =~ ^(host|examples|support/vendor)/(([a-z0-9][a-z0-9.-]*|[.]deps)/)*[A-Za-z0-9][A-Za-z0-9.-]*$ || ! -f $repo/$file ]]; then
      echo "Invalid example file $file" >&2
      return 1
    fi
    part=$file
    while :; do
      if [[ -L $repo/$part ]]; then echo "Unexpected link in $part" >&2; return 1; fi
      [[ $part == */* ]] || break
      part=${part%/*}
    done
    if [[ $action == install && ( -e $dest/$part || -L $dest/$part ) ]]; then
      echo "Existing example directory $part" >&2
      return 1
    fi
  done
  if [[ $action == copy ]]; then mkdir -- "$dest" || return 1; fi
  for file in "${files[@]}"; do
    # Several examples may share one installed module.
    [[ $seen != *" $file "* ]] || continue
    seen+="$file "
    target=${file#"$strip"}
    if [[ $target == */* && ! -d $dest/${target%/*} ]]; then mkdir -p -- "$dest/${target%/*}" || return 1; fi
    cp -- "$repo/$file" "$dest/$target" || return 1
  done
}
