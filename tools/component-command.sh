# Hash standard input or a bounded batch of named files in order.
component_checksum() {
  if type -P sha256sum >/dev/null; then sha256sum "$@"
  elif [[ $OSTYPE == darwin* && $# == 0 ]] && type -P openssl >/dev/null; then
    # Preserve the stdin marker in existing component records.
    local value
    value=$(portable_digest) && printf '%s  -\n' "$value"
  else shasum -a 256 "$@"
  fi
}

# Stage only declared packages and remember their files for output alias checks.
component_package() {
  local dir=$1 dest=$2 allow_empty=$3 parent file name sum count=0
  local -a files=() digests=()
  shift 3
  if [[ $dir != "$root" && $dir != "${root%/}/"* ]]; then
    echo 'WIT directory outside the granted workspace' >&2
    return 1
  fi
  if [[ -n $allow_empty && ! -e $dir && ! -L $dir ]]; then mkdir -- "$dest"; return; fi
  parent=$dir
  while [[ $parent != "$root" ]]; do
    if [[ -L $parent || ! -d $parent ]]; then
      echo 'Expected a local WIT directory without symlinks' >&2
      return 1
    fi
    parent=${parent%/*}
    parent=${parent:-/}
  done
  if (( $# )); then
    while (( $# )); do
      digests+=("$1")
      files+=("$dir/$2")
      shift 2
    done
  else
    if [[ -e $dir/deps || -L $dir/deps ]]; then
      echo "Declare WIT dependencies in lib.dx instead of using $dir/deps" >&2
      return 1
    fi
    files=("$dir"/*.wit)
  fi
  if [[ -z $allow_empty ]] && (( ! ${#files[@]} )); then echo "No .wit files in $dir" >&2; return 1; fi
  mkdir -- "$dest"
  # Bash 3.2 treats an empty array as unset when staging the first contract.
  for file in ${files[@]+"${files[@]}"}; do
    if [[ -L $file || ! -f $file ]]; then
      echo "Expected a regular WIT file: $file" >&2
      return 1
    fi
    if (( ${#digests[@]} )); then
      name=${file##*/}
      cp -- "$file" "$dest/"
      sum=$(component_checksum <"$dest/$name")
      if [[ ${sum%% *} != "${digests[count]}" ]]; then
        echo "Git dependency content differs from dx.lock: $file" >&2
        return 1
      fi
      (( ++count ))
    fi
  done
  # Unpinned packages can stage several files at once without checking a lock after each copy.
  if (( ! ${#digests[@]} )); then
    for (( count=0; count<${#files[@]}; count+=64 )); do
      cp -- "${files[@]:count:64}" "$dest/"
    done
  fi
  if (( ${#files[@]} )); then sources+=("${files[@]}"); fi
}

# Publish only the WIT files already read by the package checker.
# Keep the export reservation separate from the component command's scratch directory.
component_export_wit() (
  local export_target export_stage package parent
  prepare_directory_export "$1" WIT
  # Compare directory identities so aliases cannot place the output inside an input.
  parent=${export_target%/*}
  while [[ -n $parent ]]; do
    for package in "${packages[@]}" "$PWD/_build/dx-deps"; do
      if [[ $parent -ef $package ]]; then
        echo "Choose a WIT destination outside the input packages and dependency cache: $1" >&2
        exit 1
      fi
    done
    parent=${parent%/*}
  done
  cp -R -- "$work/wit/." "$export_stage/"
  publish_directory_export
)

# Replace staged paths in diagnostics, matching longer dependency indices first.
component_tool() {
  local message i staged=$work/wit pattern
  if wasm-tools "$@" 2>|"$work/tool-error"; then return 0; fi
  message=$(<"$work/tool-error")
  # Bash 3.2 treats a literal slash in a quoted pattern as the replacement separator.
  pattern="failed to parse dependency directory: $staged/deps: "
  message=${message//"$pattern"/}
  for (( i=${#packages[@]}-1; i>0; --i )); do
    pattern=$staged/deps/$((i-1))
    message=${message//"$pattern"/"${packages[i]}"}
  done
  # Assign before printing because Bash 3.2 preserves nested replacement quotes.
  message=${message//"$staged"/"${packages[0]}"}
  printf '%s\n' "$message" >&2
  return 1
}

# The decoder writes one compact import array, input pairs and the binary core.
component_frame() {
  local path digest file sum manifest= lock= main= expected= parent= project=${dx_review_directory:-$PWD}
  local -a files=() batch=()
  IFS= read -r -d '' hosts || return 1
  while :; do
    IFS= read -r -d '' path || return 1
    # Verify complete batches and the final partial batch before consuming the core.
    if (( ${#batch[@]} == 64 )) || [[ -z $path && -n $expected ]]; then
      sum=$(component_checksum "${batch[@]}" </dev/null) || return 1
      [[ $sum$'\n' == "$expected" ]] || return 1
      expected=
      batch=()
    fi
    [[ -n $path ]] || break
    IFS= read -r -d '' digest || return 1
    [[ $path != /* && /$path/ != */../* ]] || return 1
    if [[ $path == std/* ]]; then file=$repo/$path
    else file=${root%/}/${path#./}
    fi
    if [[ -n $dx_review_directory && ( $file == "$PWD/lib.dx" || $file == "$PWD/dx.lock" ) ]]; then
      file=$project/${file##*/}
    fi
    if [[ $digest == - ]]; then
      [[ ! -e $file && ! -L $file ]] || return 1
    else
      [[ -f $file && ! -L $file ]] || return 1
      if [[ $parent != "${file%/*}/" ]]; then
        parent=$(cd -P -- "${file%/*}/" && pwd -P)/ || return 1
        [[ $parent == "${file%/*}/" ]] || return 1
      fi
      # Check names with tool-specific escaping through stdin.
      if [[ $file == *\\* || $file == *$'\n'* || $file == *$'\r'* ]]; then
        sum=$(component_checksum <"$file") || return 1
        [[ ${sum%% *} == "$digest" ]] || return 1
      else
        batch+=("$file")
        expected+="$digest  $file"$'\n'
      fi
      files+=("$file")
      if [[ $file == "$project/lib.dx" ]]; then manifest=1; fi
      if [[ $file == "${root%/}/$entry" ]]; then main=1; fi
    fi
    if [[ $file == "$project/dx.lock" ]]; then lock=1; fi
  done
  [[ -n $manifest && -n $lock && -n $main ]] || return 1
  cat >"$work/core" || return 1
  sources+=("${files[@]}")
}

# A single record binds the core, host declarations and source digests to the compiler.
component_snapshot() {
  local cache=${DX_CACHE_DIR:-$repo/_build}/dx-component-v1 key record digest expected
  local -a args=(--dir "$root::." --dir "$repo/std::std") review=() options=()
  if [[ -n $dx_review_directory ]]; then
    args+=(--dir "$dx_review_directory::proposal")
    review=(--proposal)
    options=(-- --proposal)
  else
    key=$({ printf '%s\0' "$root" "$entry" "$repo" "$owner"; component_checksum <"$compiler"; component_checksum <"$decoder"; } | component_checksum)
    key=${key%% *}
    record=$cache/$key
    if [[ -f $record && ! -L $record ]] && {
      IFS= read -r expected && cat >"$work/cached"
    } <"$record" && digest=$(component_checksum <"$work/cached") && [[ $expected == "$key $digest" ]] &&
        component_frame <"$work/cached"; then
      return 0
    fi
  fi
  local host=$repo/lib/build-host status=0
  args+=("$compiler" --std-preopen --entry "$entry" --library)
  if [[ -n ${DX_TARGET_LIBRARY-} ]]; then args+=(--library-root "$owner"); fi
  args+=(component-inputs)
  "${plain_compiler[@]}" --env DX_SCALAR_HOST=defer "${args[@]}" ${options[@]+"${options[@]}"} </dev/null >"$work/reply" 2>"$work/error" || status=$?
  if [[ $status == 4 && $(<"$work/error") == DXSCALAR1 ]]; then
    local -a relay=()
    if native_build_host && [[ ! -L $repo/tools ]]; then
      relay=("$host" --stream)
    elif portable_tools && [[ -f $repo/tools/scalar-stream.sh && ! -L $repo/tools/scalar-stream.sh ]]; then
      relay=(bash "$repo/tools/scalar-stream.sh" "$work")
    fi
    if (( ${#relay[@]} )); then
      status=0
      "${relay[@]}" "$repo/tools" "${plain_compiler[@]}" --env DX_SCALAR_HOST=binary "${args[@]}" \
        -- --stream "$root" "$repo" ${review[@]+"${review[@]}"} </dev/null >|"$work/reply" 2>|"$work/error" || status=$?
      if [[ $status == 1 ]]; then cat "$work/error" >&2; exit 1; fi
    fi
    if (( status )); then
      if [[ -z $dx_review_directory && -f $repo/tools/component.mjs ]]; then node "$repo/tools/component.mjs" "${original[@]}"; exit; fi
      echo 'Component compile expressions require a scalar evaluator and a current compiler.' >&2
      exit 1
    fi
  elif (( status )); then
    source_error "$root" "$entry" 'Component compilation failed.' <"$work/error"
    return 1
  fi
  "${compiler_runner[@]}" "$decoder" <"$work/reply" >"$work/frame"
  if ! component_frame <"$work/frame"; then
    echo 'Component inputs changed or could not be verified.' >&2
    return 1
  fi
  if [[ -n $dx_review_directory ]]; then return 0; fi
  # Cache publication is optional even for an installation on a read-only volume.
  (
    mkdir -p -- "$cache" && stage=$(mktemp -d "$cache/.stage-XXXXXXXX") || exit 1
    cleanup_on_exit "$stage"
    digest=$(component_checksum <"$work/frame") &&
      { printf '%s %s\n' "$key" "$digest" && cat "$work/frame"; } >"$stage/record" &&
      rename_output "$stage/record" "$record"
  ) 2>/dev/null || :
}

# A path lookup and a wrap probe can cost two processes.
# Only check for a faster encoder when a batch could save more than that.
component_encoder=wrapped
component_prepare_encoder() {
  if (( $1 <= 2 )); then return 0; fi
  case $OSTYPE:$(command -v base64) in
    darwin*:/usr/bin/base64) component_encoder=apple ;;
    linux*:/usr/bin/base64|linux*:/bin/base64)
      if base64 -w 0 </dev/null >/dev/null 2>&1; then component_encoder=unwrapped; fi
      ;;
  esac
}

# Emit one line with an optional suffix such as a tab and a path.
component_base64() {
  if [[ $component_encoder == apple && -z ${1-} ]]; then
    base64
    return
  elif [[ $component_encoder == unwrapped ]]; then
    base64 -w 0 || return 1
  else
    base64 | tr -d '\n' || return 1
  fi
  printf '%s\n' "${1-}"
}

component_input_file() {
  if [[ -L $1 || ! -f $1 ]]; then
    echo "Expected a regular $2: $1" >&2
    return 1
  fi
}

component_manifest() {
  component_input_file "$1" "${2:-provider file}" || return 1
  component_base64 "${3-}" <"$1"
}

# Raw JSON cannot contain NUL, so one byte can separate files without encoding each one.
# Bound the arguments passed to cat even when the temporary directory has a long path.
component_inventories() {
  local file end=$work/inventory-end
  local -a batch=()
  printf '\0' >"$end" || return 1
  for file in "$@"; do
    component_input_file "$file" "provider inventory" || return 1
    batch+=("$file" "$end")
    if (( ${#batch[@]} == 64 )); then
      cat "${batch[@]}" || return 1
      batch=()
    fi
  done
  if (( ${#batch[@]} )); then cat "${batch[@]}"; fi
}

# The dX checker supplies the inventory, selected manifest and validated file entries.
component_artifacts() (
  set -eo pipefail
  local inventory=$1 decoder=$3 copy_to=${4-} stage output manifest role path parent file header copied
  local requirements=${5-} record_digests=${6-} contract=${7-} graph=${8-} expected digest imports destination
  local -a inspect
  stage=$(cd -P -- "${inventory%/*}/" && pwd -P)
  inventory="${stage%/}/${inventory##*/}"
  IFS= read -r output
  IFS= read -r manifest
  while IFS=$'\t' read -r role path expected destination; do
    file="${stage%/}/$path"
    parent=${file%/*}
    while [[ $parent != "${stage%/}" ]]; do
      if [[ -L $parent || ! -d $parent ]]; then
        echo "Expected a local provider artifact directory: $parent" >&2
        return 1
      fi
      parent=${parent%/*}
    done
    if [[ $file == "$inventory" || -L $file || ! -f $file || ! -r $file ]]; then
      echo "Expected a readable regular provider artifact: $file" >&2
      return 1
    fi
    if [[ -n $copy_to ]]; then
      copied=$copy_to/${destination:-$path}
      mkdir -p -- "${copied%/*}"
      cp -p -- "$file" "$copied"
      file=$copied
    fi
    if [[ -n $expected || -n $record_digests ]]; then
      digest=$(component_checksum <"$file")
      digest=${digest%% *}
      if [[ -n $expected && $digest != "$expected" ]]; then
        echo "Published provider artifact digest mismatch: ${stage%/}/$path" >&2
        return 1
      fi
      if [[ -n $record_digests ]]; then printf '%s\n' "$digest" >>"$record_digests"; fi
    fi
    if [[ $path == *.wasm || $role == component || $role == core ]]; then
      header=$(od -An -N8 -tx1 <"$file")
      header=${header//[[:space:]]/}
      if [[ $header != 0061736d* ]]; then
        echo "Expected a binary Wasm artifact: $file" >&2
        return 1
      fi
      if ! wasm-tools validate "$file"; then
        echo "Invalid Wasm artifact: $file" >&2
        return 1
      fi
      if [[ $header == 0061736d01000000 ]]; then
        if [[ $role == component ]]; then
          echo "Expected a Wasm component artifact: $file" >&2
          return 1
        fi
      else
        if [[ $role == core ]]; then
          echo "Expected a core Wasm artifact: $file" >&2
          return 1
        fi
        inspect=()
        imports=/dev/null
        if [[ $role == component && -n $requirements ]]; then
          if [[ -e $requirements ]]; then
            echo "Expected exactly one component artifact in $inventory" >&2
            return 1
          fi
          inspect=(--imports)
          imports=$requirements
        elif [[ -n $contract ]]; then
          inspect=(--contract)
        fi
        {
          printf '%s\n' "$manifest"
          component_base64 <"$file"
          if [[ -n $contract ]]; then cat "$contract"; fi
          if [[ $imports != /dev/null && -n $graph ]]; then
            wasm-tools component wit --no-docs --json "$file" | tee "$graph"
          else
            wasm-tools component wit --no-docs --json "$file"
          fi
        } | "${compiler_runner[@]}" "$decoder" --check-provider-component "$file" ${inspect[@]+"${inspect[@]}"} >"$imports"
      fi
    fi
  done
  printf '%s\n' "$output"
) <"$2"

# Both generated locations depend on the manifest of the selected library.
component_adapter_location() {
  local run_module location
  [[ -n $target ]] || return 0
  compiler_choice=default prepare_manifest_tool "$compiler" target-entry || { echo 'Cannot prepare target-entry.' >&2; return 1; }
  # Read the same declaration as the WIT resolver and keep paths relative to the client.
  location=$("${compiler_runner[@]}" --dir "${dx_review_directory:-.}::." "$run_module" --adapter-location "$PWD" "$target" </dev/null)
  prefix=${location%$'\n'*}
  contract_file=${location##*$'\n'}
}

# Keep module paths relative to the project even when the proposed manifest lives elsewhere.
component_local_sources() {
  local run_module mode=active
  local -a grants=(--dir .::.)
  if [[ -n $dx_review_directory ]]; then
    grants+=(--dir "$dx_review_directory::proposal")
    mode=proposal
  fi
  compiler_choice=default prepare_manifest_tool "$compiler" target-entry || { echo 'Cannot prepare target-entry.' >&2; return 1; }
  "${compiler_runner[@]}" "${grants[@]}" "$run_module" --contract-input "$PWD" "$1" "$mode" <"$1"
}

# Read the implementation next to the entry without executing package code.
component_contract_source() {
  local file=${root%/}/$entry wit=$work/wit/$contract_file
  file=${file%/*}/wasm.dx
  if [[ $1 == --document-contract ]] && { [[ ! -f $wit ]] || ! component_generated_contract "$wit"; }; then
    echo "Expected a generated WIT contract: ${packages[0]}/$contract_file" >&2
    return 1
  fi
  if [[ $1 == --check-generated || $1 == --source-types ]]; then
    # The generated file declares its own package and world independently of any siblings.
    component_tool component wit --no-docs --json "$wit" >"$work/generated.json" || return 1
    if [[ $1 == --source-types ]]; then
      local run_module=$decoder
    else
      prepare_component_reader component-report "$compiler" || return 1
    fi
  fi
  local input=$file
  if [[ -n ${contract_snapshot-} ]]; then
    input=$contract_snapshot
    file=$dependency_label
  elif [[ -L $file || ! -f $file || ! -r $file || $(cd -P -- "${file%/*}" && pwd -P) != "${file%/*}" ]]; then
    echo "Expected a readable wasm.dx beside the component entry: $file" >&2
    return 1
  # Only an alias can select another module, including a type/alias inside an export group.
  elif ! file_excludes $'export/type\ntype/alias' "$file"; then
    # A sibling in the same package can use ordinary dX aliases from its own dependencies.
    if [[ $1 == --check-generated || $1 == --source-types ]]; then
      local -a files=("$work"/wit/*.wit)
      if (( ${#files[@]} > 1 )); then
        local selected
        selected=$("${compiler_runner[@]}" "$run_module" --select-generated "$world" "$1" <"$work/generated.json") || return 1
        [[ $selected == selected ]] || return 0
      fi
    fi
    input=$work/contract-input
    component_local_sources "$file" >"$input" || return 1
  fi
  if [[ $1 == --check-generated || $1 == --source-types ]]; then
    { cat "$work/generated.json"; printf '\0'; cat "$wit"; printf '\0'; cat "$input"; } |
      "${compiler_runner[@]}" "$run_module" "$1" "$world" "$file" "${packages[0]}/$contract_file"
    return
  fi
  if [[ $1 == --document-contract ]]; then
    { cat "$wit"; printf '\0'; cat "$input"; } |
      "${compiler_runner[@]}" "$decoder" "$1" "$world" "$file" "${packages[0]}/$contract_file" >"$work/generated.wit"
  else
    local generated=$work/generated.wit
    if [[ $contract_format == bindings ]]; then generated=$work/generated-bindings; fi
    "${compiler_runner[@]}" "$decoder" --generate-contract "$world" "$file" "$contract_format" <"$input" >"$generated"
    if [[ $contract_format == bindings ]]; then
      # Take constructor spellings and WIT from the same read of the implementation.
      local constructors
      {
        IFS= read -r -d '' constructors || return 1
        printf '%s' "$constructors" >"$work/constructors"
        cat >"$work/generated.wit"
      } <"$generated"
    fi
  fi
  if [[ -f $wit ]]; then mv -- "$wit" "$work/previous.wit"; fi
  mv -- "$work/generated.wit" "$wit"
}

# Recognize the marker after the package declaration and on older generated files.
component_generated_contract() {
  local line marker='// Generated by dX from wasm.dx.'
  {
    IFS= read -r line || return 1
    [[ $line != "$marker" ]] || return 0
    IFS= read -r line && [[ $line == "$marker" ]]
  } <"$1"
}

# Share type identities only with the adjacent implementation of the checked generated world.
component_implementation_bindings() {
  local file=${root%/}/$entry wit=$work/wit/$contract_file
  [[ ${packages[0]} == "${PWD%/}/wit" && -e ${file%/*}/wasm.dx && -f $wit ]] || return 0
  component_generated_contract "$wit" || return 0
  component_contract_source --source-types >"$work/constructors" || return 1
  if [[ -s $work/constructors ]]; then plan+=(generated); fi
}

# A verified source list identifies the active implementation even on a cache hit.
component_check_contract() {
  local file=${root%/}/$entry source member=${world#*/} contract_file
  [[ ${packages[0]} == "${PWD%/}/wit" ]] || return 0
  for contract_file in "world-${member%@*}.wit" lib.wit; do
    [[ -f $work/wit/$contract_file ]] || continue
    component_generated_contract "$work/wit/$contract_file" || continue
    for source in "${sources[@]}"; do
      if [[ $source == "${file%/*}/wasm.dx" ]]; then
        component_contract_source --check-generated
        return
      fi
    done
  done
}

# Publish only the generated file after validating its complete package and adapter bindings.
component_contract() {
  local action=$1 dir=$2 name=$2/$contract_file generated=$work/wit/$contract_file stage
  if [[ $action == --print-contract ]]; then cat "$generated"; return; fi
  if [[ -e $name || -L $name ]]; then
    if [[ -L $name || ! -f $name || ! -r $name ]]; then
      echo "Expected a readable regular file: $name" >&2
      return 1
    fi
    if cmp -s -- "$generated" "$name"; then return; fi
    if [[ $action == --check-contract ]]; then echo "Outdated WIT contract: $name" >&2; return 1; fi
    if ! component_generated_contract "$name"; then
      echo "Refusing to replace a file that dX did not generate: $name" >&2
      return 1
    fi
  elif [[ $action == --check-contract ]]; then
    echo "Missing WIT contract: $name" >&2
    return 1
  fi
  if [[ -L $dir || -L $name ]] || { [[ -f $work/previous.wit || -e $name ]] && ! cmp -s -- "$work/previous.wit" "$name"; }; then
    echo "WIT destination changed during generation: $name" >&2
    return 1
  fi
  if [[ ! -d $dir ]]; then mkdir -- "$dir"; fi
  stage=$(mktemp -d -- "$dir/.dx-contract-XXXXXXXX")
  cleanup_on_exit "$stage" "${dx_cleanup_directories[@]}"
  cp -- "$generated" "$stage/lib.wit"
  mv -f -- "$stage/lib.wit" "$name"
  printf '%s\n' "$name"
}

# Compare or publish generated modules as name and content pairs beside the component entry.
# Every destination is checked before the first one changes.
component_adapters() {
  local action=$1 frame=$2 dir=$3 name content current line heading i stale=0
  local -a names=() headings=()
  if [[ ! -d $dir || $(cd -P -- "$dir" && pwd -P) != "$dir" ]]; then
    echo "Expected a local directory for the component entry: $dir" >&2
    return 1
  fi
  if [[ $action == --write-adapters ]]; then stage=$(mktemp -d -- "$dir/.dx-adapters-XXXXXXXX")
  else stage=$(mktemp -d "$work/.dx-adapters-XXXXXXXX")
  fi
  cleanup_on_exit "$work" "$stage"
  while IFS= read -r -d '' name && IFS= read -r -d '' content; do
    printf '%s' "$content" >"$stage/$name"
    names+=("$name")
    # The second line names the module kind and then the world, which may have changed.
    { IFS= read -r line; IFS= read -r heading; } <"$stage/$name"
    headings+=("${heading%%\`*}")
  done <"$frame"
  for i in "${!names[@]}"; do
    name=${names[i]}
    if [[ ! -e $dir/$name && ! -L $dir/$name ]]; then
      if [[ $action == --check-adapters ]]; then echo "Missing generated module: $dir/$name" >&2; stale=1; fi
      continue
    fi
    if [[ -L $dir/$name || ! -f $dir/$name || ! -r $dir/$name ]]; then
      echo "Expected a readable regular file: $dir/$name" >&2
      return 1
    fi
    if cmp -s -- "$stage/$name" "$dir/$name"; then
      rm -- "$stage/$name"
      continue
    fi
    if [[ $action == --check-adapters ]]; then
      echo "Outdated generated module: $dir/$name" >&2
      stale=1
      continue
    fi
    { IFS= read -r line; IFS= read -r current; } <"$dir/$name" || :
    if [[ ${line-} != '; @module' || ${current-} != "${headings[i]}"* ]]; then
      echo "Refusing to replace a file that dX did not generate: $dir/$name" >&2
      return 1
    fi
  done
  # A protected adapter must prevent a contract update and a protected contract must prevent every adapter update.
  if [[ $contract_format == bindings ]]; then component_contract "$contract_action" "${packages[0]}"; fi
  if [[ $action == --check-adapters ]]; then return "$stale"; fi
  for name in "${names[@]}"; do
    if [[ -f $stage/$name ]]; then
      mv -f -- "$stage/$name" "$dir/$name"
      printf '%s\n' "$dir/$name"
    fi
  done
}

component_output_directory() {
  local dir name
  local -a folders
  dir=$PWD
  IFS=/ read -r -a folders <<<"$1"
  for name in "${folders[@]}"; do
    dir=$dir/$name
    if [[ ! -d $dir && ! -L $dir ]]; then mkdir -p -- "$dir"; fi
    if [[ -L $dir || ! -d $dir ]]; then
      echo "Expected a local provider output directory: $dir" >&2
      return 1
    fi
  done
  printf '%s\n' "$dir"
}

# The plan's NUL-delimited fields preserve empty arguments, whitespace and newlines.
component_run_builder() (
  local frame=$1 build_stage=$2 target=$3 triple=$4 profile=$5 id=$6 cwd program argument
  local -a arguments=()
  {
    IFS= read -r -d '' cwd
    IFS= read -r -d '' program
    while IFS= read -r -d '' argument; do arguments+=("$argument"); done
  } <"$frame"
  cd -P -- "$cwd"
  if [[ $program != ./* ]]; then
    local tool
    tool=$(type -P -- "$program") || { echo "Provider builder not found: $program" >&2; return 1; }
    program=$tool
  fi
  DX_PROVIDER_STAGE=$build_stage DX_PROVIDER_TARGET=$target DX_PROVIDER_TRIPLE=$triple \
    DX_PROVIDER_PROFILE=$profile DX_PROVIDER_ID=$id "$program" ${arguments[@]+"${arguments[@]}"} </dev/null
)

# Switch inventories only after copying and checking all the versioned files.
component_publish() (
  local inventory=$1 report=$2 output=$3 decoder=$4 contract=$5 dir key generation= transaction
  local source_json prefix folder
  shift 5
  dir=$(component_output_directory "$output/builds")
  dir=${dir%/builds}
  transaction=$(mktemp -d -- "$dir/.dx-provider-XXXXXXXX")
  cleanup_on_exit "$transaction"
  key=$(printf '%s' "${transaction##*-}" | od -An -tx1 | tr -d '[:space:]')
  folder=$dir/builds/$key
  mkdir -- "$folder"
  generation=$folder
  cleanup_on_exit "$generation" "$transaction"
  local digests=
  if (( $# )); then digests=$transaction/digests; fi
  component_artifacts "$inventory" "$report" "$decoder" "$generation" "" "$digests" "$contract" >"$transaction/checked"
  if [[ -n $digests ]]; then cat "$digests" >>"$transaction/checked"; fi
  "${compiler_runner[@]}" "$decoder" --address-provider-artifacts "builds/$key" "$@" \
    <"$transaction/checked" >"$transaction/artifacts.json"
  IFS= read -r source_json <"$transaction/artifacts.json"
  prefix=${source_json%\"files\":*}
  if ! component_inventory "$dir/artifacts.json" "$prefix"; then
    echo "Invalid provider output inventory: $dir/artifacts.json" >&2
    return 1
  fi
  cleanup_on_exit "$transaction"
  mv -f -- "$transaction/artifacts.json" "$dir/artifacts.json"
)

# The package author owns DIR/host even when a target uses a dependency's WIT.
component_discover() {
  local base=${1:-.} optional=${2:-0} dir LC_ALL=C
  selection=()
  if (( optional )) && [[ ! -e $base/host && ! -L $base/host ]]; then return 0; fi
  if [[ -L $base/host || ! -d $base/host ]]; then
    echo 'Expected a local host directory for provider discovery' >&2
    return 1
  fi
  for dir in "$base"/host/*; do
    if [[ -L $dir ]]; then
      echo "Expected a local provider directory: $dir" >&2
      return 1
    fi
    if [[ -d $dir ]]; then selection+=("${dir#"$base/"}/provider.json"); fi
  done
  if (( ! optional && ! ${#selection[@]} )); then
    echo 'Expected at least one host/<id>/provider.json' >&2
    return 1
  fi
}

# The dX report command receives provider contents and the final public interface.
component_report() {
  local i file id qualifier setting
  component_prepare_encoder "$(( ${#selection[@]} / 2 - 1 ))"
  printf '%s\n' "$hosts"
  for (( i=2; i<${#selection[@]}; i+=2 )); do
    if [[ ${selection[i]} == --dependency-provider ]]; then
      file=${selection[i+1]#*$'\t'}
      if provider_lookup "${selection[i+1]}" ${locked_provider_frames[@]+"${locked_provider_frames[@]}"}; then
        if [[ $artifact == compose ]]; then sources+=("$file"); fi
        if [[ -n $published_triple ]]; then
          id=${file%/provider.json}
          id=${selection[i+1]%%$'\t'*}:${id##*/}
          printf '%s\n' "$setting" >"$work/provider-frames/$id"
          cat "$work/provider-frames/$id"
        else
          printf '%s\n' "$setting"
        fi
        continue
      fi
      qualifier=${selection[i+1]%%$'\t'*}:
    elif [[ ${selection[i]} == --provider ]]; then
      file=${selection[i+1]}
      qualifier=
    else
      continue
    fi
    if [[ $artifact == compose ]]; then sources+=("$file"); fi
    if [[ -n $published_triple ]]; then
      id=${file%/provider.json}
      id=$qualifier${id##*/}
      component_manifest "$file" >"$work/provider-frames/$id"
      cat "$work/provider-frames/$id"
    else
      component_manifest "$file"
    fi
  done
  if [[ $artifact == compose ]]; then
    component_tool component wit --json <"$work/component" | tee "$work/guest-wit.json"
  else
    component_tool component wit --json <"$work/component"
  fi
}

# Reject links anywhere between a published inventory and its package.
component_inventory_file() {
  local inventory=$1 dir
  dir=${inventory%/*}
  while [[ -n $dir ]]; do
    if [[ -L $dir ]]; then
      echo "Expected a local published provider directory: $dir" >&2
      return 1
    fi
    [[ $dir == */* ]] || break
    dir=${dir%/*}
  done
  if [[ -L $inventory || ! -f $inventory ]]; then
    echo "Expected a published provider inventory: $inventory" >&2
    return 1
  fi
}

# The resolver has already checked the selected IDs and provided their exact manifest bytes.
component_published() {
  local decoder=$1 resolution=$2 target=$3 triple=$4 profile=$5 copy_to=${6-}
  local output id key inventory item separator= role path digest provider_stage build_target nickname base relative requirements
  local -a items=() git=()
  IFS= read -r output <"$resolution"
  "${compiler_runner[@]}" "$decoder" --published-locations "$target" "$triple" "$profile" ${build_targets[@]+"${build_targets[@]}"} \
    <"$resolution" >"$work/locations"
  while IFS=$'\t' read -r id build_target inventory; do
    [[ -n $id ]] || continue
    key=${id/\//:}
    if [[ -n $copy_to && -f $work/staged/$key ]]; then
      items+=("$(<"$work/staged/$key")")
      continue
    fi
    base=$PWD
    relative=
    git=("" "" "")
    if [[ $id == */* ]]; then
      nickname=${id%%/*}
      if ! provider_pin "$nickname"; then
        local setting
        provider_lookup "$nickname" ${dependency_directories[@]+"${dependency_directories[@]}"} || return 1
        base=$setting
        relative=.
        if [[ $base != "$root" ]]; then relative=${base#"${root%/}/"}; fi
      fi
    fi
    inventory=${base%/}/$inventory
    component_inventory_file "$inventory" || return 1
    cat "$work/provider-frames/${id/\//:}" "$inventory" |
      "${compiler_runner[@]}" "$decoder" --published-inventory "$build_target" "$triple" "$profile" "$id" "$relative" "${git[@]}" >"$work/published"
    provider_stage=
    requirements=
    if [[ -n $copy_to ]]; then
      provider_stage=$copy_to/$id
      requirements=$work/requirements/$key
      sources+=("$inventory")
      {
        IFS= read -r item
        IFS= read -r item
        while IFS=$'\t' read -r role path digest; do sources+=("${inventory%/*}/$path"); done
      } <"$work/published"
    elif [[ -n ${git[0]} ]]; then
      provider_stage=$work/inspected/$id
    fi
    item=$(component_artifacts "$inventory" "$work/published" "$decoder" "$provider_stage" "$requirements" "" "" "$work/provider-wit/$key")
    if [[ -n $copy_to ]]; then
      if [[ ! -f $requirements ]]; then
        echo "Expected exactly one component artifact for provider $id" >&2
        return 1
      fi
      if [[ ! -s $requirements ]]; then rm -- "$requirements"; fi
      printf '%s\n' "$item" >"$work/staged/$key"
    fi
    items+=("$item")
  done <"$work/locations"
  printf '%s,"artifacts":[' "${output%\}}"
  for item in ${items[@]+"${items[@]}"}; do
    printf '%s%s' "$separator" "$item"
    separator=,
  done
  printf ']}\n'
}

# Reports failed composition with the same locations and output channels as guest resolution.
component_report_failure() {
  if [[ -s $work/diagnostic ]]; then
    source_error "$root" "$entry" 'Component report failed.' <"$work/diagnostic"
  elif [[ -n $invocation ]]; then
    echo 'Guest provider resolution failed.' >&2
    cat "$work/resolution" >&2
  elif [[ -n $published_triple ]]; then
    cat "$work/resolution"
  fi
  exit 1
}

# Stages each selected component once and expands requirements from its exact staged WIT.
component_closure() {
  local phase=complete graph i
  local -a before after
  for (( i=2; i<${#selection[@]}; i+=2 )); do
    if [[ ${selection[i]} == --select-provider ]]; then phase=pending; break; fi
  done
  mkdir -- "$work/staged" "$work/requirements" "$work/provider-wit"
  while :; do
    before=("$work/requirements/"*)
    if ! {
      for graph in ${before[@]+"${before[@]}"}; do cat "$graph" || exit 1; done
      printf '\n'
      cat "$work/request"
    } | "${compiler_runner[@]}" "$run_module" --compose-round "$phase" deps-json \
      "$target" "$world" "$entry" "${selection[@]}" >"$work/resolution" 2>"$work/diagnostic"; then
      component_report_failure
    fi
    component_published "$run_module" "$work/resolution" "$target" "$published_triple" "$published_profile" \
      "$work/providers" >"$work/deployment"
    after=("$work/requirements/"*)
    if (( ${#after[@]} == ${#before[@]} )); then
      if [[ $phase == complete ]]; then return; fi
      phase=complete
    fi
  done
}

# Prepares the component reader against the checkout or the packaged toolchain.
prepare_component_reader() {
  local tool=$1 compiler=$2
  if [[ -f $repo/tools/bootstrap.sh ]] && ! can_cache_tool; then
    private_checkout_tool "$compiler" "$tool" tools
  else
    prepare_stream_tool "$tool" || { echo "Cannot prepare $tool." >&2; return 1; }
  fi
}

component_command() (
  set -eo pipefail
  unset GLOBIGNORE
  shopt -s nullglob dotglob
  local compiler=$1 root entry=$3 owner=. output=$4 artifact=$5 target=$6 world resolved dest path
  local work stage= run_module decoder hosts bundle= published_triple= published_profile= invocation=
  local plan_file= report_plan=0 contract_action= contract_format=plain allow_empty= prefix= contract_file=lib.wit
  local -a composition_plan=()
  if [[ $artifact == compose-plan ]]; then
    report_plan=1
    composition_plan=(--composition-plan)
    artifact=compose
  fi
  if [[ $artifact == compose-bundle ]]; then
    bundle=$output
    output=$bundle/../artifacts.json
    artifact=compose
    composition_plan=(--composition-plan)
  fi
  if [[ $artifact == invoke ]]; then
    invocation=$output
    output=
    artifact=compose
  fi
  local -a original=("$@") selection=() packages=() sources=() locked=() build_targets=()
  if ! type -P wasm-tools >/dev/null; then echo 'Component targets require wasm-tools on PATH.' >&2; exit 1; fi
  cd -P -- .
  root=$(cd -P -- "${2:-.}" && pwd -P)
  if [[ $root == *::* || $repo == *::* || ( $root != "$PWD" && $PWD != "${root%/}/"* ) ]]; then
    echo 'Expected an entry inside the granted workspace' >&2
    exit 1
  fi
  if [[ $entry == /* ]]; then entry=${entry#"${PWD%/}/"}; fi
  if [[ $root != "$PWD" ]]; then
    owner=${PWD#"${root%/}/"}
    if [[ -n $entry ]]; then entry=$owner/$entry; fi
  fi
  shift 6
  if [[ $artifact == compose && ${1-} == --verify-plan ]]; then
    plan_file=$2
    [[ $plan_file == /* ]] || plan_file=$PWD/$plan_file
    composition_plan=(--verify-plan ${composition_plan[@]+"${composition_plan[@]}"})
    shift 2
  fi
  while [[ $1 != -- ]]; do selection+=("$1"); shift; done
  if [[ ${selection[2]-} == --artifacts ]]; then
    published_triple=${selection[3]}
    published_profile=${selection[4]}
    selection=("${selection[@]:0:2}" "${selection[@]:5}")
  fi
  world=$2
  shift 2
  if [[ $artifact == wit ]]; then
    case ${selection[0]-} in
      --export)
        if [[ ${selection[2]-} == --docs ]]; then contract_action=--document-contract; fi ;;
      --print-contract|--write-contract|--check-contract)
        contract_action=${selection[0]}
        case ${selection[1]-} in
          --docs) contract_format=docs ;;
          --adapters) contract_format=bindings ;;
        esac
        selection=("$contract_action") ;;
    esac
  fi
  create_work || exit 1
  local contract_snapshot= dependency_label=
  if [[ $artifact == wit* && $world == --dependency ]]; then
    local nickname=$1 detail=plain
    local -a inputs=()
    if [[ $contract_action == --document-contract ]]; then
      detail=docs
      contract_snapshot=$work/wasm.dx
    fi
    provider_dependency_query "$compiler" "$root" "$PWD" --dependency-wit "$nickname" "$target" "$detail" "${@:2}" >"$work/dependency-wit"
    {
      IFS= read -r world && IFS= read -r contract_file && IFS= read -r dependency_label || exit 1
      while IFS= read -r path && [[ -n $path ]]; do inputs+=("$path"); done
      if [[ -n $contract_snapshot ]]; then
        dependency_label=$nickname/$dependency_label
        cat >"$contract_snapshot"
      fi
    } <"$work/dependency-wit"
    (( ${#inputs[@]} )) || exit 1
    set -- "${inputs[@]}"
  fi
  if [[ -n $plan_file ]]; then
    if [[ -L $plan_file || ! -f $plan_file || ! -r $plan_file ]]; then
      echo "Expected a readable regular composition plan: $plan_file" >&2
      exit 1
    fi
    cp -- "$plan_file" "$work/expected-composition-plan.json"
    sources+=("$plan_file")
  fi
  for path in "$@"; do
    locked=()
    if [[ $path == :pin:* ]]; then
      IFS=: read -r -a locked <<<"${path#:pin:}"
      path=${locked[0]}
      locked=("${locked[@]:1}")
    fi
    lexical_source "$path"
    if (( ${#packages[@]} )); then
      dest=$work/wit/deps/$(( ${#packages[@]} - 1 ))
      mkdir -p -- "$work/wit/deps"
    else
      dest=$work/wit
    fi
    allow_empty=
    if [[ -n $contract_action && -z $contract_snapshot && $dest == "$work/wit" ]]; then
      if [[ $resolved != "${PWD%/}/wit" ]] || (( ${#locked[@]} )); then
        echo 'Generate a contract only for the selected library’s own wit/ directory.' >&2
        exit 1
      fi
      allow_empty=1
    fi
    component_package "$resolved" "$dest" "$allow_empty" ${locked[@]+"${locked[@]}"}
    packages+=("$resolved")
  done
  if [[ $artifact == wit-frame ]]; then
    local header
    component_tool component wit --no-docs --color never "$work/wit" >"$work/header"
    IFS= read -r header <"$work/header"
    printf '%s\t' "$header"
    component_tool component wit --no-docs --json "$work/wit" | component_base64
    exit
  fi
  local tool=component-input
  if [[ $artifact == wit* ]]; then tool=component-report; fi
  prepare_component_reader "$tool" "$compiler"
  decoder=$run_module
  case ${selection[0]-} in
    --import-declarations|--export-stubs|--type-declarations|--export-adapters|--write-adapters|--check-adapters)
      component_adapter_location ;;
  esac
  if [[ -n $contract_action ]]; then
    if [[ -z $contract_snapshot ]]; then component_adapter_location; fi
    component_contract_source "$contract_action"
  fi
  if [[ $artifact == wit* ]]; then
    local header action=--index adapters= candidate= publish= builder= id= build_dir= index_fd=
    local dir delivery= inventory_copy= reviewed= component_path= wit_export= api_baseline=
    local -a plan=() pin=() inventories=()
    if [[ ${selection[0]-} == --check-provider-artifacts || ${selection[0]-} == --publish-provider ]]; then
      if [[ ${selection[0]} == --publish-provider ]]; then
        publish=out/$target/${selection[1]}/${selection[2]}/${selection[3]}
      fi
      action=--check-provider-artifacts
      plan=("$target" "${selection[@]:1}")
      candidate=${selection[4]}
      component_discover
    elif [[ ${selection[0]-} == --plan-provider-build || ${selection[0]-} == --build-provider ]]; then
      if [[ ${selection[0]} == --build-provider ]]; then
        publish=out/$target/${selection[1]}/${selection[2]}/${selection[3]}
      fi
      action=--plan-provider-build
      id=${selection[3]}
      plan=("$target" "${selection[@]:1}")
      component_discover
      for path in ${selection[@]+"${selection[@]}"}; do
        if [[ $path == "host/$id/provider.json" ]]; then
          builder=${path%/*}/build.json
          break
        fi
      done
      if [[ -z $builder ]]; then
        printf 'Unknown planned provider %q\n' "$id" >&2
        exit 1
      fi
      plan+=("$builder")
    elif [[ ${selection[0]-} == --plan-providers ]]; then
      action=--plan-providers
      plan=("$target" "${selection[1]}" "${selection[2]}")
      component_discover
    fi
    if [[ ${selection[0]-} == --api ]]; then
      action=--api
      selection=()
    elif [[ ${selection[0]-} == --compare-api ]]; then
      action=--compare-api
      api_baseline=${selection[1]}
      if [[ -L $api_baseline || ! -f $api_baseline || ! -r $api_baseline ]]; then
        echo "Expected a readable regular WIT API report: $api_baseline" >&2
        exit 1
      fi
      selection=()
    elif [[ ${selection[0]-} == --export ]]; then
      wit_export=${selection[1]}
      selection=()
    elif [[ ${selection[0]-} == --check-component ]]; then
      component_path=${selection[1]}
      selection=()
    elif [[ ${selection[0]-} == --import-declarations || ${selection[0]-} == --export-stubs || ${selection[0]-} == --type-declarations ]]; then
      action=${selection[0]}
      plan=("$prefix")
      selection=()
    elif [[ ${selection[0]-} == --export-adapters ]]; then
      action=--export-adapters
      plan=("${selection[1]}" "$prefix")
      selection=()
    elif [[ -n $contract_action || ${selection[0]-} == --write-adapters || ${selection[0]-} == --check-adapters ]]; then
      # Contract checks validate the same bindings as an explicit adapter request for wasm.dx.
      adapters=${selection[0]}
      if [[ ${selection[2]-} == --check-component ]]; then component_path=${selection[3]}; fi
      action=--adapters
      plan=("${entry##*/}" "${selection[1]-${prefix}wasm}" "$prefix")
      selection=()
    elif [[ ${selection[0]-} == --provider-variants ]]; then
      action=${selection[0]}
      index_fd=${selection[1]}
      # The launcher counts the triple and profile arguments before the inventory paths.
      plan=("${selection[@]:2}")
      inventories=("${selection[@]:8+${selection[7]}}")
      selection=()
    elif [[ ${selection[0]-} == --publish-pinned-provider || ${selection[0]-} == --import-pinned-provider ||
        ${selection[0]-} == --export-pinned-provider ]]; then
      action=${selection[0]}
      index_fd=${selection[1]}
      pin=("${selection[@]:2:3}")
      candidate=${selection[9]}
      reviewed=${selection[10]-}
      if [[ $action == --publish-pinned-provider ]]; then
        action=--check-pinned-provider-artifacts
      elif [[ $action == --export-pinned-provider ]]; then
        inventory_copy=$candidate/artifacts.json
        if [[ $reviewed == --inventory-only ]]; then
          reviewed=
        else
          delivery=$candidate
        fi
        dir=$("${compiler_runner[@]}" "$decoder" --pinned-provider-directory "${selection[@]:5:4}" "${pin[@]}" </dev/null)
        candidate=${PWD%/}/$dir/artifacts.json
        component_inventory_file "$candidate" || exit 1
        # Check the exported inventory against the files in place or their staged copies.
        cp -- "$candidate" "$inventory_copy"
      fi
      plan=("${selection[@]:5:4}" "$candidate" "${pin[@]}")
      selection=()
    elif [[ ${selection[0]-} == --discover-providers ]]; then
      action=--discover-providers
      component_discover
    fi
    if [[ $action == --adapters && -n $contract_action ]]; then
      plan+=(generated)
    elif [[ $action == --type-declarations ||
        ( $action == --export-adapters && ${plan[0]-} == "${prefix}wasm" ) ||
        ( $action == --adapters && ${plan[1]-} == "${prefix}wasm" ) ]]; then
      component_implementation_bindings
    fi
    component_tool component wit --no-docs --color never "$work/wit" >"$work/header"
    IFS= read -r header <"$work/header"
    component_tool component wit --no-docs --json "$work/wit" >"$work/contract"
    {
      if [[ -n $index_fd ]]; then
        if (( ${#inventories[@]} )); then component_inventories "${inventories[@]}" || exit 1; fi
        cat <&"$index_fd"
        printf '\n'
      else
        component_prepare_encoder "${#selection[@]}"
        for path in ${selection[@]+"${selection[@]}"}; do component_manifest "$path"; done
      fi
      cat "$work/contract"
      if [[ -s $work/constructors ]]; then
        printf '\0'
        cat "$work/constructors"
      fi
      if [[ -n $api_baseline ]]; then
        printf '\0'
        cat -- "$api_baseline"
      fi
    } >"$work/graph"
    if [[ -n $builder ]]; then
      component_manifest "$builder" "provider build declaration" >"$work/builder"
      if [[ -z $publish ]]; then
        cat "$work/builder" "$work/graph" |
          "${compiler_runner[@]}" "$decoder" "$action" "$artifact" "$header" "$world" "${plan[@]}" "${selection[@]}"
        exit
      fi
      cat "$work/builder" "$work/graph" |
        "${compiler_runner[@]}" "$decoder" --provider-build-frame "$artifact" "$header" "$world" "${plan[@]}" "${selection[@]}" >"$work/argv"
      build_dir=$(component_output_directory "$publish")
      stage=$(mktemp -d -- "$build_dir/.dx-build-XXXXXXXX")
      cleanup_on_exit "$work" "$stage"
      component_run_builder "$work/argv" "$stage" "${plan[@]:0:4}"
      candidate=$stage/artifacts.json
      action=--check-provider-artifacts
      plan=("${plan[@]:0:4}" "$candidate")
    fi
    if [[ -n $candidate ]]; then
      component_base64 <"$work/contract" >"$work/contract-frame"
      component_manifest "${inventory_copy:-$candidate}" "provider inventory" >"$work/inventory"
      if [[ -n $reviewed ]]; then
        # Compare the decoder input with the separate review before copying any artifacts.
        component_manifest "$reviewed" "reviewed provider inventory" >"$work/reviewed"
        if [[ $reviewed -ef $candidate ]]; then
          echo 'Expected a separate copy of the reviewed provider inventory.' >&2
          exit 1
        fi
        if ! cmp -s "$work/reviewed" "$work/inventory"; then
          echo 'Provider delivery differs from the reviewed inventory.' >&2
          exit 1
        fi
      fi
      cat "$work/inventory" "$work/graph" |
        "${compiler_runner[@]}" "$decoder" "$action" "$artifact" "$header" "$world" "${plan[@]}" ${selection[@]+"${selection[@]}"} >"$work/report"
      if (( ${#pin[@]} )); then
        {
          IFS= read -r publish
          cat >"$work/stage-report"
        } <"$work/report"
        if [[ $action == --export-pinned-provider ]]; then
          component_artifacts "$candidate" "$work/stage-report" "$decoder" "$delivery" "" "" "$work/contract-frame" >/dev/null
        else
          component_publish "$candidate" "$work/stage-report" "$publish" "$decoder" "$work/contract-frame" "${pin[@]}"
        fi
      elif [[ -n $publish ]]; then
        component_publish "$candidate" "$work/report" "$publish" "$decoder" "$work/contract-frame"
      else
        component_artifacts "$candidate" "$work/report" "$decoder" "" "" "" "$work/contract-frame"
      fi
    elif [[ -n $wit_export || ( -n $component_path && -z $adapters ) ]]; then
      # The adapter reader already checks ownership of the selected world.
      "${compiler_runner[@]}" "$decoder" --index "$artifact" "$header" "$world" <"$work/graph" >/dev/null
      if [[ -n $wit_export ]]; then
        component_export_wit "$wit_export"
        exit
      fi
    elif [[ -n $adapters ]]; then
      "${compiler_runner[@]}" "$decoder" "$action" "$artifact" "$header" "$world" "${plan[@]}" <"$work/graph" >"$work/adapters"
      path=${root%/}/$entry
      if [[ $contract_format == bindings ]]; then
        component_adapters "${contract_action%-contract}-adapters" "$work/adapters" "${path%/*}"
      elif [[ -n $contract_action ]]; then
        component_contract "$contract_action" "${packages[0]}"
      else
        component_adapters "$adapters" "$work/adapters" "${path%/*}"
      fi
    else
      "${compiler_runner[@]}" "$decoder" "$action" "$artifact" "$header" "$world" \
        ${plan[@]+"${plan[@]}"} ${selection[@]+"${selection[@]}"} <"$work/graph"
    fi
    if [[ -n $component_path ]]; then
      if [[ -L $component_path || ! -f $component_path || ! -r $component_path ]]; then
        echo "Expected a readable regular component file: $component_path" >&2
        exit 1
      fi
      if ! component_tool component targets --world "$world" "$work/wit" - <"$component_path"; then
        echo "Component $component_path does not satisfy WIT world $world" >&2
        exit 1
      fi
    fi
    exit
  fi
  if (( ${#packages[@]} > 1 )); then
    component_tool component wit --no-docs --color never "$work/wit" >"$work/header"
    "${compiler_runner[@]}" "$decoder" --world "$world" "${packages[0]}" <"$work/header"
  fi
  if [[ ${selection[2]-} == --discover-providers ]]; then
    local -a requested=("${selection[@]}")
    component_discover . "${requested[3]:-0}"
    requested[3]=
    local -a manifests=(${selection[@]+"${selection[@]}"})
    selection=("${requested[@]}")
    for path in ${manifests[@]+"${manifests[@]}"}; do selection+=(--provider "$path"); done
  fi
  if (( ${#selection[@]} )); then
    local setting
    local -a dependency_directories=()
    local -a requested=("${selection[@]:0:2}")
    local -a scanned=("${selection[@]}")
    local i nickname owner
    local -a git=()
    for (( i=2; i<${#scanned[@]}; i+=2 )); do
      if [[ ${scanned[i]} == --dependency-directory ]]; then
        nickname=${scanned[i+1]%%$'\t'*}
        owner=${scanned[i+1]#*$'\t'}
        dependency_directories+=("$nickname" "$owner")
        if [[ $artifact == compose ]]; then sources+=("$owner/lib.dx"); fi
        component_discover "$owner"
        for path in ${selection[@]+"${selection[@]}"}; do
          requested+=(--dependency-provider "$nickname"$'\t'"$owner/$path")
        done
      elif [[ ${scanned[i]} == --dependency-target ]]; then
        build_targets+=("${scanned[i+1]%%$'\t'*}" "${scanned[i+1]#*$'\t'}" "" "" "")
      elif [[ ${scanned[i]} == --locked-dependency ]]; then
        nickname=${scanned[i+1]}
        provider_pin "$nickname"
        provider_lookup "$nickname" ${provider_targets[@]+"${provider_targets[@]}"} || :
        build_targets+=("$nickname" "$setting" "${git[@]}")
      else
        requested+=("${scanned[i]}" "${scanned[i+1]}")
      fi
    done
    selection=("${requested[@]}")
  fi
  component_snapshot
  component_check_contract
  # Escape all three WIT identifiers so a keyword can name a package or world.
  local qualified=${world#*:}
  qualified=%${world%%:*}:%${qualified%%/*}/%${qualified#*/}
  component_tool component embed --world "$qualified" "$work/wit" - <"$work/core" >"$work/embedded"
  component_tool component new --merge-imports-based-on-semver=false - <"$work/embedded" >"$work/component"
  component_tool validate - <"$work/component"
  if [[ $artifact == bundle ]]; then
    bundle=$output
    output=$bundle/../artifacts.json
    artifact=deps-json
  fi
  if [[ $artifact == deps* || $artifact == compose || $hosts != '[]' ]]; then
    prepare_component_reader component-report "$compiler"
    if [[ -n $published_triple ]]; then mkdir -- "$work/provider-frames"; fi
    component_report >"$work/request"
    if [[ $artifact == compose ]]; then
      component_closure
      "${compiler_runner[@]}" --dir "$work::." "$run_module" --compose-component ${composition_plan[@]+"${composition_plan[@]}"} \
        <"$work/deployment" >"$work/compose"
      component_tool validate "$work/compose"
      "${compiler_runner[@]}" "$run_module" --check-composed-imports <"$work/compose"
      if (( report_plan )); then
        cat "$work/composition-plan.json"
        exit
      fi
      if [[ -n $invocation ]]; then
        invoke_component "$work/compose" "$invocation"
        exit
      fi
    else
      local -a report_command=("${compiler_runner[@]}" "$run_module" "$artifact" "$target" "$world" "$entry" ${selection[@]+"${selection[@]}"})
      if [[ -n $published_triple ]]; then
        "${report_command[@]}" <"$work/request" >"$work/resolution" 2>"$work/diagnostic" || component_report_failure
        component_published "$run_module" "$work/resolution" "$target" "$published_triple" "$published_profile"
      else
        "${report_command[@]}" <"$work/request" 2>"$work/diagnostic" || component_report_failure
      fi
    fi
  fi
  if [[ -n $output ]]; then
    for path in "${sources[@]}"; do
      if [[ -L $output || ( -e $output && ! -f $output ) || $path -ef $output ]]; then
        echo "Invalid output path: $output" >&2
        exit 1
      fi
    done
    if [[ -n $bundle ]]; then
      if [[ $artifact == compose ]]; then
        cat "$work/compose" >"$bundle/component"
        cat "$work/composition-plan.json" >"$bundle/composition-plan"
      else
        cat "$work/core" >"$bundle/core"
        cat "$work/component" >"$bundle/component"
      fi
      exit 0
    fi
    publish_component "$work/$artifact" "$output"
  fi
)

# Stage a validated artifact beside its destination before publishing it.
publish_component() {
  local stage
  stage=$(mktemp -d -- "$(dirname -- "$2")/.dx-component-XXXXXXXX")
  cleanup_on_exit "$work" "$stage"
  cat "$1" >"$stage/result"
  if [[ -n $dx_review_directory ]]; then publish_preview "$stage/result" "$2"
  else rename_output "$stage/result" "$2"
  fi
}

# Link explicit local files without resolving a project, executing a guest or granting the caller's directory.
component_compose_files() (
  set -euCo pipefail
  local work= run_module output path copy graph header i=0
  compose_usage() {
    command_help synopsis compose >&2
    exit 2
  }
  [[ -n ${1-} && $1 != -* ]] || compose_usage
  local -a files=("$1")
  shift
  while [[ ${1-} == --with ]]; do
    [[ -n ${2-} && $2 != -* ]] || compose_usage
    files+=("$2")
    shift 2
  done
  [[ ${#files[@]} -ge 2 && $# == 2 && $1 == -o && -n $2 && ( $2 == - || $2 != -* ) ]] || compose_usage
  output=$2
  if ! type -P wasm-tools >/dev/null; then echo 'Component composition requires wasm-tools on PATH.' >&2; exit 1; fi
  create_work
  copy=component
  graph=guest-wit.json
  for path in "${files[@]}"; do
    if [[ -L $path || ! -f $path || ! -r $path ]]; then
      echo "Expected a readable regular component file: $path" >&2
      exit 1
    fi
    if [[ $output != - && ( -L $output || ( -e $output && ! -f $output ) || $path -ef $output || $repo/lib/dx.wasm -ef $output ) ]]; then
      echo "Invalid output path: $output" >&2
      exit 1
    fi
    cp -- "$path" "$work/$copy"
    header=$(od -An -N8 -tx1 <"$work/$copy")
    if [[ ${header//[[:space:]]/} != 0061736d0d000100 ]]; then
      echo "Expected a binary Wasm component: $path" >&2
      exit 1
    fi
    if ! wasm-tools component wit --no-docs --json "$work/$copy" >"$work/$graph"; then
      echo "Cannot read component interface: $path" >&2
      exit 1
    fi
    copy=provider-$i
    graph=$copy.json
    (( ++i ))
  done
  prepare_component_reader component-report "$repo/lib/dx.wasm"
  "${compiler_runner[@]}" --dir "$work::." "$run_module" --compose-files "${files[@]:1}" </dev/null >"$work/compose"
  wasm-tools validate - <"$work/compose"
  "${compiler_runner[@]}" "$run_module" --check-composed-imports <"$work/compose"
  if [[ $output == - ]]; then cat "$work/compose"
  else publish_component "$work/compose" "$output"
  fi
)

# Invokes a staged component without granting access to its source directory.
invoke_component() {
  local status=0
  wasmtime run ${wasmtime_cache[@]+"${wasmtime_cache[@]}"} "--invoke=$2" "$1" || status=$?
  if (( status )); then echo 'Guest invocation failed.' >&2; fi
  return "$status"
}

# Compares two regular reports without granting access to either project.
component_compare_plans() (
  set -eo pipefail
  local work run_module
  create_work || exit 1
  prepare_component_reader component-report "$1"
  {
    component_manifest "$2" "composition plan"
    component_manifest "$3" "composition plan"
  } >"$work/plans"
  "${compiler_runner[@]}" "$run_module" --compare-plan "$4" <"$work/plans"
)

# Verifies the published artifacts before inspecting or invoking the captured component.
use_component_bundle() (
  set -eo pipefail
  local bundle work run_module action=$3 request=--bundle-component
  require_provider_tools
  commands_available wasmtime wasm-tools || { echo 'Component bundles require Wasmtime and wasm-tools on PATH.' >&2; exit 1; }
  bundle=$(cd -P -- "$2" && pwd -P)
  [[ $bundle != *::* ]] || { echo 'Expected a bundle directory without :: in its path.' >&2; exit 1; }
  create_work || exit 1
  prepare_component_reader component-report "$1"
  mkdir -- "$work/verified"
  if [[ $action == plan ]]; then request=--bundle-report; fi
  "${compiler_runner[@]}" --dir "$work/verified::." --dir "$bundle::bundle" "$run_module" "$request" \
    </dev/null >"$work/component.wasm"
  wasm-tools validate "$work/component.wasm"
  case $action in
    plan) cat "$work/verified/plan.json" ;;
    invoke) invoke_component "$work/component.wasm" "$4" ;;
    wit|wit-json)
      local -a options=(--no-docs --color never)
      if [[ $action == wit-json ]]; then options+=(--json); fi
      wasm-tools component wit "${options[@]}" <"$work/component.wasm" >"$work/wit"
      cat "$work/wit"
      ;;
  esac
)

# Recognizes the header written by the bundle publisher.
component_inventory() {
  local previous
  [[ ! -L $1 ]] || return 1
  [[ -e $1 ]] || return 0
  [[ -f $1 ]] && IFS= read -r -n "${#2}" previous <"$1" && [[ $previous == "$2" ]]
}

# Publishes immutable artifacts before switching readers to the new inventory.
component_bundle() (
  set -eo pipefail
  local dir=$1 compiler=$2 workspace=$3 entry=$4 target=$5 kind=$6
  local stage inventory role digest file extension separator= prefix='{"format":"dx-artifacts-v1",'
  local -a roles=(core component)
  shift 6
  while [[ $dir == */ && $dir != / ]]; do dir=${dir%/}; done
  [[ $dir == /* ]] || dir=$PWD/$dir
  mkdir -p -- "$dir"
  inventory=$dir/artifacts.json
  if [[ -L $dir ]] || ! component_inventory "$inventory" "$prefix"; then
    echo "Invalid output path: $inventory" >&2
    exit 1
  fi
  stage=$(mktemp -d -- "$dir/.dx-component-XXXXXXXX")
  cleanup_on_exit "$stage"
  if [[ $kind == compose-bundle ]]; then
    roles=(component composition-plan)
    (component_target "$compiler" "$workspace" "$entry" "$stage" "$kind" "$target" "$@")
  else
    (component_target "$compiler" "$workspace" "$entry" "$stage" "$kind" "$target" "$@") >"$stage/metadata"
  fi
  {
    printf '%s' "$prefix"
    if [[ $kind == bundle ]]; then printf '"component":%s,' "$(<"$stage/metadata")"; fi
    printf '"files":['
    for role in "${roles[@]}"; do
      digest=$(component_checksum <"$stage/$role")
      extension=wasm
      if [[ $role == composition-plan ]]; then extension=json; fi
      file=$role-${digest%% *}.$extension
      if [[ -e $dir/$file || -L $dir/$file ]] || ! ln "$stage/$role" "$dir/$file" 2>/dev/null; then
        if [[ -L $dir/$file || ! -f $dir/$file ]] || ! cmp -s "$stage/$role" "$dir/$file"; then
          echo "Cannot publish component output: $dir/$file" >&2
          exit 1
        fi
      fi
      printf '%s{"role":"%s","path":"%s"}' "$separator" "$role" "$file"
      separator=,
    done
    printf ']}\n'
  } >"$stage/artifacts.json"
  if ! cmp -s "$stage/artifacts.json" "$inventory"; then
    mv -f -- "$stage/artifacts.json" "$inventory"
  fi
)
