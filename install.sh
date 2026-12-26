#!/usr/bin/env bash
# Keep the installation transaction self-contained so upgrades can run it locally.
install_dx() (
  set -euC -o pipefail
  unset CDPATH
  umask 022
  [[ ${HOME-} == /* ]] || { echo 'Expected an absolute HOME.' >&2; exit 1; }
  local system tool lock=flock native=false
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
  for tool in curl tar wasmtime "${verify[0]}" "$lock"; do
    command -v "$tool" >/dev/null || { echo "Missing required command: $tool" >&2; exit 1; }
  done
  if [[ $system == Linux && $(uname -m) == x86_64 ]] && command -v wasm-tools >/dev/null; then
    native=true
    command -v mv >/dev/null || { echo 'Missing required command: mv' >&2; exit 1; }
  elif [[ $system == Linux ]]; then
    command -v node >/dev/null &&
      node -e 'if (Number(process.versions.node.split(".")[0]) < 26) process.exit(1)' ||
      { echo 'Install Node.js 26 or later, or use wasm-tools on Linux amd64.' >&2; exit 1; }
  fi
  local base=$HOME/.local/share/dx/toolchains
  local release=https://github.com/dialect-x/dx/releases/latest/download
  local previous='' checksum hash tools
  # Bash 3.2 can unwind function locals before the exit trap runs on failure.
  # Keep cleanup paths in this subshell and discard any inherited names.
  unset work stage link bin
  bin=$HOME/.local/bin/dx
  stage='' link=''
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
  local sessions=false installed=false
  if $native && [[ -n ${WASMTIME_C_API-} ]]; then sessions=true; fi
  if [[ -n $previous && -x ${previous%/*}/dx-tools/lib/build-host ]]; then installed=true; fi
  if [[ -n $previous && -x $previous && $(cat "${previous%/*}/archive.sha256") == "$hash" ]] &&
    { ! $sessions || $installed || [[ ! -f ${previous%/*}/dx-tools/tools/compile-host.sh ]]; }; then
    echo "dX is up to date at $bin"
    exit 0
  fi
  if $installed && ! $sessions; then
    echo 'Upgrading native sessions requires wasm-tools and WASMTIME_C_API.' >&2
    exit 1
  fi
  fetch_dx "$release/dx-tools.tar.gz" "$work/dx-tools.tar.gz"
  # Older Bash can continue after a failed subshell even with errexit enabled.
  (cd "$work" && "${verify[@]}" <<<"$checksum") || exit 1
  stage=$(mktemp -d "$base/release.XXXXXXXXXX")
  tar --no-same-owner -xzf "$work/dx-tools.tar.gz" -C "$stage"
  tools=$stage/dx-tools
  [[ -x $tools/dx && -s $tools/lib/dx.wasm && -f $tools/std/array.dx ]] ||
    { echo 'Incomplete dX toolchain.' >&2; exit 1; }

  # Catch a damaged compiler before the launcher can try a different host.
  if $native; then
    wasm-tools validate --features stack-switching,custom-descriptors,custom-page-sizes,wide-arithmetic "$tools/lib/dx.wasm"
  fi
  # Older archives predate the optional session hosts.
  if $sessions && { $installed || [[ -f $tools/tools/compile-host.sh ]]; }; then
    bash "$tools/tools/build-host.sh" </dev/null
    bash "$tools/tools/test-host.sh" --install </dev/null
    [[ -x $tools/lib/build-host && -x $tools/lib/test-host ]] ||
      { echo 'Missing native session executable.' >&2; exit 1; }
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
exec "$root/dx-tools/dx" "$@"
LAUNCH
  chmod 755 "$stage/launch"
  "$stage/launch" help std/array/map >/dev/null
  (
    unset DX_COMPILER
    cd -P -- "$work" || exit 1
    printf '%s\n' '(import std/array)' '(fn main [] unit/T ())' > smoke.dx || exit 1
    export DX_CACHE_DIR="$PWD/cache"
    "$stage/launch" run smoke.dx ||
      { echo 'The installed dX launcher failed to run the smoke program.' >&2; exit 1; }
    if [[ -x $tools/lib/build-host ]]; then
      [[ $("$stage/launch" check --stdio smoke.dx <<<check) == '{"ok":true}' ]] &&
        [[ $("$stage/launch" build --stdio smoke.dx -o smoke.wasm <<<build) == '{"ok":true}' ]] ||
        { echo 'Native session check failed.' >&2; exit 1; }
      if [[ ! -f $tools/tools/eval.mjs ]]; then
        [[ $("$stage/launch" eval <<<'"ready"') == '"ready" : text/T' ]] ||
          { echo 'Native evaluation check failed.' >&2; exit 1; }
      fi
      printf '%s\n' '(test "smoke" true)' > smoke.test.dx || exit 1
      "$stage/launch" test smoke.test.dx >/dev/null || exit 1
    fi
  ) || exit 1
  link=$(mktemp -d "${bin%/*}/.dx.XXXXXXXXXX")
  ln -s -- "$stage/launch" "$link/dx"
  if [[ -n $previous ]]; then
    [[ $(readlink -- "$bin") == "$previous" ]] || exit 1
    if $native; then
      # The temporary link lives beside the destination on the same filesystem.
      mv -fT -- "$link/dx" "$bin"
    elif [[ $system == Darwin ]]; then
      perl -e 'rename $ARGV[0], $ARGV[1] or die "Cannot replace dX launcher: $!\n"' -- "$link/dx" "$bin"
    else
      node -e 'require("node:fs").renameSync(...process.argv.slice(1))' -- "$link/dx" "$bin"
    fi
  else
    ln -s -- "$stage/launch" "$bin"
  fi
  stage=''
  echo "Installed dX at $bin"
)
install_dx
