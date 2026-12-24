#!/usr/bin/env bash
# Checks tool builds from empty caches and invalidation without a JavaScript host.
set -euo pipefail
if [[ $# != 2 || $1 != --compiler || ! -f $2 ]]; then
  echo 'Expected --compiler FILE.wasm' >&2
  exit 2
fi
[[ $(uname -sm) == 'Linux x86_64' ]] || exit 0
type -P wasm-tools sha256sum >/dev/null || exit 0
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx search cache XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work"/{tree,lib,blocked,bin,engine,compiler,std,tools}
for dir in compiler std tools; do
  cp -R "$repo/$dir/." "$work/$dir/"
  chmod u+w "$work/$dir"
done
cp "$repo/dx" "$work/dx"
cp "$2" "$work/lib/dx.wasm"
cd -P "$work"
work=$PWD
unset DX_COMPILER
export COLD_NODE_LOG="$work/node-called"
export PATH="$work/blocked:$PATH" DX_CACHE_DIR="$work/cold search"
mkdir "$DX_CACHE_DIR"
printf '#!/bin/sh\ntouch "$COLD_NODE_LOG"\nexit 91\n' >blocked/node
chmod +x blocked/node
for path in tree/file tree/.hidden tree/_build; do printf needle >"$path"; done
input=$'(fn needle [] unit/T ())\n'
printf %s "$input" >stdin

invoke() {
  local code=$1 expected=$2 status=0
  shift 2
  "$work/dx" "$@" >out 2>err || status=$?
  if [[ $status != "$code" || -e node-called ]] || ! printf %s "$expected" | cmp - out; then
    printf 'Unexpected result (%s) for %s\n' "$status" "$*" >&2
    cat err >&2
    exit 1
  fi
}
search=(search needle -)
line() {
  invoke 0 "-:$1:$input" "${search[@]}" <stdin
}
# Both commands inherit the same open file description so cmp detects consumed input.
rejected() {
  invoke 2 '' "${search[@]}"
  grep -Fq "$1" err
  cmp stdin -
}

pipeline=compiler/pipeline.dx
tool=tools/search.dx
rm -f "$pipeline" "$tool"
cat "$repo/$pipeline" >"$pipeline"
cat "$repo/$tool" >"$tool"
touch -d @1 "$pipeline"
line 1
# Restore timestamps after a same-size change late in the compiler input list.
sed '1s/^(/)/' "$repo/$pipeline" >"$pipeline"
touch -d @1 "$pipeline"
rejected pipeline.dx <stdin
cat "$repo/$pipeline" >"$pipeline"
line 1
sed 's/start start 1 0/start start 2 0/' "$repo/$tool" >"$tool"
touch -d @1 "$tool"
line 2
printf '(' >"$tool"
touch -d @1 "$tool"
rejected search.dx <stdin
cat "$repo/$tool" >"$tool"
line 1

SUM=$(type -P sha256sum)
RUNTIME=$(type -P wasmtime)
export SUM RUNTIME
cat >bin/sha256sum <<'EOF'
#!/bin/sh
"$SUM" "$@" || exit 1
for path do
  if [ "$path" = "$FAIL_INPUT" ]; then exit 1; fi
done
EOF
cat >bin/wasmtime <<'EOF'
#!/bin/sh
case " $* " in
  *" --entry lookup.dx build ") echo 'uncached build' >&2; exit 1 ;;
esac
exec "$RUNTIME" "$@"
EOF
cat >engine/wasmtime <<'EOF'
#!/bin/sh
case " $* " in
  *" check <stdin> "|*" needle - "|*" forms (form fn needle) - ") exec "$RUNTIME" "$@" ;;
  *) echo 'unexpected compiler launch' >&2; exit 92 ;;
esac
EOF
chmod +x bin/* engine/*
# A checksum worker can print the expected bytes and still report failure.
for file in lib/dx.wasm "$tool" "$pipeline"; do
  PATH="$work/bin:$PATH" FAIL_INPUT="$work/$file" invoke 2 '' "${search[@]}" <stdin
  grep -Fq 'uncached build' err
done

# Only the tool itself may launch Wasmtime on a warm hit.
mkdir 'cold format'
DX_CACHE_DIR="$work/cold format" invoke 0 '' fmt --check - <stdin
printf '(do\n1)' >unformatted
DX_CACHE_DIR="$work/cold format" PATH="$work/engine:$PATH" invoke 1 '' fmt --check - <unformatted
printf '<stdin>\n' | cmp - err

cp lib/dx.wasm selected.wasm
chmod u+w selected.wasm
selected=(--compiler "$work/selected.wasm")
query=(select "${selected[@]}")
form='(form fn needle)'
match='(atom needle)'
invoke 0 "$input" "${query[@]}" --forms "$form" - <stdin
PATH="$work/engine:$PATH" invoke 0 "$input" "${query[@]}" --forms "$form" - <stdin
invoke 0 $'(span "-" 4 10)\n' "${query[@]}" --spans "$match" - <stdin
json='{"path":"-","line":1,"column":5,"start":4,"end":10,"text":"needle"}'
invoke 0 "$json"$'\n' "${query[@]}" --json "$match" - <stdin
invoke 0 "${input/needle/next}" "${query[@]}" --source '(replace (atom needle) next)' - <stdin
roots=(--forms '(file "file")' tree tree - tree)
files=$'"tree/file"\n"tree/file"\n"tree/file"\n'
invoke 0 "$files" select "${roots[@]}" <stdin
invoke 0 "$files" "${query[@]}" "${roots[@]}" <stdin
hit=$'tree/file:1:1: needle\n'
invoke 0 "$hit"$'-:1:5: needle\n'"$hit" "${query[@]}" "$match" tree/file - tree/file <stdin
invoke 2 "$hit" "${query[@]}" "$match" tree/file absent.dx <stdin
grep -Fq absent.dx err
invoke 1 '' "${query[@]}" '(atom absent)' tree/file - <stdin
invoke 2 '' "${query[@]}" --forms '(remove (atom needle))' - <stdin
printf '%s\n' '--forms requires a read-only query' | cmp - err

# Replacing an explicitly selected compiler must invalidate both tools.
probe=(search "${selected[@]}" needle -)
invoke 0 "-:1:$input" "${probe[@]}" <stdin
printf 'first\nneedle' >lines
PATH="$work/engine:$PATH" invoke 0 $'-:2:needle\n' "${probe[@]}" <lines
printf 'different compiler' >selected.wasm
invoke 2 '' "${query[@]}" --forms "$form" - <stdin
PATH="$work/engine:$PATH" invoke 2 '' "${probe[@]}" <lines
grep -Fq 'unexpected compiler launch' err
mkdir 'cold select'
DX_CACHE_DIR="$work/cold select" invoke 0 "$input" select --forms "$form" - <stdin
