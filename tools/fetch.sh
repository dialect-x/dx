# The compiler chooses each pin and validates the tree, batch, inventory and lock.
# Always stage the provider files beside the destination so the final rename stays on one filesystem.
fetch_git() {
  env -i PATH="$PATH" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 \
    GIT_ALLOW_PROTOCOL=file:https git -C "${git_home:-$job}" "$@" 3>&- || exit 1
}

# Keep the registry in private scratch space for the second Git host in a combined proposal.
fetch_revision() {
  if [[ -n $registry_lock && ${#registry_request[@]} -gt 0 ]]; then
    git_home=$work/registry
    mkdir -- "$git_home"
    printf '%s\n' "$key" > "$work/registry-pin"
  fi
  fetch_git init --quiet --bare --template= --object-format="$format" </dev/null
  fetch_git -c http.followRedirects=false fetch --quiet --no-tags --no-recurse-submodules \
    --no-auto-gc --depth=1 -- "$source" "$commit" </dev/null
  if [[ $(fetch_git cat-file -t "$commit" </dev/null) != commit ]]; then
    echo 'Expected a Git commit ID' >&2
    exit 1
  fi
}

fetch_host() (
  set -eu
  cache=$dir/_build/dx-deps
  if (( ${#registry_request[@]} )); then cache=$work/_build/dx-deps; fi
  job=
  local -a keys=()
  local git_home=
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
        [[ ( $query == fetch || $query == fetch-locked || $query == fetch-print-lock ) && -z $job ]] || exit 1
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
        git_home=
        if [[ $key == "$registry_pin" ]]; then git_home=$work/registry; fi
        for (( i=0; i<${#keys[@]}; ++i )); do
          if [[ ${keys[i]} == "$key" ]]; then job=${jobs[i]}; break; fi
        done
        if [[ -z $job ]]; then
          mkdir -p -- "$cache"
          job=$(mktemp -d "$cache/.fetch-XXXXXXXX")
          jobs+=("$job")
          if [[ -z $git_home ]]; then fetch_revision; fi
          fetch_git ls-tree -rz "$commit" </dev/null > "$job/tree"
          keys+=("$key")
        fi
        # Each package needs an unused path even when only one batch needs staging.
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

fetch_export() (
  local export_stage export_target label first=$entry index=1
  local -a grants=() options=()
  if [[ -n $export_to ]]; then
    prepare_directory_export "$export_to" snapshot
    grants+=(--dir "$export_stage::.")
  else
    options+=(--plan)
  fi
  if [[ -n $unpack ]]; then options+=("$unpack_mode" "$unpack"); fi
  if [[ -n $candidate ]]; then options+=("${inspection[@]}"); fi
  if [[ -n $input_flag ]]; then options+=("$input_flag"); fi
  grants+=(--dir "$root::project")
  if [[ -n $candidate ]]; then grants+=(--dir "$work/proposal::proposal"); fi
  # Keep the original single-project export protocol for older compilers.
  if [[ -z $export_to || $# -gt 1 ]]; then
    if [[ -n $workspace ]]; then options+=(--workspace)
    else options+=(--projects)
    fi
    options+=("${1-.}" "$entry")
    if (( $# )); then shift; fi
    for label in "$@"; do
      resolve_library_directory "$label"
      if [[ -z $workspace ]]; then
        grants+=(--dir "$root::project$index")
        ((index+=1))
      fi
      options+=("$label" "$entry")
    done
  fi
  entry=$first
  fetch_prepare "${grants[@]}"
  if (( ${#options[@]} )); then invocation+=(-- "${options[@]}"); fi
  "${invocation[@]}" | fetch_host 3>/dev/null >"$work/export-pins"
  if [[ -n $export_to ]]; then publish_directory_export; fi
  cat "$work/export-pins"
)

# Give connected commands a reply pipe while keeping the offline modes off the Git path.
fetch_connected() {
  local replies=$work/${1:-replies}
  mkfifo "$replies"
  "${invocation[@]}" < "$replies" | fetch_host 3> "$replies"
}

# Keep the project grant first and the review directory separate from the live workspace.
fetch_update() (
  local export_stage export_target project=$root
  # An accepted update stages the live files, which follow the caller's umask.
  if [[ $update_action != --accept-update ]]; then umask 077; fi
  if [[ $update_action == --prepare-update ]]; then
    prepare_directory_export "$update_dir" update
    update_dir=$export_stage
  else
    while [[ $update_dir == */ && $update_dir != / ]]; do update_dir=${update_dir%/}; done
    if [[ -L $update_dir ]] || ! physical_directory "$update_dir"; then
      echo "Expected an update directory without :: in its path: $update_dir" >&2
      exit 1
    fi
    update_dir=$root
  fi
  fetch_prepare --dir "$project::." --dir "$update_dir::update"
  invocation+=(-- "$update_action" ${report_options[@]+"${report_options[@]}"})
  if [[ $update_action == --resolve-update && ${report_options[0]-} != --offline ]]; then
    fetch_connected
  elif [[ -n $observations ]]; then
    if [[ $observations != - ]]; then exec < "$observations"; fi
    "${invocation[@]}"
  else
    "${invocation[@]}" </dev/null
  fi
  if [[ -n $registry_lock ]]; then
    # Reuse only the exact source and commit selected by the manifest reader.
    # The normal resolver still verifies every snapshot before publishing the proposal.
    registry_request=()
    IFS= read -r registry_pin < "$work/registry-pin"
    fetch_prepare --dir "$project::." --dir "$update_dir::update"
    invocation+=(-- --resolve-update)
    fetch_connected lock-replies
  fi
  if [[ $update_action == --prepare-update ]]; then publish_directory_export; fi
)

if [[ -z $work ]]; then stream_work; fi
set -o pipefail
local -a invocation
local registry_pin=
if (( ${#registry_request[@]} )); then
  # Resolve local repositories from the caller's directory without granting the project to the reader.
  local project_entry=$entry
  entry=.
  fetch_prepare --dir "$work::."
  invocation+=(-- --registry "${registry_request[@]}" ${report_options[@]+"${report_options[@]}"})
  if [[ -z $registry_nickname ]]; then
    fetch_connected
  else
    # Git paths eligible for a pin cannot contain line breaks.
    # Pass the selected directory to the offline proposal writer after the Git host exits.
    fetch_connected > "$work/selection"
    IFS= read -r registry_directory < "$work/selection"
    entry=$project_entry
    update_action=--prepare-update
    report_options=(--add-git "$registry_nickname" "${registry_request[0]}" "${registry_request[1]}")
    if [[ $registry_directory != . ]]; then report_options+=(--directory "$registry_directory"); fi
    fetch_update
  fi
elif [[ -n $update_action ]]; then
  fetch_update
elif [[ $query == fetch-export ]]; then
  fetch_export "$@"
else
  local -a grants=(--dir "$root::.") options=()
  if [[ $query == fetch-offline ]]; then
    local directory index=0
    for directory in "${restore_from[@]}"; do
      grants+=(--dir "$directory::snapshots$index")
      ((index+=1))
    done
  fi
  if [[ -n $candidate ]]; then
    grants+=(--dir "$work/proposal::proposal")
    options+=("${inspection[@]}")
  fi
  # Keep the original single-source request for older compilers.
  if (( ${#restore_from[@]} > 1 )); then options+=(--sources "${restore_from[@]}"); fi
  fetch_prepare "${grants[@]}"
  if (( ${#options[@]} )); then invocation+=(-- "${options[@]}"); fi
  fetch_connected
fi
