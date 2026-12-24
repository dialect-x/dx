# Publishes one validated build reply from the portable compiler session.
publication_error() {
  "${wasm_runner[@]}" "$repo/lib/session-line.wasm" error "$1" </dev/null
}

# Pin the output directory across staging, input comparisons and the final rename.
install_module() (
  local parent=${output%/*} leaf=${output##*/} fd stage target input permissions
  if [[ $parent == "$output" ]]; then parent=.; fi
  parent=${parent:-/}
  [[ -d $parent && -n $leaf ]] || return 1
  exec {fd}<"$parent" || return 1
  target=/proc/self/fd/$fd/$leaf
  if [[ $library == yes && $leaf == dx.lock && $parent -ef "$directory" ]]; then return 1; fi
  stage=$(mktemp -d "/proc/self/fd/$fd/.dx-build-XXXXXXXX") || return 1
  trap 'rm -rf -- "$stage"' EXIT
  if [[ $format == wat ]]; then
    if ! wasm-tools print --name-unnamed < "$work/module.wasm" > "$stage/output" 2>| "$work/printer"; then
      return 2
    fi
  else
    cat "$work/module.wasm" > "$stage/output" || return 1
  fi
  [[ ! -L $target ]] || return 1
  if [[ -e $target ]]; then
    [[ -f $target && -w $target ]] || return 1
    for input in "$entry" "$standalone" "${inputs[@]}"; do
      [[ -e $input && ! $target -ef $input ]] || return 1
    done
    permissions=$(stat -c %a -- "$target") || return 1
    printf -v permissions '%03o' "$((8#$permissions & 0777))"
    chmod "$permissions" "$stage/output" || return 1
  fi
  same_session && [[ $parent -ef /proc/self/fd/$fd ]] || return 1
  mv -fT -- "$stage/output" "$target"
)

valid_module() {
  local features
  validate_core "$work/module.wasm" && return 0
  core_binary < "$work/module.wasm" || return 1
  runtime_features
  wasmtime compile -O opt-level=0 -W "$features,exceptions=y" -o "$work/validated.cwasm" \
    "$work/module.wasm" </dev/null >/dev/null 2>&1
}

# Consume counted bytes without letting the next public request reach the scalar evaluator.
build_reply() {
  local line names size path end snapshot= seen= count=0 query=build
  local -a inputs=()
  if (( ${#module_flags[@]} )); then query=module; fi
  printf '%s\n' "$query" >&"$send" || return 1
  while IFS= read -r line <&"$receive"; do
    case $line in
      '{"ok":false,'*) printf '%s\n' "$line"; return 0 ;;
      'DXSCALAR2 '*) scalar_reply "$line" <&"$receive" >&"$send" || return 1 ;;
      *) break ;;
    esac
  done
  [[ $line =~ ^DXBUILD1\ ([1-9][0-9]{0,9})\ ([1-9][0-9]{0,9})$ ]] || return 1
  names=${BASH_REMATCH[1]} size=${BASH_REMATCH[2]}
  (( names + size <= 2147483647 )) || return 1
  head -c "$names" <&"$receive" >| "$work/inputs" &&
    head -c "$size" <&"$receive" >| "$work/module.wasm" &&
    IFS= read -r -d '' -n 1 end <&"$receive" && [[ $end == $'\n' ]] || return 1
  [[ $(wc -c < "$work/inputs") == "$names" && $(wc -c < "$work/module.wasm") == "$size" ]] || return 1
  printf '\0' >> "$work/inputs" || return 1
  while IFS= read -r -d '' path; do
    [[ $path == /* ]] || return 1
    inputs+=("$path")
  done < "$work/inputs"
  if ! valid_module; then
    printf '%s\n' '{"ok":false,"diagnostic":"Invalid standalone Wasm output"}'
  elif install_module 2>/dev/null; then
    printf '%s\n' '{"ok":true}'
  elif [[ $? == 2 ]]; then
    if [[ -s $work/printer ]]; then
      "${wasm_runner[@]}" "$repo/lib/session-line.wasm" error < "$work/printer"
    else publication_error 'wasm-tools failed'
    fi
  else
    publication_error "Invalid output path: $output"
  fi
}
