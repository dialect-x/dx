#!/usr/bin/env bash
# Generate a temporary runner for one conforming service file and execute it.
set -euo pipefail
repo=$1
mode=$2
file=$3
shift 3

[[ -f $file && $file == *.dx ]] || { echo "dx $mode: expected a .dx service file" >&2; exit 1; }
file=$(cd -P -- "$(dirname -- "$file")" && printf '%s/%s\n' "$PWD" "$(basename -- "$file")")
dir=${file%/*}
module=${file##*/}
module=${module%.dx}
host=$repo/tools/service
mkdir -p -- "$repo/_build"
work=$(mktemp -d "$repo/_build/dx-service-XXXXXX")
trap 'rm -rf -- "$work"' EXIT

repo_rel() {
  local path=$1
  if [[ $path == "$repo" ]]; then printf '.\n'
  elif [[ $path == "$repo"/* ]]; then printf '%s\n' "${path#"$repo"/}"
  else
    echo "dx $mode: path is outside the checkout" >&2
    exit 1
  fi
}

relpath() {
  local from_rel to_rel prefix= part
  local -a parts
  from_rel=$(repo_rel "$1")
  to_rel=$(repo_rel "$2")
  IFS=/ read -r -a parts <<< "$from_rel"
  for part in "${parts[@]}"; do prefix+=../; done
  if [[ $to_rel == . ]]; then printf '%s\n' "${prefix%/}"
  else printf '%s%s\n' "$prefix" "$to_rel"
  fi
}

# Keep generated path dependencies inside the checkout.
copy_project() {
  local src=$1 dest=$2 path rel target
  mkdir -- "$dest" || exit 1
  while IFS= read -r -d '' path; do
    rel=${path#"$src"/}
    case $rel in
      _build|_build/*|.git|.git/*) continue ;;
    esac
    if [[ -L $path ]]; then
      echo "dx $mode: unexpected link in $rel" >&2
      exit 1
    fi
    target=$dest/$rel
    if [[ -d $path ]]; then
      mkdir -p -- "$target" || exit 1
    elif [[ -f $path ]]; then
      mkdir -p -- "$(dirname -- "$target")" || exit 1
      cp -- "$path" "$target" || exit 1
    else
      echo "dx $mode: unsupported file $rel" >&2
      exit 1
    fi
  done < <(find "$src" -mindepth 1 -print0)
}

host_rel=$(relpath "$work" "$host")

import=service
pin='(depend protocol
    (git "https://github.com/dialect-x/pkg.git" "ebcf6590bedbf94057cd72c8a19cb6b827c3060aac28a40446a267930a15e555" "incubator/protocol/service"))'
if [[ -f $dir/lib.dx && ! -L $dir/lib.dx ]]; then
  if [[ $dir == "$repo" || $dir == "$repo"/* ]]; then
    dir_rel=$(relpath "$work" "$dir")
  else
    copy_project "$dir" "$work/app"
    dir_rel=app
  fi
  cat > "$work/lib.dx" <<EOF
(library "dx-service-run"
  (depend host (path "$host_rel"))
  (depend app (path "$dir_rel"))
  $pin)
EOF
  import="app/$module"
else
  cp -- "$file" "$work/$module.dx"
  cat > "$work/lib.dx" <<EOF
(library "dx-service-run"
  (depend host (path "$host_rel"))
  $pin
  (expose $module))
EOF
  import=$module
fi

case $mode in
  cli) host_fn=cli/launch ;;
  jsonrpc) host_fn=jsonrpc/launch ;;
  mcp) host_fn=mcp/stdio ;;
  rest) host_fn=rest/launch ;;
  *) echo "dx $mode: unknown service command" >&2; exit 2 ;;
esac

cat > "$work/main.dx" <<EOF
(import $import :as service)
(import host/cli)
(import host/jsonrpc)
(import host/mcp)
(import host/rest)

(fn main [] unit/T
  ($host_fn (service/catalog) service/handle))
EOF

"$repo/dx" fetch --workspace "$repo" "$work" >/dev/null
grants=(--workspace "$repo")
if [[ $mode == rest || $mode == jsonrpc ]]; then
  port=
  prev=
  for arg in "$@"; do
    if [[ $prev == --port ]]; then port=$arg; fi
    prev=$arg
  done
  if [[ $mode == rest || -n $port ]]; then
    [[ -n $port ]] || { echo "dx $mode requires --port PORT" >&2; exit 2; }
    grants+=(--allow-listen "127.0.0.1:$port")
  fi
fi
"$repo/dx" run "${grants[@]}" "$work/main.dx" "$@"
