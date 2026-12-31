# Publishes only compiler-checked pairs of source files and replacements.
# Keep each original beside its target until all installed files and other inputs agree.
rename_attributes() {
  if [[ $OSTYPE == darwin* ]]; then stat -f '%d:%i:%l:%Lp' "$1"
  else stat -c '%d:%i:%h:%a' -- "$1"
  fi
}

# Directory link counts can change when we add the replacement or move the original into the stage.
rename_directory() {
  local attributes
  attributes=$(rename_attributes "$1") || return 1
  printf '%s:%s\n' "${attributes%:*:*}" "${attributes##*:}"
}

# Pin the working directory for this operation and reject redirected ancestors.
rename_enter() {
  local full=${rename_targets[$1]}
  cd -P -- "${full%/*}/" && [[ ${PWD%/} == "${full%/*}" ]] || return 1
  target=./${full##*/}
  stage=${rename_stages[$1]-}
  [[ -z $stage || ( -d $stage && ! -L $stage && $(rename_directory "$stage") == "${rename_dirs[$1]}" ) ]]
}

rename_matches() {
  [[ ! -L $1 && -f $1 && $(rename_attributes "$1") == "$2" ]] && cmp -s "$1" "$3"
}

# The link count distinguishes a private replacement from an installed one.
rename_installed() {
  [[ $1 -ef $stage/new ]] && rename_matches "$1" "${rename_new[$2]}" "$rename_inputs/after-$2"
}

# Recheck after withdrawal because an editor can replace the public name between the check and the move.
rename_restore() {
  local i=$1
  [[ -e $stage/old || -L $stage/old ]] || return 0
  if [[ -e $target || -L $target ]]; then
    rename_installed "$target" "$i" && rename_output "$target" "$stage/withdrawn" || return 1
    if ! rename_installed "$stage/withdrawn" "$i"; then
      if publish_preview "$stage/withdrawn" "$target"; then rm -f -- "$stage/withdrawn"; fi
      return 1
    fi
  elif (( i < rename_published )); then
    # Keep a concurrent deletion intact.
    return 1
  fi
  publish_preview "$stage/old" "$target"
}

# Bash 3.2 can discard function locals before EXIT, so use only the transaction's saved globals here.
rename_cleanup() {
  local i target stage ok=1
  trap '' HUP INT TERM
  for (( i=rename_count-1; i>=0; i-- )); do
    if ! rename_enter "$i" || { (( ! rename_complete )) && ! rename_restore "$i"; }; then
      printf 'Rename conflict at %s. Recovery directory: %s/%s\n' \
        "${rename_targets[i]}" "${rename_targets[i]%/*}" "${rename_stages[i]#./}" >&2
      ok=0
      continue
    fi
    rm -f -- "$stage/old" "$stage/new" "$stage/withdrawn" && rmdir -- "$stage" || ok=0
  done
  cleanup_directories
  (( ok )) || exit 1
}

rename_stage() {
  local i=$1 target stage attributes permissions
  rename_enter "$i" && [[ -f $target && ! -L $target && -w $target ]] || return 1
  attributes=$(rename_attributes "$target") || return 1
  [[ $attributes =~ ^[0-9]+:[0-9]+:1:(0?[0-7]{1,3})$ ]] || return 1
  permissions=${BASH_REMATCH[1]}
  (( (8#$permissions & 0222) != 0 )) && cmp -s "$target" "$rename_inputs/before-$i" || return 1
  rename_old[i]=$attributes
  stage=$(mktemp -d ./.dx-rename-XXXXXXXX) || return 1
  rename_stages[i]=$stage
  rename_dirs[i]=$(rename_directory "$stage") || { rmdir "$stage"; return 1; }
  rename_count=$((i+1))
  (set -C; cat "$rename_inputs/after-$i" > "$stage/new") && chmod "$permissions" "$stage/new" || return 1
  attributes=$(rename_attributes "$stage/new") || return 1
  [[ ${attributes##*:} == "$permissions" && ${attributes%:*} == *:1 ]] || return 1
  rename_new[i]=${attributes%:*:*}:2:$permissions
}

rename_publish() {
  local i=$1 target stage
  rename_enter "$i" &&
    rename_matches "$target" "${rename_old[i]}" "$rename_inputs/before-$i" &&
    rename_output "$target" "$stage/old" &&
    rename_matches "$stage/old" "${rename_old[i]}" "$rename_inputs/before-$i" &&
    publish_preview "$stage/new" "$target" || return 1
  rename_published=$((i+1))
}

rename_verify() {
  local i=$1 target stage
  rename_enter "$i" &&
    rename_matches "$stage/old" "${rename_old[i]}" "$rename_inputs/before-$i" &&
    rename_installed "$target" "$i"
}

# A fresh inventory catches added callers and changes outside the edited files without recompilation.
rename_confirm() {
  "${plain_compiler[@]}" --dir "$rename_root::." --dir "$repo/std::std" "$compiler" \
    --std-preopen --entry . rename -- --all "$rename_root" "$repo" --confirm < "$rename_inputs/snapshot"
}

apply_project_rename() {
  local name i
  rename_root=$1 rename_inputs=$2
  rename_targets=() rename_stages=() rename_dirs=() rename_old=() rename_new=()
  rename_count=0 rename_published=0 rename_complete=0
  trap rename_cleanup EXIT
  trap 'echo "Project rename interrupted." >&2; exit 1' HUP INT TERM
  while IFS= read -r -d '' name; do
    [[ $name == *.dx && $name != /* && /${name}/ != */../* && /${name}/ != */./* && $name != *//* ]] || exit 1
    rename_targets[rename_count]=${rename_root%/}/$name
    if ! rename_stage "$rename_count"; then
      echo "Cannot stage rename for $name. Check for links, permission or source changes." >&2
      exit 1
    fi
  done < "$rename_inputs/paths"
  (( rename_count > 0 )) && [[ -z $name ]] || { echo 'Incomplete rename input.' >&2; exit 1; }
  rename_confirm || exit 1
  for (( i=0; i<rename_count; i++ )); do
    rename_publish "$i" || { echo "Cannot publish rename for ${rename_targets[i]}." >&2; exit 1; }
  done
  rename_confirm || exit 1
  for (( i=0; i<rename_count; i++ )); do
    rename_verify "$i" || { echo "File changed during rename: ${rename_targets[i]}" >&2; exit 1; }
  done
  rename_complete=1
  if (( rename_count == 1 )); then echo 'Updated 1 file.'
  else echo "Updated $rename_count files."
  fi
}
