# This file is sourced only for checkout comparisons.
# The launcher owns argument validation, host grants and cleanup.
# Keep the build output on a separate pipe.
# Search and the checker use stdin.
session_build() {
  local status=0
  cd "$repo"
  source tools/build-session.sh </dev/null || status=$?
  printf '\n%d\n' "$status"
}
run_session_tool() {
  DX_SESSION_BUILD_FD=3 exec node "$@" 3< <(session_build)
}

reference_deps() {
  flags=()
  if [[ ${1-} == --json ]]; then flags+=(--json); shift; fi
  [[ $# -le 1 && ${1-} != -* ]] || { usage; exit 2; }
  dir=${1-.}
  case $dir in /*) ;; *) dir=$PWD/$dir ;; esac
  cd "$repo"
  # The WasmGC console can send diagnostics to stdout.
  # Only return a graph on success, keeping error output separate for callers piping into tools.
  if report=$(moon run src/cmd/dx --target wasm-gc --release -- --deps "$dir" "${flags[@]}"); then
    printf '%s\n' "$report"
  else
    status=$?
    if [[ -n $report ]]; then printf '%s\n' "$report" >&2; fi
    exit "$status"
  fi
  exit 0
}

reference_check() {
  cd "$repo"
  if (( stdio )); then run_session_tool tools/check-session.mjs "$entry"; fi
  exec moon run src/cmd/dx --target wasm-gc --release -- --check-file "$entry" >&2
}

start_reference_build() {
  exec 3< <(cd -- "$repo" && exec moon run src/cmd/dx --target wasm-gc --release --build-only --quiet </dev/null)
  builder=$!
}

# One atomic sidecar per entry.
# Read the header and bytes from the same descriptor, then verify the private copy that Wasmtime will open.
read_assembly() {
  local source binary
  read -r source binary && [[ $source == "$wat_hash" && $binary =~ ^[0-9a-f]{64}$ ]] &&
    cat > "$work/command.wasm" &&
    (cd -- "$work" && printf '%s  command.wasm\n' "$binary" | sha256sum --check --strict --status)
}
assemble_run() {
  local binary temp
  if [[ -f $record.wasm ]] && read_assembly < "$record.wasm"; then return 0; fi
  # Leave continuation encoding to the running engine across proposal revisions.
  command -v wasm-tools >/dev/null && ! grep -Eq '\(switch |resume_throw_ref ' "$work/command.wat" || return 1
  wasm-tools parse "$work/command.wat" -o "$work/command.wasm" >/dev/null || return 1
  binary=$(sha256sum < "$work/command.wasm") || return 1
  temp=$(mktemp "$record.wasm.XXXXXXXX") || return 1
  if ! { printf '%s %s\n' "$wat_hash" "${binary%% *}" && cat "$work/command.wasm"; } > "$temp" ||
     ! mv -f -- "$temp" "$record.wasm"; then
    rm -f -- "$temp"
  fi
}
clock_import='(import "wasi:clocks/monotonic-clock@0.2.0" "now"'
process_import='(import "dx_process_v1" "run"'
tcp_import='(import "dx_tcp_v1" '
cached_command() {
  local key record wat_hash clock process tcp kind missing=
  command -v jq >/dev/null && command -v sha256sum >/dev/null || return 1
  key=$(printf %s "$entry" | sha256sum) || return 1
  record=${DX_CACHE_DIR:-$repo/_build}/dx-commands-v1/${key%% *}.json
  if [[ $cache_output == wasm ]]; then record=${record%.json}.build.json; fi
  [[ -f $record ]] || return 1
  if [[ ! -e ${entry%/*}/dx.lib ]]; then
    missing=${entry%/*}/dx.lib
  elif [[ ! -e ${entry%/*}/dx.lock ]]; then
    missing=${entry%/*}/dx.lock
  fi
  jq -sj --arg output "$cache_output" --arg entry "$entry" --arg missing "$missing" \
    --arg clock "$clock_import" --arg process "$process_import" --arg tcp "$tcp_import" -f "$repo/tools/cached-run.jq" \
    "$record" > "$work/command.wat" 2> "$work/checksums" || return 1
  # Verify the payload and every source before decoding Wasm or trusting host requirements inferred from WAT.
  {
    read -r compiler_hash wat_hash clock process tcp kind &&
      (cd -- "$work" && sha256sum --check --strict --status)
  } < "$work/checksums" || return 1
  if [[ $kind == wasm ]]; then
    base64 --decode < "$work/command.wat" > "$work/command.wasm" || return 1
    run_module=$work/command.wasm
    return 0
  fi
  # The compiler emits single-line WAT.
  # Preserve each quoted string as capture 1 and remove only markers outside strings, as in stripTrapMarkers.
  if [[ $format == wat ]]; then
    printf '\n' >> "$work/command.wat" || return 1
    LC_ALL=C sed -E 's/("([^"\\]|\\.)*")| \(;dx\.trap [0-9]+ [0-9]+;\)/\1/g' \
      "$work/command.wat" > "$work/plain.wat" || return 1
    mv -- "$work/plain.wat" "$work/command.wat" || return 1
  fi
  if [[ $mode == run || $format == native ]]; then set_host_flags "$clock" "$process" "$tcp"; fi
  # Both script hosts consume the same verified binary.
  # The embedded host still validates its supported features and installs fresh grants below.
  if [[ $mode == run ]] && assemble_run; then
    run_module=$work/command.wasm
  fi
}
# The usual artifact path is only a prediction.
# Hash a private snapshot during the build and accept it only after comparing with Moon's output.
snapshot_compiler() {
  [[ -f $predicted ]] && cp -- "$predicted" "$work/previous.wasm" &&
    sha256sum < "$work/previous.wasm" > "$work/previous.sha256"
}
compiler_matches() {
  local artifact
  [[ -n $compiler_hash ]] || return 1
  # Match the complete response for the common path.
  # Other layouts, escaped paths and alternate artifacts still go through the JSON parser.
  if [[ $build == '{"artifacts_path":["'"$predicted"'"]}' && $predicted != *'\'* && $predicted != *'"'* ]]; then
    artifact=$predicted
  else
    artifact=$(jq -er '.artifacts_path[0]' <<< "$build") || return 1
  fi
  if [[ -f $work/previous.sha256 && $(< "$work/previous.sha256") == "$compiler_hash  -" ]] &&
     cmp -s -- "$work/previous.wasm" "$artifact"; then
    return 0
  fi
  [[ $(sha256sum < "$artifact") == "$compiler_hash  -" ]]
}
detect_host_imports() {
  local clock=false process=false tcp=false
  if grep -Fq "$clock_import" "$work/command.wat"; then clock=true; fi
  if grep -Fq "$tcp_import" "$work/command.wat"; then tcp=true; fi
  if grep -Fq "$process_import" "$work/command.wat"; then process=true; fi
  set_host_flags "$clock" "$process" "$tcp"
}
assemble_command() {
  source "$repo/tools/assemble-command.sh" "$work" "${map_flags[*]}"
}

compile_reference() {
  cache_output=wat
  if [[ $mode == build && $format == wasm && ${#map_flags[@]} == 0 ]]; then cache_output=wasm; fi

  if (( ${#module_flags[@]} )); then
    (cd -- "$repo" && exec moon run src/cmd/dx --target wasm-gc --release -- --file "$entry") > "$work/command.wat"
  elif (( ${#map_flags[@]} == 0 )); then
    predicted=$repo/_build/wasm-gc/release/build/cmd/dx/dx.wasm
    # Validate the command while Moon refreshes the compiler.
    # Always join the build before checking its bytes or falling back to Node.
    run_module=$work/command.wat
    snapshot_compiler 2>/dev/null &
    snapshot=$!
    cached_command 2>/dev/null || compiler_hash=
    # Assembly can overlap compiler selection.
    # Keep both output streams and the binary private until Moon confirms the compiler in the cache key.
    if [[ $cache_output == wasm && $run_module == "$work/command.wat" && -n $compiler_hash ]]; then
      assemble_command 3<&- > "$work/assembly.out" 2> "$work/assembly.err" &
      assembler=$!
    fi
    wait "$snapshot" || true
    # Drain the pipe before waiting, including multiline JSON from wrappers.
    IFS= read -r -d '' build <&3 || true
    exec 3<&-
    build_status=0
    wait "$builder" || build_status=$?
    build=${build%$'\n'}
    if (( build_status == 0 )) && compiler_matches 2>/dev/null; then
      if [[ -n $assembler ]]; then
        status=0
        wait "$assembler" || status=$?
        [[ ! -s $work/assembly.out ]] || cat "$work/assembly.out"
        [[ ! -s $work/assembly.err ]] || cat "$work/assembly.err" >&2
        (( status == 0 )) || exit "$status"
      fi
    else
      if [[ -n $assembler ]]; then
        wait "$assembler" || true
        assembler=
      fi
      if [[ -f $work/command.wasm ]]; then rm -f -- "$work/command.wasm"; fi
      (( build_status == 0 )) || exit "$build_status"
      run_module=$work/command.wat
      node "$repo/tools/compile-command.mjs" "$entry" "$work" "" "$build" "$cache_output" > "$work/command.wat"
      if [[ $cache_output == wasm && -s $work/command.wasm ]]; then
        run_module=$work/command.wasm
      else
        detect_host_imports
      fi
    fi
  else
    node "$repo/tools/compile-command.mjs" "$entry" "$work" "${map_flags[@]}" > "$work/command.wat"
    detect_host_imports
  fi
}
