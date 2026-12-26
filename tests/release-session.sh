# Replace a grant and the compiler pathname while keeping the original session open.
check_session_layout() (
  local compiler=$1 action=$2 pid input output reply driver
  for driver in check-session build-session standalone-session; do
    [[ ! -e ${compiler%/*}/../tools/$driver.mjs ]]
  done
  local -a flags=() options=()
  mkdir "$work/session $action"
  cd "$work/session $action"
  mkdir project dep printer
  cp "$compiler" selected.wasm
  printf '%s\n' '(library "dep" (expose api))' > dep/lib.dx
  printf '%s\n' '(fn value [] i32/T 42)' > dep/api.dx
  printf '%s\n' '(fn answer [] i32/T 1)' > project/main.dx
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
      [[ $reply == '{"ok":true}' ]]
    else
      [[ $reply == '{"ok":false,"diagnostic":'* ]]
      if [[ $action == build ]]; then cmp saved result.wat; fi
    fi
  }
  request ok
  if [[ $action == build ]]; then cp result.wat saved; fi
  printf 'replaced\n' >| selected.wasm
  mv project original
  request error
  mkdir project
  printf '%s\n' '(import dep/api)' '(fn answer [] i32/T (api/value))' > project/main.dx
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
    [[ $reply == *'failed \u0022print\u0022\u000asecond line'* ]]
    if PATH="$PWD/printer:$PATH" dx build --workspace . --module project/main.dx --format wat -o - > partial 2> error; then exit 1; fi
    [[ ! -s partial && $(<error) == $'failed "print"\nsecond line' ]]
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
