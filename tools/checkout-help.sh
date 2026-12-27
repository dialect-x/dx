# Loaded only by source checkouts.
# A saved list only selects inputs to hash, never their expected contents.
help_inputs() (
  set -o pipefail
  cd -- "$repo" || return 1
  local file
  local -a inputs=(lib/dx.wasm tools/help-build.dx)
  if [[ -e support/dx.lock || -L support/dx.lock ]]; then inputs+=(support/dx.lock); fi
  if [[ -n ${1-} ]]; then
    [[ -f $1 && ! -L $1 ]] || return 1
    while read -r _ file; do
      [[ $file =~ ^(std|support)/([a-z0-9-]+/)*[a-z0-9-]+\.(dx|lib|lock)$ ]] || return 1
      inputs+=("$file")
    done < "$1"
  fi
  for file in "${inputs[@]}"; do [[ -f $file && ! -L $file ]] || return 1; done
  sha256sum "${inputs[@]}"
)

# Publish the reader before consuming stdin and read live templates on each request.
build_help() (
  local stage reader status=0 key bundle
  umask 077
  mkdir -p -- "$cache" || return 1
  stage=$(mktemp -d "$cache/.help-XXXXXXXX") || return 1
  cleanup_on_exit "$stage"
  mkdir "$stage/bundle" || return 1
  help_inputs > "$stage/base" || return 1
  "${plain_compiler[@]}" --dir "$repo/support::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry checkout-help.dx --library build-inputs >"$stage/help.json" &
  reader=$!
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry help-build.dx build >"$stage/unpack.wasm" || status=1
  wait "$reader" || status=1
  (( status == 0 )) || return 1
  "${plain_compiler[@]}" --dir "$stage::." "$stage/unpack.wasm" >"$stage/inputs" || return 1
  mv -- "$stage/help.wasm" "$stage/bundle/" || return 1
  sha256sum <"$stage/bundle/help.wasm" >"$stage/bundle/digest" || return 1
  # Compare the inputs the compiler actually used with the current files before publication.
  key=$(cat "$stage/base" "$stage/inputs" | sha256sum) || return 1
  [[ $(help_inputs "$stage/inputs" | sha256sum) == "$key" ]] || return 1
  bundle=$cache/${key%% *}
  mv -Tn -- "$stage/bundle" "$bundle" || return 1
  mv -Tf -- "$stage/inputs" "$cache/inputs" || return 1
  printf '%s' "$bundle"
)

checkout_help() (
  local LC_ALL=C cache=${DX_CACHE_DIR:-$repo/_build} key bundle digest
  [[ -f $repo/tools/bootstrap.sh && $repo != *::* && ! -L $repo/std &&
     ! -L $repo/tools && ! -L $repo/support ]] || return 1
  [[ $cache == /* ]] || cache=$repo/_build
  set -o pipefail
  cache+=/dx-help-v3
  [[ $cache != *::* && /$cache/ != */../* && $cache != *$'\n'* ]] && stream_arguments "$cache$repo" || return 1
  if key=$(help_inputs "$cache/inputs" | sha256sum) && [[ -d $cache/${key%% *} ]]; then
    bundle=$cache/${key%% *}
  else
    bundle=$(build_help) || return 1
  fi
  [[ ! -L $bundle && -f $bundle/digest && ! -L $bundle/digest &&
     -f $bundle/help.wasm && ! -L $bundle/help.wasm ]] || return 1
  digest=$(sha256sum <"$bundle/help.wasm") || return 1
  [[ $digest == "$(<"$bundle/digest")" ]] || return 1
  printf '%s' "$bundle/help.wasm"
)
