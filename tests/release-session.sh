# Replace a grant and the compiler pathname while keeping the original session open.
check_session_layout() (
  local compiler=$1 action=$2 pid input output reply driver
  for driver in check-session build-session standalone-session; do
    [[ ! -e ${compiler%/*}/../tools/$driver.mjs ]] || false
  done
  local -a flags=() options=()
  mkdir "$work/session $action"
  cd "$work/session $action"
  mkdir project dep printer
  cp "$compiler" selected.wasm
  printf '%s\n' '(library "dep" (expose api))' > dep/lib.dx
  printf '%s\n' '(export/fn value [] i32/T 42)' > dep/api.dx
  printf '%s\n' '(export/fn answer [] i32/T 1)' > project/main.dx
  if [[ $action == build ]]; then
    flags=(--module)
    options=(--format wat -o result.wat)
  fi
  coproc Session { PATH="$PWD/printer:$PATH" dx "$action" --compiler selected.wasm --workspace . "${flags[@]}" --stdio dep/../project/main.dx "${options[@]}"; }
  pid=$Session_PID input=${Session[1]} output=${Session[0]}
  request() {
    printf '%s\n' "$action" >&"$input"
    IFS= read -r -t 30 reply <&"$output"
    if [[ $1 == ok ]]; then
      [[ $reply == '{"ok":true}' ]] || false
    else
      [[ $reply == '{"ok":false,"diagnostic":'* ]] || false
      if [[ $action == build ]]; then cmp saved result.wat; fi
    fi
  }
  request ok
  if [[ $action == build ]]; then cp result.wat saved; fi
  printf 'replaced\n' >| selected.wasm
  mv project original
  request error
  mkdir project
  printf '%s\n' '(import dep/api)' '(export/fn answer [] i32/T (api/value))' > project/main.dx
  request error
  printf '%s\n' '(library "app" (depend dep (path "../dep")))' > project/lib.dx
  request ok
  if [[ $action == build ]]; then
    dx build --workspace . --module project/main.dx --format wat -o reference.wat
    cmp reference.wat result.wat
    dx build --workspace . --module project/main.dx --format wat -o - | cmp - reference.wat
    cp result.wat saved
    cat > printer/wasm-tools <<'SH'
#!/bin/sh
printf partial
printf 'failed "print"\nsecond line\n' >&2
exit 1
SH
    chmod +x printer/wasm-tools
    request error
    [[ $reply == *'failed \u0022print\u0022\u000asecond line'* ]] || false
    if PATH="$PWD/printer:$PATH" dx build --workspace . --module project/main.dx --format wat -o - > partial 2> error; then exit 1; fi
    [[ ! -s partial && $(<error) == $'failed "print"\nsecond line' ]] || false
    rm printer/wasm-tools
    request ok
  fi
  rm project/lib.dx
  request error
  mv project moved
  mv original project
  request ok
  exec {input}>&-
  wait "$pid"
)

# Check that the selected compiler image survives edits or falls back when the package pair changes.
check_resident_companion() (
  local installed=${1%/*}/.. bundle="$work/resident companion/package" reply pid input output
  [[ -f $installed/lib/resident-compiler.sha256 ]] || exit 0
  mkdir "$work/resident companion"
  cd "$work/resident companion"
  cp -a "$installed" "$bundle"
  local -a digests
  mapfile -t digests <"$bundle/lib/resident-compiler.sha256"
  export DX_REAL_WASMTIME DX_RESIDENT_TRACE="$PWD/worker"
  DX_REAL_WASMTIME=$(command -v wasmtime)
  mkdir bin
  cat > bin/wasmtime <<'SH'
#!/usr/bin/env bash
previous=
for arg in "$@"; do
  if [[ $arg == --std-preopen && $previous == /proc/*/fd/* ]]; then
    digest=$(sha256sum <"$previous")
    printf '%s\n' "${digest%% *}" >"$DX_RESIDENT_TRACE"
    break
  fi
  previous=$arg
done
exec "$DX_REAL_WASMTIME" "$@"
SH
  chmod +x bin/wasmtime
  export PATH="$PWD/bin:$bundle:$PATH"
  unset DX_COMPILER
  printf '%s\n' '(export/fn answer [] i32/T 42)' > sample.dx
  cp "$bundle/lib/dx.wasm" general.wasm
  cp "$bundle/lib/resident-compiler.wasm" companion.wasm
  coproc Resident { dx build --module --stdio sample.dx -o result.wasm; }
  pid=$Resident_PID input=${Resident[1]} output=${Resident[0]}
  printf 'build\n' >&"$input"
  IFS= read -r -t 30 reply <&"$output"
  [[ $reply == '{"ok":true}' ]] || false
  local selected=$(<"$DX_RESIDENT_TRACE")
  [[ $selected == "${digests[0]}" || $selected == "${digests[1]}" ]] || false
  if [[ ${DX_EXPECT_PAIRED_RESIDENT:-0} == 1 ]]; then [[ $selected == "${digests[1]}" ]]; fi
  # The original files change while the session is open and a library grant forces a restart.
  cp result.wasm saved.wasm
  printf invalid >| "$bundle/lib/dx.wasm"
  mv "$bundle/lib/resident-compiler.wasm" retired.wasm
  printf '%s\n' '(library "sample")' > lib.dx
  printf 'build\n' >&"$input"
  IFS= read -r -t 30 reply <&"$output"
  [[ $reply == '{"ok":true}' && $(<"$DX_RESIDENT_TRACE") == "$selected" ]] || false
  cmp result.wasm saved.wasm
  exec {input}>&-
  wait "$pid"
  cp general.wasm "$bundle/lib/dx.wasm"
  # Either changed file prevents selecting the companion in a fresh session.
  printf invalid > "$bundle/lib/resident-compiler.wasm"
  expect '{"ok":true}' dx check --stdio sample.dx <<<check
  [[ $(<"$DX_RESIDENT_TRACE") == "${digests[0]}" ]] || false
  cp companion.wasm "$bundle/lib/resident-compiler.wasm"
  printf '\000\002\001x' >>"$bundle/lib/dx.wasm"
  expect '{"ok":true}' dx check --stdio sample.dx <<<check
  local changed
  changed=$(sha256sum <"$bundle/lib/dx.wasm")
  [[ $(<"$DX_RESIDENT_TRACE") == "${changed%% *}" ]] || false
  cp general.wasm "$bundle/lib/dx.wasm"
  expect '{"ok":true}' dx check --compiler general.wasm --stdio sample.dx <<<check
  [[ $(<"$DX_RESIDENT_TRACE") == "${digests[0]}" ]] || false
  if [[ $selected == "${digests[1]}" ]]; then
    ln "$bundle/lib/resident-compiler.wasm" alias.wasm
    expect '{"ok":false,"diagnostic":"Invalid output path: alias.wasm"}' dx build --module --stdio sample.dx -o alias.wasm <<<build
    cmp alias.wasm companion.wasm
  fi
)
