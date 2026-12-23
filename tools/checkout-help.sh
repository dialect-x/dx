# Loaded only by seeded source checkouts.
# Hash the seed and the checkout sources used by the two documentation commands.
help_inputs() (
  set -o pipefail
  cd -- "$repo" || return 1
  local file
  local -a inputs=(lib/dx.wasm pkg/dx.lib pkg/*/dx.lib pkg/*.dx pkg/documentation/*.dx
    std/*.dx tools/operation-example.dx tools/builtin/*.dx)
  if [[ -e pkg/dx.lock || -L pkg/dx.lock ]]; then inputs+=(pkg/dx.lock); fi
  # A library listing can include a pipe or a link with a source extension.
  for file in "${inputs[@]}"; do [[ -f $file && ! -L $file ]] || return 1; done
  sha256sum "${inputs[@]}" | sha256sum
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
  local stage reader status=0
  umask 077
  mkdir -p -- "$cache" || return 1
  stage=$(mktemp -d "$cache/.help-XXXXXXXX") || return 1
  trap 'rm -rf -- "$stage"' EXIT
  mkdir "$stage/operation" || return 1
  "${plain_compiler[@]}" --dir "$repo/pkg::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry help.dx --library build >"$stage/help.wasm" &
  reader=$!
  "${plain_compiler[@]}" --dir "$repo/tools::." --dir "$repo/std::std" "$repo/lib/dx.wasm" \
    --std-preopen --entry operation-example.dx build >"$stage/examples.wasm" || status=1
  wait "$reader" || return 1
  (( status == 0 )) || return 1
  "${plain_compiler[@]}" --dir "$stage/operation::." --dir "$repo/tools/builtin::builtin" \
    "$stage/examples.wasm" || return 1
  rm -- "$stage/examples.wasm" || return 1
  help_outputs "$stage" >"$stage/digest" || return 1
  [[ $(help_inputs) == "$key" ]] || return 1
  mv -Tn -- "$stage" "$bundle"
)

checkout_help() (
  local LC_ALL=C GLOBIGNORE= cache=${DX_CACHE_DIR:-$repo/_build} key bundle digest
  [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -f $repo/tools/bootstrap.mjs &&
     -f $repo/lib/dx.wasm && $- != *f* && $repo != *::* && ! -L $repo/std &&
     ! -L $repo/tools && ! -L $repo/tools/builtin && ! -L $repo/pkg ]] || return 1
  [[ $cache == /* ]] || cache=$repo/_build
  cache+=/dx-help-v1
  [[ $cache != *::* && /$cache/ != */../* && $cache != *$'\n'* ]] && stream_arguments "$cache$repo" || return 1
  shopt -u failglob nocaseglob dotglob nullglob
  key=$(help_inputs) || return 1
  bundle=$cache/${key%% *}
  if [[ ! -d $bundle ]]; then build_help || return 1; fi
  [[ ! -L $bundle && -f $bundle/digest && ! -L $bundle/digest && ! -L $bundle/operation ]] || return 1
  digest=$(help_outputs "$bundle") || return 1
  [[ $digest == "$(<"$bundle/digest")" ]] || return 1
  printf '%s' "$bundle"
)
