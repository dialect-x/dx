# The compiler chooses each pin and validates the tree, batch, inventory and lock.
# Keep Git and all provider files in a private directory beside the snapshot destination.
fetch_git() {
  env -i PATH="$PATH" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    GIT_ALLOW_PROTOCOL=file:https git -C "$job" "$@" 3>&- || exit 1
}

fetch_host() (
  set -eu
  cache=$dir/_build/dx-deps
  job=
  local -a keys=()
  # Keep cleanup paths in the subshell after Bash 3.2 drops function locals.
  jobs=()
  trap 'for private in ${jobs[@]+"${jobs[@]}"}; do rm -rf -- "$private"; done' EXIT
  while IFS= read -r request; do
    case $request in
      restore)
        [[ $query == fetch-offline && ${#jobs[@]} == 0 ]] || exit 1
        private=$(mktemp -d "$cache/.fetch-XXXXXXXX")
        jobs+=("$private")
        printf '%s\n' "${private##*/}" >&3 ;;
      fetch)
        [[ ( $query == fetch || $query == fetch-locked ) && -z $job ]] || exit 1
        IFS= read -r commit
        [[ $commit =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || exit 1
        IFS= read -r source
        case $source in
          https://*) ;;
          *) source=$dir/$source ;;
        esac
        format=sha1
        if [[ ${#commit} == 64 ]]; then format=sha256; fi
        key=$commit:$source
        for (( i=0; i<${#keys[@]}; ++i )); do
          if [[ ${keys[i]} == "$key" ]]; then job=${jobs[i]}; break; fi
        done
        if [[ -z $job ]]; then
          mkdir -p -- "$cache"
          job=$(mktemp -d "$cache/.fetch-XXXXXXXX")
          jobs+=("$job")
          fetch_git init --quiet --bare --template= --object-format="$format" </dev/null
          fetch_git -c http.followRedirects=false fetch --quiet --no-tags --no-recurse-submodules \
            --depth=1 -- "$source" "$commit" </dev/null
          if [[ $(fetch_git cat-file -t "$commit" </dev/null) != commit ]]; then
            echo 'Expected a Git commit ID' >&2
            exit 1
          fi
          fetch_git ls-tree -rz "$commit" </dev/null > "$job/tree"
          keys+=("$key")
        fi
        # The batch reader creates the snapshot directory after checking the selected blobs.
        if [[ -e $job/snapshot || -L $job/snapshot ]]; then
          echo 'Expected an unused snapshot staging path.' >&2
          exit 1
        fi
        printf '%s\n' "${job##*/}" >&3 ;;
      blobs)
        [[ -n $job ]] || exit 1
        fetch_git cat-file --batch < "$job/ids" >| "$job/batch"
        printf 'ok\n' >&3 ;;
      cleanup)
        [[ -n $job ]] || exit 1
        # Publishing a new snapshot moves the directory out of the job.
        if [[ -e $job/snapshot || -L $job/snapshot ]]; then rm -rf -- "$job/snapshot"; fi
        job=
        printf 'ok\n' >&3 ;;
      done)
        [[ -z $job ]] || exit 1
        cat
        exit 0 ;;
      *)
        echo 'The selected compiler returned an incompatible fetch plan response. Omit --compiler and unset DX_COMPILER to use the default compiler.' >&2
        exit 1 ;;
    esac
  done
  exit 1
)

# Keep the command and bundled helper on the same protocol and directory grants.
fetch_prepare() {
  local run_module
  if default_manifest_tool "$compiler" fetch </dev/null 2>/dev/null; then
    invocation=("${compiler_runner[@]}" "$@" "$run_module" "$entry" "$query")
  else
    invocation=("${plain_compiler[@]}" "$@" "$compiler" --entry "$entry" "$query")
  fi
}

# Stage beside the requested destination, even when the project is on another filesystem.
fetch_export() (
  local parent leaf stage target=$export_to
  while [[ $target == */ && $target != / ]]; do target=${target%/}; done
  leaf=${target##*/}
  case $leaf in ''|.|..) echo 'Expected a new snapshot directory.' >&2; exit 1 ;; esac
  if [[ $target == */* ]]; then parent=${target%/*}; else parent=.; fi
  parent=$(cd -P -- "${parent:-/}" && printf '%s/' "$PWD")
  target=${parent%/}/$leaf
  if [[ $target == *::* || -e $target || -L $target ]]; then
    echo "Expected a new snapshot directory without :: in its path: $export_to" >&2
    exit 1
  fi
  stage=$(mktemp -d "${parent%/}/.dx-export-XXXXXXXX")
  cleanup_on_exit "$stage"
  fetch_prepare --dir "$stage::." --dir "$root::project"
  "${invocation[@]}" </dev/null | fetch_host 3>/dev/null >"$work/export-pins"
  # Reserve the name after verification so two concurrent exports cannot replace each other.
  mkdir -m 700 -- "$target"
  if ! rename_output "$stage" "$target"; then
    rmdir -- "$target" 2>/dev/null || :
    exit 1
  fi
  trap - EXIT
  cat "$work/export-pins"
)

if [[ -z $work ]]; then stream_work; fi
set -o pipefail
local -a invocation
if [[ $query == fetch-export ]]; then
  fetch_export
else
  # A private reply pipe keeps repository names and binary payloads out of the command grammar.
  mkfifo "$work/replies"
  local -a grants=(--dir "$root::.")
  if [[ $query == fetch-offline ]]; then grants+=(--dir "$restore_from::snapshots"); fi
  fetch_prepare "${grants[@]}"
  "${invocation[@]}" < "$work/replies" | fetch_host 3> "$work/replies"
fi
