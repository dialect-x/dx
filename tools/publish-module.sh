# Publishes one validated build reply from the portable compiler session.
publication_error() {
  "${wasm_runner[@]}" "$framer" error "$1" </dev/null
}

# Pin the output directory across staging, input comparisons and the final rename.
install_module() (
  local parent=${output%/*} leaf=${output##*/} fd stage target input permissions
  if [[ $parent == "$output" ]]; then parent=.; fi
  parent=${parent:-/}
  [[ -d $parent && -n $leaf ]] || return 1
  if [[ $library == yes && $leaf == dx.lock && $parent -ef "$directory" ]]; then return 1; fi
  local base
  if fifo_sessions; then
    if [[ $parent != /* ]]; then parent=$PWD/$parent; fi
    cd -P -- "$parent" || return 1
    base=.
  else
    exec {fd}<"$parent" || return 1
    base=/proc/self/fd/$fd
  fi
  target=$base/$leaf
  stage=$(mktemp -d "$base/.dx-build-XXXXXXXX") || return 1
  cleanup_on_exit "$stage"
  if [[ $format == wat ]]; then
    if ! wasm-tools print --name-unnamed < "$work/module.wasm" > "$stage/output" 2>| "$work/printer"; then
      return 2
    fi
  else
    cat "$work/module.wasm" > "$stage/output" || return 1
  fi
  [[ ! -L $target ]] || return 1
  # The draft can have no inode yet, even on the second build.
  if [[ -n $draft ]]; then
    [[ -d ${draft%/*}/ && ! $target -ef $draft &&
       ( ${draft##*/} != "$leaf" || ! ${draft%/*}/ -ef $base ) ]] || return 1
  fi
  if [[ -e $target ]]; then
    [[ -f $target && -w $target ]] || return 1
    [[ ! $target -ef ${protected_seed-} ]] || return 1
    for input in "$entry" "$standalone" "${inputs[@]}"; do
      [[ -e $input && ! $target -ef $input ]] || return 1
    done
    if apple_tools; then permissions=$(stat -f %Lp "$target") || return 1
    else permissions=$(stat -c %a -- "$target") || return 1
    fi
    printf -v permissions '%03o' "$((8#$permissions & 0777))"
    chmod "$permissions" "$stage/output" || return 1
  fi
  same_session && [[ $parent -ef $base ]] || return 1
  rename_output "$stage/output" "$target"
)

# Copy both counted payloads without reading ahead into the next reply.
read_publication() {
  if [[ $OSTYPE == darwin* ]]; then
    # macOS head can discard buffered pipe data, so bound each read to the current payload.
    perl -e '
      for my $part (0, 1) {
        my $left = $ARGV[$part];
        open my $out, ">", $ARGV[$part + 2] or exit 1;
        while ($left) {
          my $n = sysread(STDIN, my $buffer, $left > 65536 ? 65536 : $left);
          exit 1 unless $n && print {$out} $buffer;
          $left -= $n;
        }
        close $out or exit 1;
      }
    ' "$1" "$2" "$3" "$4"
  else
    head -c "$1" >| "$3" && head -c "$2" >| "$4" &&
      [[ $(wc -c < "$3") -eq $1 && $(wc -c < "$4") -eq $2 ]]
  fi
}

# Consume counted bytes without letting the next public request reach the scalar evaluator.
build_reply() {
  local line names size path end draft= query=build
  # Each publication starts a fresh sequence of compile-time calls.
  local snapshot= seen= count=0
  local -a inputs=()
  if (( ${#module_flags[@]} )); then query=module; fi
  # Forward the escaped suffix from the line reader without interpreting its JSON here.
  send_worker builtin printf '%s%b\n' "$query" "$1" || return 1
  while IFS= read -r line <&"$receive"; do
    case $line in
      '{"ok":false,'*) printf '%s\n' "$line"; return 0 ;;
      'DXSCALAR2 '*) send_worker scalar_reply "$line" <&"$receive" || return 1 ;;
      *) break ;;
    esac
  done
  [[ $line =~ ^DXBUILD1\ ([1-9][0-9]{0,9})\ ([1-9][0-9]{0,9})$ ]] || return 1
  names=${BASH_REMATCH[1]} size=${BASH_REMATCH[2]}
  (( names + size <= 2147483647 )) || return 1
  read_publication "$names" "$size" "$work/inputs" "$work/module.wasm" <&"$receive" &&
    IFS= read -r -d '' -n 1 end <&"$receive" && [[ $end == $'\n' ]] || return 1
  printf '\0' >> "$work/inputs" || return 1
  while IFS= read -r -d '' path; do
    [[ $path == /* ]] || return 1
    if [[ -n $1 && -z $draft ]]; then draft=$path
    else inputs+=("$path")
    fi
  done < "$work/inputs"
  (( ${#inputs[@]} )) || return 1
  if ! validate_private_core "$work/module.wasm" >/dev/null 2>&1; then
    printf '%s\n' '{"ok":false,"diagnostic":"Invalid standalone Wasm output"}'
  elif install_module 2>/dev/null; then
    printf '%s\n' '{"ok":true}'
  elif [[ $? == 2 ]]; then
    if [[ -s $work/printer ]]; then
      "${wasm_runner[@]}" "$framer" error < "$work/printer"
    else publication_error 'wasm-tools failed'
    fi
  else
    publication_error "Invalid output path: $output"
  fi
}
