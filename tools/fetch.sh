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
        [[ $query != fetch-offline && -z $job ]] || exit 1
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
        mkdir "$job/snapshot"
        printf '%s\n' "${job##*/}" >&3 ;;
      blobs)
        [[ -n $job ]] || exit 1
        fetch_git cat-file --batch < "$job/ids" >| "$job/batch"
        printf 'ok\n' >&3 ;;
      cleanup)
        [[ -n $job ]] || exit 1
        rm -rf -- "$job/snapshot"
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

# A private reply pipe keeps repository names and binary payloads out of the command grammar.
if [[ -z $work ]]; then stream_work; fi
mkfifo "$work/replies"
set -o pipefail
local -a grants=(--dir "$root::.")
if [[ $query == fetch-offline ]]; then grants+=(--dir "$restore_from::snapshots"); fi
local run_module
local -a invocation
if default_manifest_tool "$compiler" fetch </dev/null 2>/dev/null; then
  invocation=("${compiler_runner[@]}" "${grants[@]}" "$run_module" "$entry" "$query")
else
  invocation=("${plain_compiler[@]}" "${grants[@]}" "$compiler" --entry "$entry" "$query")
fi
"${invocation[@]}" < "$work/replies" | fetch_host 3> "$work/replies"
