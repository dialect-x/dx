#!/usr/bin/env bash
# Keep the installation transaction self-contained so upgrades can run it locally.
install_dx() (
  set -euC -o pipefail
  umask 022
  [[ ${HOME-} == /* ]] || { echo 'Expected an absolute HOME.' >&2; exit 1; }
  local system tool lock=flock
  local -a verify
  system=$(uname -s)
  case $system in
    Linux) verify=(sha256sum --check --strict -) ;;
    Darwin)
      [[ $(uname -m) == arm64 ]] || { echo 'Expected Apple Silicon on macOS.' >&2; exit 1; }
      lock=perl
      verify=(shasum -a 256 -c -) ;;
    *) echo 'Expected Linux or Apple Silicon macOS.' >&2; exit 1 ;;
  esac
  for tool in curl tar node wasmtime "${verify[0]}" "$lock"; do
    command -v "$tool" >/dev/null || { echo "Missing required command: $tool" >&2; exit 1; }
  done
  node -e 'if (Number(process.versions.node.split(".")[0]) < 26) process.exit(1)' ||
    { echo 'Install Node.js 26 or later first.' >&2; exit 1; }
  local base=$HOME/.local/share/dx/toolchains bin=$HOME/.local/bin/dx
  local release=https://github.com/dialect-x/dx/releases/latest/download
  local work stage='' link='' previous='' checksum hash tools
  mkdir -p -- "$base" "${bin%/*}"
  exec 9< "$base"
  if [[ $system == Darwin ]]; then
    # The lock stays with the open directory descriptor in this shell.
    perl -MFcntl=:flock -e 'open my $dir, "<&=9" or die $!; flock $dir, LOCK_EX or die $!'
  else
    flock -x 9
  fi
  if [[ -L $bin ]]; then
    previous=$(readlink -- "$bin")
    [[ $previous == "$base"/release.??????????/launch && -f ${previous%/*}/archive.sha256 ]] ||
      { echo "Refusing to replace unrelated link $bin" >&2; exit 1; }
  elif [[ -e $bin ]]; then
    echo "Refusing to overwrite $bin" >&2
    exit 1
  fi
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"; if [[ -n $stage && ! $bin -ef $stage/launch ]]; then rm -rf -- "$stage"; fi; if [[ -n $link ]]; then rm -rf -- "$link"; fi' EXIT
  fetch_dx() {
    curl -q --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --retry 2 "$1" -o "$2"
  }
  fetch_dx "$release/dx-tools.tar.gz.sha256" "$work/checksum"
  checksum=$(cat "$work/checksum")
  local pattern='^([0-9a-f]{64})  dx-tools[.]tar[.]gz$'
  [[ $checksum =~ $pattern ]] || { echo 'Invalid release checksum.' >&2; exit 1; }
  hash=${BASH_REMATCH[1]}
  if [[ -n $previous && -x $previous && $(cat "${previous%/*}/archive.sha256") == "$hash" ]]; then
    echo "dX is up to date at $bin"
    exit 0
  fi
  fetch_dx "$release/dx-tools.tar.gz" "$work/dx-tools.tar.gz"
  (cd "$work" && printf '%s\n' "$checksum" | "${verify[@]}")
  stage=$(mktemp -d "$base/release.XXXXXXXXXX")
  tar --no-same-owner -xzf "$work/dx-tools.tar.gz" -C "$stage"
  tools=$stage/dx-tools
  [[ -x $tools/dx && -s $tools/lib/dx.wasm && -f $tools/std/array.dx ]] ||
    { echo 'Incomplete dX toolchain.' >&2; exit 1; }

  # The first public release predates offline help and Apple Silicon support.
  # Remove this block after a milestone ships both changes.
  if [[ $hash == 2280a7090bb15e8502ea1f54f693a35225d99e8131264542937900a204180fa6 ]]; then
    local source=https://raw.githubusercontent.com/dialect-x/dx/f827c97defa8c3f3f979e974366b0b3110c321e1351af98d98626bba54b5f06f/tools
    fetch_dx "$source/help.mjs" "$tools/tools/help.mjs"
    fetch_dx "$source/documentation.mjs" "$tools/tools/documentation.mjs"
    (cd "$tools/tools" && "${verify[@]}" <<'SUM'
10e312bb96badea407a47f111a4856903827858f368616b6624aa0646115da8a  help.mjs
67ffe36d04ba09ca0db972ab991632aee15db13e3bd5f2da3529186a360a8e47  documentation.mjs
SUM
    )
    if [[ $system == Darwin ]]; then
      # Only this pinned launcher predates Apple Silicon and Bash 3.2 support.
      perl -pi -e 's/stack-switching=y,//' "$tools/tools/standalone.mjs" "$tools/dx"
      perl -pi -e 's/^set -eu$/set -e/; s/mapfile -t fields/fields=(); while IFS= read -r field; do fields+=("\$field"); done/' "$tools/dx"
    fi
    touch "$stage/legacy-help"
    { declare -f install_dx; echo install_dx; } > "$tools/install.sh"
  fi
  printf '%s\n' "$hash" > "$stage/archive.sha256"
  [[ -f $tools/install.sh ]] || { echo 'Missing dX updater.' >&2; exit 1; }
  cat > "$stage/launch" <<'LAUNCH'
#!/usr/bin/env bash
set -eu -o pipefail
root=$(dirname -- "$(readlink -f -- "$0")")
if [[ ${1-} == upgrade ]]; then
  if [[ $# == 1 ]]; then exec bash "$root/dx-tools/install.sh"; fi
  if [[ $# == 2 && ( $2 == -h || $2 == --help ) ]]; then set -- help upgrade
  else echo 'Usage: dx upgrade' >&2; exit 2; fi
fi
if [[ -f $root/legacy-help && ( ${1-} == help || ( $# == 1 && ( $1 == --help || $1 == -h ) ) ) ]]; then
  shift
  "$root/dx-tools/dx" --help 2>&1 | node "$root/dx-tools/tools/help.mjs" "$@"
  exit
fi
exec "$root/dx-tools/dx" "$@"
LAUNCH
  chmod 755 "$stage/launch"
  "$stage/launch" help std/array/map >/dev/null
  (
    unset DX_COMPILER DX_MOONBIT
    cd "$work"
    printf '%s\n' '(import std/array)' '(fn main [] unit/T ())' > smoke.dx
    DX_CACHE_DIR="$PWD/cache" "$stage/launch" run smoke.dx
  )
  link=$(mktemp -d "${bin%/*}/.dx.XXXXXXXXXX")
  ln -s -- "$stage/launch" "$link/dx"
  if [[ -n $previous ]]; then
    [[ $(readlink -- "$bin") == "$previous" ]] || exit 1
    node -e 'require("node:fs").renameSync(...process.argv.slice(1))' -- "$link/dx" "$bin"
  else
    ln -s -- "$stage/launch" "$bin"
  fi
  stage=''
  echo "Installed dX at $bin"
)
install_dx
