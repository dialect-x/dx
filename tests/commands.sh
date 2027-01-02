#!/usr/bin/env bash
set -euo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
# Send the whole request to the full runner if any group or option needs it.
(( $# )) || exec node "$repo/tests/commands.mjs"
original=("$@")
full_suite() {
  local option
  for option in "${original[@]}"; do
    if [[ $option == --scripts ]]; then
      echo 'Use --scripts with runner options only' >&2
      exit 2
    fi
  done
  exec node "$repo/tests/commands.mjs" "${original[@]}"
}

# Match the host before deciding whether a named group can run without Node.
native_scope() {
  [[ $1 == native || ( $1 == linux-amd64 && $OSTYPE == linux* && $HOSTTYPE == x86_64 ) ]] || false
}

# Expand the same ordered groups as the mixed runner without loading a compiler.
list_groups() {
  local scope name rest
  while read -r scope name rest || [[ -n $scope ]]; do
    case $scope in
      all) ;;
      native|linux-amd64) "$native" && native_scope "$scope" || continue ;;
      *) echo "Invalid command scope $scope" >&2; return 1 ;;
    esac
    printf '%s\n' "$name"
  done < "$repo/tests/command-groups.txt"
}

unset DX_COMPILER
native=false
timings=false
preview=false
all_scripts=false
mixed=false
needs_native=false
changed=
jobs=
names=()
scripts=()
flags=()
select_script() {
  local scope name kind script flag seen
  for seen in "${names[@]-}"; do
    [[ $seen != "$1" ]] || return 0
  done
  while read -r scope name kind script flag; do
    [[ $name == "$1" ]] || continue
    if [[ $kind != script ]]; then
      # A named native Bash group with no substitutions can use the same worker.
      [[ ${2-} == --named && $kind == bash && -z $flag ]] && native_scope "$scope" || continue
      needs_native=true
    fi
    names+=("$name")
    scripts+=("$script")
    flags+=("$flag")
    return 0
  done < "$repo/tests/command-groups.txt"
  return 1
}

# Select a native Bash check from its script, a fixture or a packaged example input.
# Other mixed groups still need a mapping for their own entry point.
select_entry() {
  local scope name kind script rest
  [[ ! -L $repo/$1 ]] || return 1
  while read -r scope name kind script rest; do
    [[ $name == "$2" ]] || continue
    if [[ $scope == native && $kind == bash && -z $rest &&
          ( $1 == "$script" || $1 == tests/fixtures/* || $1 == examples/* ||
            $1 == tools/example.sh || $1 == tools/examples.txt ) ]]; then
      [[ -f $repo/$script && ! -L $repo/$script ]] || return 1
      if "$native"; then
        select_script "$name" --named
      else
        printf 'Use --native to include %s for %s\n' "$name" "$1" >&2
      fi
      return 0
    fi
    [[ $scope == all ]] || continue
    if [[ $1 == examples/* || $1 == host/* || $1 == support/vendor/* ]]; then
      [[ $kind == node && $script == --test && $rest == *.test.mjs && -f $repo/$rest && ! -L $repo/$rest ]] || continue
    else
      [[ $1 == tests/*.mjs && $script == "$1" && ( $kind == node || $kind == wasi ) ]] || continue
    fi
    mixed=true
    names+=("$name")
    return 0
  done < "$repo/tests/command-groups.txt"
  return 1
}

# A row may grow or shrink while retaining the order of the shorter list.
select_consumer_changes() {
  local group next=0 seen=' ' shrinking=false
  local -a previous groups
  read -r -a previous <<< "$1"
  read -r -a groups <<< "$2"
  if (( ${#groups[@]} < ${#previous[@]} )); then
    shrinking=true
    read -r -a previous <<< "$2"
    read -r -a groups <<< "$1"
  fi
  (( ${#groups[@]} > ${#previous[@]} )) || return 1
  for group in "${groups[@]}"; do
    [[ $seen != *" $group "* ]] || return 1
    seen+="$group "
    if (( next < ${#previous[@]} )) && [[ $group == "${previous[next]}" ]]; then
      next=$((next + 1))
    else
      select_script "$group" || select_entry "$3" "$group" || return 1
      if "$shrinking"; then
        removed_groups+=("$group")
      else
        inserted_groups+="$group "
      fi
    fi
  done
  (( next == ${#previous[@]} )) || false
}

# Keep new library boundaries and linked directories on the full integration path.
example_input() {
  local path=$1 dir
  if [[ $path == tools/example.sh || $path == tools/examples.txt ]]; then
    [[ ! -L $repo/tools ]] || false
    return
  fi
  [[ ! -L $repo/examples ]] || return 1
  if [[ $path =~ ^examples/(shared/)?[a-z0-9][a-z0-9-]*(\.test)?\.dx$ ]]; then
    [[ $path != examples/shared/* || ! -L $repo/examples/shared ]] || false
    return
  fi
  [[ $path =~ ^examples/([a-z0-9][a-z0-9-]*)/([a-z0-9][a-z0-9-]*(\.test)?\.dx|wit/[a-z0-9][a-z0-9-]*\.wit)$ ]] || return 1
  dir=examples/${BASH_REMATCH[1]}
  [[ ! -L $repo/$dir && -f $repo/$dir/lib.dx && ! -L $repo/$dir/lib.dx &&
     ( $path != "$dir"/wit/* || ! -L $repo/$dir/wit ) ]] &&
    git -C "$repo" cat-file -e "$changed:$dir/lib.dx" 2>/dev/null
}

# Limit support mappings to direct inputs of a library already present in the base revision.
support_input() {
  local path=$1 dir=support
  [[ ! -L $repo/support && $path != */lib.dx ]] || return 1
  if [[ $path =~ ^support/vendor/([a-z0-9][a-z0-9-]*)/[a-z0-9][a-z0-9-]*(\.test)?\.dx$ ]]; then
    dir=support/vendor/${BASH_REMATCH[1]}
    [[ ! -L $repo/support/vendor && ! -L $repo/$dir ]] || return 1
  else
    [[ $path == support/README.md || $path =~ ^support/[a-z0-9][a-z0-9-]*(\.test)?\.dx$ ]] || return 1
  fi
  [[ -f $repo/$dir/lib.dx && ! -L $repo/$dir/lib.dx ]] &&
    git -C "$repo" cat-file -e "$changed:$dir/lib.dx" 2>/dev/null
}

# A removed consumer must appear among the additions to another input.
select_inventory_changes() {
  local group inserted_groups=' '
  local removed_groups=()
  local file=$1 row input consumers index=0 added=0 keys=' ' key flag previous
  local old=()
  [[ -f $repo/$file && ! -L $repo/$file ]] || return 1
  git -C "$repo" cat-file blob "$changed:$file" >"$work/previous" || return 1
  while IFS= read -r row || [[ -n $row ]]; do
    old+=("$row")
    if [[ $file == tests/command-groups.txt ]]; then
      read -r _ key _ <<< "$row"
    else
      read -r key _ <<< "$row"
    fi
    keys+="$key "
  done < "$work/previous"
  [[ -z $(tail -c 1 "$repo/$file") ]] || return 1
  select_script script-runner || return 1
  while IFS= read -r row; do
    if (( index < ${#old[@]} )) && [[ $row == "${old[index]}" ]]; then
      index=$((index + 1))
      continue
    fi
    previous=
    if [[ $file == tests/command-groups.txt ]]; then
      read -r _ key _ input flag <<< "$row"
      [[ $row == "all $key script $input${flag:+ $flag}" && $key =~ ^[a-z0-9][a-z0-9-]*$ &&
         $input =~ ^tests/commands/[a-z0-9][a-z0-9-]*\.sh$ &&
         ( -z $flag || $flag == --compiler || $flag == --native || $flag == --check ) ]] || return 1
      [[ $keys != *" $key "* ]] || return 1
      consumers=$key
    else
      read -r input consumers <<< "$row"
      [[ $input == tests/fixtures/* || $input =~ ^tests/commands/[a-z0-9][a-z0-9-]*\.sh$ ||
         $input =~ ^verify/[a-z0-9][a-z0-9-]*(\.test)?\.dx$ ]] ||
        example_input "$input" || support_input "$input" || return 1
      [[ $input != *..* && -n $consumers ]] || return 1
      key=$input
      if [[ $keys == *" $key "* ]]; then
        (( index < ${#old[@]} )) && [[ ${old[index]} == "$key "* ]] || return 1
        previous=${old[index]#* }
        index=$((index + 1))
      fi
    fi
    [[ -f $repo/$input && ! -L $repo/$input ]] || return 1
    select_consumer_changes "$previous" "$consumers" "$input" || return 1
    added=$((added + 1))
    keys+="$key "
  done < "$repo/$file"
  (( added && index == ${#old[@]} )) || return 1
  for group in "${removed_groups[@]-}"; do
    [[ -n $group ]] || continue
    [[ $inserted_groups == *" $group "* ]] || return 1
    inserted_groups=${inserted_groups/" $group "/ }
  done
}

while (( $# )); do
  case $1 in
    --native) native=true ;;
    --list) preview=true ;;
    --scripts) all_scripts=true ;;
    --changed)
      if (( ${#names[@]} || $# > 2 )) || [[ ${2-} == -* ]]; then
        echo 'Use --changed [BASE] after options and without explicit groups' >&2
        exit 2
      fi
      original=("${original[@]:0:${#original[@]}-$#}")
      changed=$(git -C "$repo" rev-parse --verify "${2-HEAD}^{commit}")
      break ;;
    --timings) timings=true ;;
    --compiler|--compiler=*)
      if [[ $1 == --compiler ]]; then shift; compiler=${1-}; else compiler=${1#*=}; fi
      if [[ ! -f $compiler ]]; then
        echo '--compiler requires a standalone compiler file' >&2
        exit 2
      fi
      [[ $compiler == /* ]] || compiler=$PWD/$compiler
      export DX_COMPILER=$compiler ;;
    --jobs|--jobs=*)
      if [[ $1 == --jobs ]]; then shift; jobs=${1-}; else jobs=${1#*=}; fi
      if [[ $jobs == 0 ]]; then
        echo '--jobs requires a positive integer' >&2
        exit 2
      fi
      [[ $jobs =~ ^[1-9][0-9]{0,14}$ ]] || full_suite ;;
    -*|'') full_suite ;;
    *) select_script "$1" --named || full_suite ;;
  esac
  shift
done
# A group name can precede --native.
if "$needs_native" && ! "$native"; then full_suite; fi
if "$all_scripts"; then
  if [[ -n $changed ]] || (( ${#names[@]} )); then
    echo 'Use --scripts without --changed or group names' >&2
    exit 2
  fi
  while read -r scope name kind script flag; do
    [[ $kind == script ]] || continue
    [[ $scope == all ]] || { echo "Invalid script scope for $name" >&2; exit 1; }
    names+=("$name")
    scripts+=("$script")
    flags+=("$flag")
  done < "$repo/tests/command-groups.txt"
  (( ${#names[@]} )) || { echo 'No command scripts registered' >&2; exit 1; }
  if "$preview"; then printf '%s\n' "${names[@]}"; exit 0; fi
elif [[ -z $changed ]]; then
  if "$preview"; then list_groups; exit 0; fi
  if (( ! ${#names[@]} )); then full_suite; fi
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/dx-commands.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'wait || true; rm -rf -- "$work"' EXIT
if [[ -n $changed ]]; then
  git -C "$repo" diff --no-renames --name-only -z "$changed" -- > "$work/changes"
  git -C "$repo" ls-files --others --exclude-standard -z >> "$work/changes"
  while IFS= read -r -d '' path; do
    case $path in
      tests/command-inputs.txt|tests/command-groups.txt)
        if select_inventory_changes "$path"; then continue; fi
        echo 'Changed command mapping requires the full command suite' >&2
        if "$preview"; then list_groups; exit 0; fi
        rm -rf -- "$work"
        full_suite ;;
    esac
    matched=false
    while read -r scope name kind script flag; do
      if [[ $kind == script && $script == "$path" && -f $repo/$script ]]; then
        select_script "$name"
        matched=true
      elif [[ $scope == native && $kind == bash && $script == "$path" ]] && select_entry "$path" "$name"; then
        matched=true
      fi
    done < "$repo/tests/command-groups.txt"
    listed=false
    while read -r input consumers; do
      [[ $input == "$path" ]] || continue
      listed=true
      [[ -f $repo/$input && -n $consumers ]] || continue
      read -r -a groups <<< "$consumers"
      for group in "${groups[@]}"; do
        if ! select_script "$group" && ! select_entry "$input" "$group"; then
          echo "Unknown command group $group for $input" >&2
          exit 1
        fi
      done
      matched=true
    done < "$repo/tests/command-inputs.txt"
    if ! "$matched"; then
      case $path in
        # The editor tests its own files independently of the CLI.
        plugins/vscode/*|spec.md|AGENTS.md|README.md|examples/README.md|docs/*.md|.claude/skills/*.md)
          "$listed" || continue ;;
      esac
      printf 'Shared or unrecognized input %q requires the full command suite\n' "$path" >&2
      if "$preview"; then list_groups; exit 0; fi
      rm -rf -- "$work"
      full_suite
    fi
  done < "$work/changes"
  if (( ! ${#names[@]} )); then
    if ! "$preview"; then echo 'No changed command checks'; fi
    exit 0
  fi
  if "$preview"; then printf '%s\n' "${names[@]}"; exit 0; fi
  if "$mixed"; then
    original+=("${names[@]}")
    rm -rf -- "$work"
    full_suite
  fi
fi
cd "$repo"
if "$all_scripts"; then
  # Record even a fallback whose caller ignores the failed command.
  cat > "$work/node" <<'SH'
#!/bin/sh
printf '%s\n' "$1" >> "${0%/*}/node-calls"
exit 121
SH
  chmod +x "$work/node"
  export PATH="$work:$PATH"
fi
if [[ -z ${DX_COMPILER-} ]]; then
  if [[ ! -f lib/dx.wasm ]]; then
    echo 'Missing compiler seed. Run tools/seed.sh or pass --compiler FILE.wasm.' >&2
    exit 1
  fi
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$work/dx.wasm"
  export DX_COMPILER=$work/dx.wasm
fi
export DX_CACHE_DIR=$work/cache

run_group() {
  local i=$1 flag=${flags[$1]}
  local args=()
  case $flag in
    --exports) args=(--exports --compiler "$DX_COMPILER" --jobs "$jobs") ;;
    --compiler) args=(--compiler "$DX_COMPILER") ;;
    --check) args=(--check) ;;
    --native) if "$native"; then args=(--native); fi ;;
    '') ;;
    *) echo "Invalid script option $flag" >&2; return 1 ;;
  esac
  # Bash 3.2 can return success after a syntax error when the script has an EXIT trap.
  if (( BASH_VERSINFO < 4 )); then bash -n "${scripts[i]}" || return $?; fi
  bash "${scripts[i]}" ${args[@]+"${args[@]}"}
}

source "$repo/tests/group-runner.sh"
if "$timings"; then
  source "$repo/tests/command-time.sh"
  TIMEFORMAT='%2R'
  # Preserve live diagnostics while capturing only the shell's elapsed time.
  { time run_groups 2>&4; } 4>&2 2> "$work/total"
  report_command_time total "$(< "$work/total")"
else
  TIMEFORMAT=
  run_groups
fi
if "$all_scripts" && [[ -f $work/node-calls ]]; then
  echo 'Unexpected Node calls during --scripts' >&2
  cat "$work/node-calls" >&2
  exit 1
fi
(( ! failed )) || exit 1
echo 'dX command checks passed'
