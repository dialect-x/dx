# Loaded only by source checkouts.
# A saved list only selects inputs to hash, never their expected contents.
help_inputs() (
  set -o pipefail
  cd -- "$repo" || return 1
  local file
  local -a inputs=(lib/dx.wasm tools/help-build.dx tools/builtin/*.dx)
  if [[ -e pkg/dx.lock || -L pkg/dx.lock ]]; then inputs+=(pkg/dx.lock); fi
  if [[ -n ${1-} ]]; then
    [[ -f $1 && ! -L $1 ]] || return 1
    while read -r _ file; do
      [[ $file =~ ^(std|tools|pkg)/([a-z0-9-]+/)*[a-z0-9-]+\.(dx|lib|lock)$ ]] || return 1
      inputs+=("$file")
    done < "$1"
  fi
  for file in "${inputs[@]}"; do [[ -f $file && ! -L $file ]] || return 1; done
  sha256sum "${inputs[@]}"
)

help_outputs() (
  set -o pipefail
  cd -- "$1" || return 1
  local file
  for file in help.wasm operation/*.dx; do [[ -f $file && ! -L $file ]] || return 1; done
  sha256sum help.wasm operation/*.dx | sha256sum
)

# Build before reading stdin and publish the command and examples together.
build_help() (
  local stage reader examples status=0 key bundle
  umask 077
  mkdir -p -- "$cache" || return 1
  stage=$(mktemp -d "$cache/.help-XXXXXXXX") || return 1
  trap 'rm -rf -- "$stage"' EXIT
  mkdir -p "$stage/bundle/operation" || return 1
  help_inputs > "$stage/base" || return 1
  "${plain_compiler[@]}" --dir "$repo/pkg::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry help.dx --library build-inputs >"$stage/help.json" &
  reader=$!
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry operation-example.dx build-inputs >"$stage/examples.json" &
  examples=$!
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry help-build.dx build >"$stage/unpack.wasm" || status=1
  wait "$reader" || status=1
  wait "$examples" || status=1
  (( status == 0 )) || return 1
  "${plain_compiler[@]}" --dir "$stage::." "$stage/unpack.wasm" >"$stage/inputs" || return 1
  "${plain_compiler[@]}" --dir "$stage/bundle/operation::." --dir "$repo/tools/builtin::builtin" \
    "$stage/examples.wasm" || return 1
  mv -- "$stage/help.wasm" "$stage/bundle/" || return 1
  help_outputs "$stage/bundle" >"$stage/bundle/digest" || return 1
  # Compare the inputs the compiler actually used with the current files before publication.
  key=$(cat "$stage/base" "$stage/inputs" | sha256sum) || return 1
  [[ $(help_inputs "$stage/inputs" | sha256sum) == "$key" ]] || return 1
  bundle=$cache/${key%% *}
  mv -Tn -- "$stage/bundle" "$bundle" || return 1
  mv -Tf -- "$stage/inputs" "$cache/inputs" || return 1
  printf '%s' "$bundle"
)

checkout_help() (
  local LC_ALL=C GLOBIGNORE= cache=${DX_CACHE_DIR:-$repo/_build} key bundle digest
  [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -f $repo/tools/bootstrap.sh &&
     -f $repo/lib/dx.wasm && $- != *f* && $repo != *::* && ! -L $repo/std &&
     ! -L $repo/tools && ! -L $repo/tools/builtin && ! -L $repo/pkg ]] || return 1
  [[ $cache == /* ]] || cache=$repo/_build
  set -o pipefail
  cache+=/dx-help-v2
  [[ $cache != *::* && /$cache/ != */../* && $cache != *$'\n'* ]] && stream_arguments "$cache$repo" || return 1
  shopt -u failglob nocaseglob dotglob nullglob
  if key=$(help_inputs "$cache/inputs" | sha256sum) && [[ -d $cache/${key%% *} ]]; then
    bundle=$cache/${key%% *}
  else
    bundle=$(build_help) || return 1
  fi
  [[ ! -L $bundle && -f $bundle/digest && ! -L $bundle/digest && ! -L $bundle/operation ]] || return 1
  digest=$(help_outputs "$bundle") || return 1
  [[ $digest == "$(<"$bundle/digest")" ]] || return 1
  printf '%s' "$bundle"
)

# Use a reproducible snapshot before seed installation or when the cache is unavailable.
offline_help() (
  local help_command=$repo/tools/offline/help.wasm operations
  [[ -f $help_command ]] || exit 4
  if [[ $kind == library || $kind == module ]]; then
    operations=$(mktemp -d) || exit 4
    trap "rm -rf -- $(printf %q "$operations")" EXIT
    "${plain_compiler[@]}" --dir "$operations::." --dir "$repo/tools/builtin::builtin" \
      "$repo/tools/offline/operation-example.wasm" </dev/null || exit 4
  fi
  show_module_help "$@"
  exit 4
)
