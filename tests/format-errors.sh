#!/usr/bin/env bash
# Exercises file and pipe formatting through the launcher with Node blocked.
set -euCo pipefail
unset CDPATH
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
fmt=("$root/dx" fmt)
if [[ -n ${DX_COMPILER-} ]]; then fmt+=(--compiler "$DX_COMPILER"); fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-format-errors.XXXXXXXX")
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin
printf '%s\n' '#!/bin/sh' 'echo node >> calls' 'exit 45' > bin/node
chmod +x bin/node
export PATH="$work/bin:$PATH" DX_CACHE_DIR="$work/cache"

run() {
  local expected=$1 status=0
  shift
  "${fmt[@]}" "$@" >| out 2>| err || status=$?
  if [[ $status != "$expected" || -e calls ]]; then
    echo "dx fmt $* returned $status, expected $expected with Node blocked" >&2
    cat err >&2
    exit 1
  fi
  [[ ! -s out || ${1-} == - ]] || exit 1
}

bad='bad input.dx'
invalid() {
  printf %s "$1" >| "$bad"
  run 1 "$bad"
  printf '%s:%s\n' "$bad" "$2" | cmp - err
  printf %s "$1" | cmp - "$bad"
  run 1 --check "$bad"
  printf '%s:%s\n' "$bad" "$2" | cmp - err
  printf %s "$1" | cmp - "$bad"
}
invalid $'  (fn f [] i32/T 1\n(fn g [] i32/T 2)' "1:3: unclosed '('"
invalid $'; comment )\r\n\r\n  ("🙂" [x})' "3:10: expected ']', found '}'"
invalid '  ]' "1:3: unexpected ']'"
invalid '(()))' "1:5: unexpected ')'"
invalid $'  (fn f [] text/T\r  "oops)' '2:3: unterminated string'
invalid '🙂]' "1:2: unexpected ']'"
invalid ']' "1:1: unexpected ']'"
error="$bad:1:1: unexpected ']'"

before=$'(f\nx)'
after=$'(f\n  x)'
for input in "$before" "$after" ''; do
  printf %s "$input" | run 0 -
  [[ ! -s err ]] || exit 1
  if [[ $input == "$before" ]]; then
    printf %s "$after" | cmp - out
    printf %s "$input" | run 1 --check -
    printf '<stdin>\n' | cmp - err
  else
    printf %s "$input" | cmp - out
    printf %s "$input" | run 0 --check -
    [[ ! -s err ]] || exit 1
  fi
done
printf ']' | run 1 -
[[ ! -s out ]] || exit 1
printf "%s\n" "<stdin>:1:1: unexpected ']'" | cmp - err

markdown=$'📄\r\n~~~lisp\r\n(f\r\nx)\r\n~~~\n~~~dx\n(g\nx)\n~~~\n~~~js\n(h\nx)\n~~~'
printf %s "$markdown" > guide.MD
run 1 --check guide.MD "$bad"
printf '%s\n' guide.MD "$error" | cmp - err
run 1 --check "$bad" guide.MD
printf '%s\n' "$error" guide.MD | cmp - err
run 1 guide.MD "$bad"
printf %s "$markdown" | cmp - guide.MD
run 0 guide.MD
printf '📄\r\n~~~lisp\r\n(f\r\n  x)\r\n~~~\n~~~dx\n(g\n  x)\n~~~\n~~~js\n(h\nx)\n~~~' | cmp - guide.MD

# Expand nested bindings without changing similar text inside a comment or string.
prefix=$'(fn demo [] i32/T\r\n  ; (let/* [(old 0)] old)\r\n'
compact=$prefix$'  (let/* [(s "(let/* [(x 1)] x)") (y (let/* [(x 2)] x))] y))\r\n'
expanded=$prefix$'  (let/* [\r\n    (s "(let/* [(x 1)] x)")\r\n    (y (let/* [\r\n      (x 2)]\r\n      x))]\r\n    y))\r\n'
printf %s "$compact" >code.dx
run 1 --check code.dx
printf 'code.dx\n' | cmp - err
printf %s "$compact" | cmp - code.dx
run 0 code.dx
[[ ! -s err ]] || exit 1
printf %s "$expanded" | cmp - code.dx
run 0 --check code.dx
[[ ! -s err ]] || exit 1

malformed=$'#!/usr/bin/env dx\r\n(let/* [(x 1)] 🙂]'
diagnostic="code.dx:2:17: expected ')', found ']'"
printf %s "$malformed" >|code.dx
run 1 code.dx
printf '%s\n' "$diagnostic" | cmp - err
printf %s "$malformed" | cmp - code.dx
run 1 --check code.dx
printf '%s\n' "$diagnostic" | cmp - err
printf %s "$malformed" | cmp - code.dx

# A malformed middle file must leave both neighbors untouched.
guide=$'  Keep prose.\r\n```dx\r\n(a\r\nb\r\n```\r\n```js\r\n(a\r\nb\r\n```\r\n'
printf %s "$guide" >example.md
printf %s "$compact" >'second file.dx'
paths=(example.md code.dx 'second file.dx')
for mode in write check; do
  if [[ $mode == write ]]; then
    run 1 "${paths[@]}"
    printf '%s\n' "$diagnostic" | cmp - err
  else
    run 1 --check "${paths[@]}"
    printf '%s\n' example.md "$diagnostic" 'second file.dx' | cmp - err
  fi
  printf %s "$guide" | cmp - example.md
  printf %s "$malformed" | cmp - code.dx
  printf %s "$compact" | cmp - 'second file.dx'
done
printf %s "$expanded" >|code.dx
run 0 "${paths[@]}"
[[ ! -s err ]] || exit 1
printf '  Keep prose.\r\n```dx\r\n(a\r\n  b\r\n```\r\n```js\r\n(a\r\nb\r\n```\r\n' | cmp - example.md
printf %s "$expanded" | cmp - code.dx
printf %s "$expanded" | cmp - 'second file.dx'
run 0 --check "${paths[@]}"
[[ ! -s err ]] || exit 1

# Split a surrogate pair across the first 32768 UTF-16 units.
padded=$(printf '%32767s' '' | tr ' ' x)🙂
[[ $(printf %s "$padded" | wc -c) -eq 32771 ]] || exit 1
printf '%s\r\n~~~dx\r\n(test "%s"\r\ntrue)\r\n~~~\r\n' "$padded" "$padded" > notes.MD
printf '(a)' > clean.dx
printf ' \t' > blank.dx
run 0 clean.dx blank.dx notes.MD
printf '(a)' | cmp - clean.dx
[[ ! -s blank.dx ]] || exit 1
printf '%s\r\n~~~dx\r\n(test "%s"\r\n  true)\r\n~~~\r\n' "$padded" "$padded" | cmp - notes.MD
run 0 --check clean.dx blank.dx notes.MD

printf %s "$before" > valid.dx
usage() {
  run 2 "$@"
  grep -Eq 'dx fmt .*FILE\.\.\.' err
  printf %s "$before" | cmp - valid.dx
}
usage
usage --check
usage valid.dx --check
usage valid.dx --unknown
usage - valid.dx
usage valid.dx -
usage --check valid.dx "$bad" --unknown
usage --check valid.dx "$bad" -

for mode in write check; do
  if [[ $mode == check ]]; then
    run 1 --check missing.dx "$bad" valid.dx
    printf '%s\n' "$error" valid.dx >| expected
  else
    run 1 missing.dx "$bad" valid.dx
    printf '%s\n' "$error" >| expected
  fi
  head -1 err | grep -Eq '^missing\.dx: .*ENOENT'
  tail -n +2 err | cmp - expected
  printf %s "$before" | cmp - valid.dx
done

if [[ $OSTYPE == linux* ]]; then
  nested=$'(f'
  for ((i = 0; i < 600; i++)); do nested+=$'\n(g'; done
  for ((i = 0; i <= 600; i++)); do nested+=')'; done
  printf %s "$nested" >nested.dx
  # Bound destination writes even on runners without private mounts.
  # Let Wasmtime stage complete revisions and keep the limit when it writes a directory directly.
  export FORMAT_ENGINE FORMAT_LIMIT
  FORMAT_ENGINE=$(type -P wasmtime)
  FORMAT_LIMIT=$(ulimit -S -f)
  cat > bin/wasmtime <<'SH'
#!/usr/bin/env bash
set -eu
if [[ " $* " != *' format-trees '* ]]; then ulimit -S -f "$FORMAT_LIMIT"; fi
exec "$FORMAT_ENGINE" "$@"
SH
  chmod +x bin/wasmtime
  mkdir limited
  cp nested.dx limited/0.dx
  chmod +x limited/0.dx
  ln limited/0.dx original-link
  (
    trap '' XFSZ
    ulimit -S -f 64
    run 1 limited
    grep -Eq '^limited/0\.dx: cannot write file \(errno [0-9]+\), restored its source$' err || { cat err >&2; exit 1; }
    [[ limited/0.dx -ef original-link && -x limited/0.dx ]] || exit 1
    cmp nested.dx original-link
    paths=(limited/0.dx)
    for count in 1 2 17; do
      while (( ${#paths[@]} < count )); do
        path=limited/${#paths[@]}.dx
        cp nested.dx "$path"
        paths+=("$path")
      done
      run 1 "${paths[@]}"
      grep -Fxq 'Cannot write limited/0.dx, restored its source' err || { cat err >&2; exit 1; }
      for path in "${paths[@]}"; do cmp nested.dx "$path"; done
    done
  )
fi

# Fill a private filesystem when possible to check actual allocation failures too.
if [[ $OSTYPE == linux* ]] && unshare -rm true 2>/dev/null; then
  # Seventeen paths select file staging and two select the in-memory batch without a native host.
  for count in 1 2 17; do
    # shellcheck disable=SC2016
    unshare -rm bash -euc '
      count=$1
      shift
      mkdir full
      mount -t tmpfs -o size=256k tmpfs full
      paths=()
      for ((i = 0; i < count; i++)); do
        cp nested.dx "full/$i.dx"
        paths+=("full/$i.dx")
      done
      cat /dev/zero >full/fill 2>/dev/null || :
      status=0
      "$@" "${paths[@]}" 2>err || status=$?
      [[ $status == 1 ]] || { echo "Expected a failed write for $count files, got $status" >&2; exit 1; }
      grep -Fxq "Cannot write full/0.dx, restored its source" err || { cat err >&2; exit 1; }
      for path in "${paths[@]}"; do
        cmp nested.dx "$path" || { echo "Lost the source of $path" >&2; exit 1; }
      done
      umount full
      rmdir full
    ' bash "$count" "${fmt[@]}"
  done
fi
