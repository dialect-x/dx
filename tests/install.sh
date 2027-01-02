#!/usr/bin/env bash
set -EeuC -o pipefail
unset CDPATH
trap 'echo "Managed installer check failed at ${BASH_SOURCE[0]}:$LINENO (status $?)." >&2' ERR
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
previous=
if [[ ${1-} == --previous ]]; then
  previous=$2
  [[ $previous == /* ]] || previous=$PWD/$previous
  shift 2
fi
export RELEASE=$(cd -- "$1" && pwd)
project_mode=${2-}
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
unset WASMTIME_C_API
source "$repo/tools/scratch.sh"
scratch=$(scratch_directory install-test)
trap 'rm -rf -- "$scratch"' EXIT
# Keep the managed home and scratch directories behind a link even on hosts with a physical TMPDIR.
mkdir "$scratch/physical"
ln -s physical "$scratch/linked"
work=$scratch/linked
export TMPDIR=$work
export HOME="$work/home with spaces" DX_CACHE_DIR="$work/cache"
unset DX_COMPILER
mkdir -p "$HOME/.local/bin" "$work/bin"
export PATH="$HOME/.local/bin:$work/bin:$PATH"
cd "$work"
# Bash 3.2 needs explicit exits on failed double-bracket assertions.
cat > bin/curl <<'FAKE'
#!/usr/bin/env bash
set -eu
while [[ $1 != https://* ]]; do shift; done
[[ $1 == https://github.com/dialect-x/dx/releases/"${DX_TEST_ROUTE-latest/download}"/* && $2 == -o ]] || exit 1
if [[ -n ${DX_TEST_TMPDIR-} && ! ${3%/*}/.. -ef $DX_TEST_TMPDIR ]]; then
  echo 'Expected the installer to download into a private directory under TMPDIR.' >&2
  exit 1
fi
printf '%s\n' "${1##*/}" >> "$HOME/downloads"
case ${FAULT-}:${1##*/} in
  invalid:*.sha256) printf 'not a digest\n' > "$3" ;;
  extra:*.sha256) cat "$RELEASE/${1##*/}" - > "$3" <<<'' ;;
  mismatch:*.sha256) printf '%064d  dx-tools.tar.gz\n' 0 > "$3" ;;
  offline:*) exit 22 ;;
  *) cp -- "$RELEASE/${1##*/}" "$3" ;;
esac
FAKE
chmod +x bin/curl
if [[ $OSTYPE == darwin* || $OSTYPE == linux* ]]; then
  : > "$HOME/node.log"
  cat >bin/node <<'BLOCK'
#!/bin/sh
echo "Unexpected invocation: $0 ${1-}" >> "$HOME/node.log"
exit 45
BLOCK
  chmod +x bin/node
  ln -s node bin/npm
  ln -s node bin/npx
fi
# Exercise the portable Linux branch without the optional validator or an architecture-specific host.
if [[ $OSTYPE == linux* && $BASH_VERSINFO -ge 5 ]]; then
  (
    source "$repo/tests/release-loop.sh"
    helpers=$work/bin
    work=$work/portable-linux
    mkdir -p "$work/path" "$work/home"
    for tool in env sh bash readlink mkdir rmdir timeout chmod mv cp cmp tar gzip sha256sum stat od head tail perl mktemp date \
        rm cat touch diff ln link find dirname basename wasmtime uname wc tr xargs sed cut awk sort sleep grep mkfifo flock realpath; do
      ln -s "$(type -P "$tool")" "$work/path/$tool"
    done
    export HOME=$work/home HOSTTYPE=portable DX_CACHE_DIR="$work/compiler cache"
    export PATH="$helpers:$work/path"
    cd "$work"
    if type -P wasm-tools >/dev/null; then exit 1; fi
    bash "$repo/install.sh" > installed.out 2> path.err
    grep -Fxq '  export PATH="$HOME/.local/bin:$PATH"' path.err
    grep -Fq 'dx upgrade' installed.out
    [[ ! -e $HOME/.profile && ! -e $HOME/.bashrc && ! -e $HOME/.zshrc ]] || exit 1
    export PATH="$HOME/.local/bin:$PATH"
    [[ $(command -v dx) == "$HOME/.local/bin/dx" ]] || exit 1
    check_portable_example
    cd "$work/portable example"
    compiler=$(readlink "$HOME/.local/bin/dx")
    compiler=${compiler%/*}/dx-tools/lib/dx.wasm
    expect 4 dx run --compiler "$compiler" shipment.dx
    expect '{"ok":true}' dx check --stdio shipment.dx <<<check
    expect '{"ok":true}' dx build --compiler "$compiler" --stdio shipment.dx -o session.wasm <<<build
    cmp shipment.wasm session.wasm
    [[ ! -s $HOME/node.log ]] || exit 1
  )
fi
# Exercise the macOS prerequisite message without a download or a runtime.
(
  mkdir missing
  for tool in bash cmp perl shasum tar curl; do
    ln -s "$(type -P "$tool")" "missing/$tool"
  done
  printf '%s\n' '#!/bin/sh' 'case $1 in -s) echo Darwin ;; -m) echo arm64 ;; esac' > missing/uname
  chmod +x missing/uname
  if PATH="$PWD/missing" bash "$repo/install.sh" --tools system >missing.out 2>missing.err; then exit 1; fi
  [[ ! -s missing.out ]] || exit 1
  grep -Fxq 'Missing required command: wasmtime' missing.err
  grep -Fq 'brew install wasmtime' missing.err
)
bin=$HOME/.local/bin/dx
echo existing > "$bin"
if bash < "$repo/install.sh" 2>conflict.err; then exit 1; fi
grep -Fq 'type -a dx' conflict.err
grep -Fq 'deno x' conflict.err
grep -Fq 'deno x --install-alias=denox' conflict.err
[[ $(cat "$bin") == existing ]] || exit 1
rm "$bin"
ln -s /missing "$bin"
if bash < "$repo/install.sh" 2>link-conflict.err; then exit 1; fi
grep -Fq 'Refusing to replace unrelated link' link-conflict.err
grep -Fq 'type -a dx' link-conflict.err
[[ $(readlink "$bin") == /missing ]] || exit 1
rm "$bin"
pack_fixture() (
  cd "$1"
  tar -czf dx-tools.tar.gz dx-tools
  if [[ $(uname -s) == Darwin ]]; then
    shasum -a 256 dx-tools.tar.gz > dx-tools.tar.gz.sha256
  else
    sha256sum dx-tools.tar.gz > dx-tools.tar.gz.sha256
  fi
)
# Give only the named release fixtures a version between milestones.
package_version=$(cat "$repo/tools/version.txt")
# Use the installed seed's own updater to switch to the exact archive under test.
check_seed_upgrade() (
  local seed compiler digest current next status=0
  read -r seed compiler < "$repo/tools/seed.txt"
  digest=$(awk -v tag="$seed" -v pin="$compiler" '$1 == tag && $5 == pin {print $3}' "$repo/releases/downloads.txt")
  [[ $digest =~ ^[0-9a-f]{64}$ ]] || { echo "Missing archive digest for $seed" >&2; exit 1; }
  export HOME="$work/seed upgrade" DX_CACHE_DIR="$work/upgrade cache"
  bin=$HOME/.local/bin/dx
  export PATH="$HOME/.local/bin:$PATH"
  mkdir "$HOME"
  cd "$HOME"
  source "$repo/tests/release-loop.sh"
  bash "$repo/install.sh" --release "$seed" --sha256 "$digest" --archive "$previous"
  [[ $(command -v dx) == "$bin" && ! -e downloads ]] || exit 1
  current=$(readlink "$bin")
  expect "dX $seed sha256:$compiler" dx --version
  run_projects() (
    work=$HOME/$1
    mkdir "$work"
    check_archive_example "${2%/*}/dx-tools/lib/dx.wasm"
    check_script_example
  )
  run_projects before "$current"
  work=$HOME/before prepare_rename_upgrade
  work=$HOME/before prepare_package_review
  work=$HOME/before prepare_interval_client
  work=$HOME/before prepare_interval_provider
  work=$HOME/before prepare_interface_review
  work=$HOME/before prepare_record_review
  work=$HOME/before prepare_shipping_client
  work=$HOME/before prepare_market_review
  work=$HOME/before prepare_shared_source
  bash "$repo/tests/deployment.sh" prepare "$HOME/before/deployment"
  # Keep the source path and cache fixed while the managed compiler changes.
  work=$HOME/before release_example "$repo/docs/guide/method-effects.md" dx > order.dx
  dx check order.dx
  dx upgrade --check > comparison || status=$?
  [[ $status == 3 && $(readlink "$bin") == "$current" ]] || exit 1
  dx upgrade
  next=$(readlink "$bin")
  [[ $next != "$current" && -x $current ]] || exit 1
  cmp "$RELEASE/dx.wasm" "${next%/*}/dx-tools/lib/dx.wasm"
  dx upgrade --check > upgrade-check
  dx update --check | cmp - upgrade-check
  [[ $(readlink "$bin") == "$next" ]] || exit 1
  dx check order.dx
  run_projects after "$next"
  work=$HOME/after check_filter_examples
  work=$HOME/after check_service_example
  work=$HOME/before check_rename_upgrade
  work=$HOME/after check_greet_example
  work=$HOME/after check_dusk_example
  work=$HOME/after WASMTIME_C_API=$sdk check_extension_example "${1-}"
  work=$HOME/before check_interval_provider
  work=$HOME/before check_interface_review
  work=$HOME/before check_record_review
  work=$HOME/before check_shipping_client
  work=$HOME/before check_market_review
  work=$HOME/before check_shared_source "${1-}"
  bash "$repo/tests/commands/component-contract.sh" "$bin" --installed "$HOME/before/outside.wasm"
  work=$HOME/before check_package_transfer
  bash "$repo/tests/deployment.sh" transfer "$HOME/before/deployment"
  expect "dX $seed sha256:$compiler" "$current" --version
  [[ ! -s node.log ]] || exit 1
  echo "Verified examples and offline package transfer across an upgrade from $seed to $package_version"
)
if [[ -n $previous ]]; then check_seed_upgrade "${2-}"; fi
named=$RELEASE
version=$package_version
if [[ $package_version == unreleased ]]; then
  version=v1.2.4
  if DX_TEST_ROUTE="download/$version" bash "$repo/install.sh" --release "$version" 2> unreleased.log; then exit 1; fi
  grep -Fxq "Expected dX $version in the selected archive." unreleased.log
  [[ ! -e $bin && ! -L $bin ]] || exit 1
  named=$work/named
  mkdir "$named"
  tar -xzf "$RELEASE/dx-tools.tar.gz" -C "$named"
  printf '%s\n' "$version" >| "$named/dx-tools/tools/version.txt"
  cp "$RELEASE/dx.wasm" "$RELEASE/dx.wasm.sha256" "$named/"
  pack_fixture "$named"
fi
# Exercise a named release in its own home before testing the default installer.
check_selected_release() (
  export HOME="$work/selected release" RELEASE=$named
  export PATH="$HOME/.local/bin:$PATH"
  bin=$HOME/.local/bin/dx
  mkdir "$HOME"
  read -r archive file < "$RELEASE/dx-tools.tar.gz.sha256"
  [[ $file == dx-tools.tar.gz ]] || exit 1
  install_version() {
    DX_TEST_ROUTE="download/$version" bash -s -- --release "$version" "$@" < "$repo/install.sh"
  }
  invalid_option() {
    local status=0
    bash -O nocasematch "$repo/install.sh" "$@" >| usage.log 2>&1 || status=$?
    [[ $status == 2 && ! -e $HOME/downloads ]] || exit 1
    grep -Fq 'Usage: bash install.sh' usage.log
  }
  bash "$repo/install.sh" --help | grep -F -- '--release'
  invalid_option --save
  invalid_option --save --installed
  invalid_option --installed
  invalid_option --save kit.tar --installed --release "$version"
  invalid_option --save kit.tar --release "$version" --installed
  invalid_option --save out --save other
  invalid_option --save dir/
  invalid_option --save kit.tar --tools system
  invalid_option --save kit.tar --check
  invalid_option --target linux-arm64
  invalid_option --save kit.tar --target
  invalid_option --save kit.tar --target macos
  invalid_option --save kit.tar --target linux-amd64 --target linux-arm64
  invalid_option --tools
  invalid_option --tools unknown
  invalid_option --tools runtime --tools-from missing-directory
  invalid_option --tools system --tools native
  invalid_option --tools-from .
  invalid_option --tools system --tools-from .
  invalid_option --tools runtime --check
  invalid_option --prefix
  invalid_option --prefix relative
  invalid_option --prefix "$HOME" --prefix "$HOME"
  invalid_option --prefix "$HOME"$'\nbad'
  invalid_option --prefix "$HOME::other"
  invalid_option --release
  invalid_option --release latest
  invalid_option --release V1.2.3
  invalid_option --RELEASE "$version"
  invalid_option --release "$version" --sha256 "A${archive%?}"
  invalid_option --release v01.2.3
  invalid_option --release v1.2.3-rc.1
  invalid_option --release v1.2.3/../v1.2.4
  invalid_option --sha256 "$archive"
  invalid_option --release "$version" --sha256
  invalid_option --release "$version" --sha256 "${archive%?}"
  invalid_option --release "$version" --sha256 "$archive" extra
  invalid_option --archive path
  invalid_option --release "$version" --archive path
  invalid_option --release "$version" --sha256 "$archive" --archive
  invalid_option --release "$version" --sha256 "$archive" --archive ''
  invalid_option --release "$version" --sha256 "$archive" --file path
  invalid_option --release "$version" --sha256 "$archive" --archive path extra
  invalid_option --release "$version" --release "$version"
  invalid_option --check --check
  invalid_option --release "$version" --check
  invalid_option --check --release latest
  status=0
  bash "$repo/install.sh" --check > "$HOME/uninstalled.log" 2>&1 || status=$?
  [[ $status == 1 && ! -e $HOME/.local && ! -e $HOME/downloads ]] || exit 1
  grep -Fq 'No managed dX installation' "$HOME/uninstalled.log"
  if DX_TEST_ROUTE=download/v1.2.3 bash "$repo/install.sh" --release v1.2.3 2> wrong-download.log; then exit 1; fi
  grep -Fq 'Expected dX v1.2.3' wrong-download.log
  [[ ! -L $bin && -z $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -print -quit) ]] || exit 1
  : >| "$HOME/downloads"
  mkdir 'download space'
  TMPDIR='download space/' DX_TEST_TMPDIR="$PWD/download space" install_version --sha256 "$archive" > installed.out 2> installed.err
  grep -Fxq 'To update dX, run dx upgrade.' installed.out
  if grep -Fq PATH installed.out installed.err; then exit 1; fi
  rmdir 'download space'
  current=$(readlink "$bin")
  read -r selected _ < "$RELEASE/dx.wasm.sha256"
  [[ $(dx --version) == "dX $version sha256:$selected" ]] || exit 1
  [[ $(cat "$HOME/downloads") == $'dx-tools.tar.gz.sha256\ndx-tools.tar.gz' ]] || exit 1
  : >| "$HOME/downloads"
  mkdir 'other tools'
  printf '%s\n' '#!/bin/sh' 'echo ran > "$HOME/other-dx"; exit 88' > 'other tools/dx'
  chmod +x 'other tools/dx'
  PATH="$PWD/other tools:$PATH" "$bin" doctor > doctor.out 2> doctor.err
  grep -Fxq "Launcher    $bin (managed)" doctor.out
  grep -Fq 'Another dx comes first on PATH' doctor.err
  grep -Fq '"$HOME/.local/bin/dx"' doctor.err
  PATH="$PWD/other tools:$PATH" install_version 2> shadow.err
  grep -Fq 'Another dx comes first on PATH:' shadow.err
  grep -Fq '"$HOME/.local/bin/dx"' shadow.err
  [[ ! -e $HOME/other-dx && -x 'other tools/dx' ]] || exit 1
  [[ $(readlink "$bin") == "$current" && $(cat "$HOME/downloads") == dx-tools.tar.gz.sha256 ]] || exit 1
  # Even an up-to-date installation must match a supplied digest.
  if install_version --sha256 "$(printf '%064d' 0)" 2> pin.log; then exit 1; fi
  grep -Fq 'does not match the supplied SHA-256' pin.log
  [[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
  if DX_TEST_ROUTE=download/v1.2.3 bash "$repo/install.sh" --release v1.2.3 2> wrong-version.log; then exit 1; fi
  grep -Fq 'Expected dX v1.2.3' wrong-version.log
  [[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
  marker=${current%/*}/dx-tools/tools/version.txt
  mv "$marker" missing-version
  if install_version 2> missing-version.log; then exit 1; fi
  grep -Fq "Expected dX $version" missing-version.log
  mv missing-version "$marker"
  if FAULT=offline install_version; then exit 1; fi
  [[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
  # The managed launcher shares validation with the installer and keeps help offline.
  : >| "$HOME/downloads"
  dx upgrade --help > managed-help.out
  grep -Fq 'dx upgrade [--check | --tools {system|runtime|native} [--tools-from DIR]]' managed-help.out
  grep -Fq '[--release vX.Y.Z [--sha256 HEX [--archive FILE]]]' managed-help.out
  status=0
  dx upgrade --release latest 2> invalid-upgrade.log || status=$?
  [[ $status == 2 && ! -s $HOME/downloads ]] || exit 1
  grep -Fq 'dx upgrade [--check | --tools {system|runtime|native} [--tools-from DIR]] [--release' invalid-upgrade.log
  # Rehearse a switch to a different archive and a return to the default channel.
  mkdir alternate
  tar -xzf "$RELEASE/dx-tools.tar.gz" -C alternate
  printf '%s\n' v1.2.3 >| alternate/dx-tools/tools/version.txt
  pack_fixture alternate
  read -r expected _ < alternate/dx-tools.tar.gz.sha256
  alternate_upgrade() {
    DX_TEST_ROUTE=download/v1.2.3 RELEASE="$work/alternate" dx upgrade --release v1.2.3 "$@"
  }
  # The two releases share a compiler but differ in their tool archives.
  compare_archive() {
    local status=0 want=$1 requests=$2
    shift 2
    : >| "$HOME/downloads"
    dx upgrade --check "$@" >| check.out 2>| check.err || status=$?
    [[ $status == "$want" && $(cat "$HOME/downloads") == "$requests" ]] || exit 1
    [[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
    [[ $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -maxdepth 1 | wc -l) -eq 1 ]] || exit 1
  }
  compare_archive 0 dx-tools.tar.gz.sha256
  grep -Fxq "Installed dX archive matches latest (sha256:$archive)" check.out
  # A digest comparison needs no runtime, compiler or unpacker.
  check_minimal_upgrade() (
    mkdir check-path
    for tool in bash dirname readlink uname cat mktemp cmp cp rm curl flock sha256sum shasum perl; do
      if command -v "$tool" >/dev/null; then ln -s "$(command -v "$tool")" "check-path/$tool"; fi
    done
    PATH="$work/check-path" "$bin" upgrade --check > minimal.out
    cmp check.out minimal.out
  )
  check_minimal_upgrade
  DX_TEST_ROUTE="download/$version" compare_archive 0 dx-tools.tar.gz.sha256 --release "$version" --sha256 "$archive"
  DX_TEST_ROUTE=download/v1.2.3 RELEASE="$work/alternate" compare_archive 3 dx-tools.tar.gz.sha256 --release v1.2.3
  grep -Fxq "Installed dX archive differs from v1.2.3 (sha256:$expected)" check.out
  RELEASE="$work/alternate" compare_archive 3 dx-tools.tar.gz.sha256
  grep -Fxq "Installed dX archive differs from latest (sha256:$expected)" check.out
  DX_TEST_ROUTE=download/v1.2.3 compare_archive 1 dx-tools.tar.gz.sha256 --release v1.2.3
  grep -Fq 'Expected dX v1.2.3' check.err
  FAULT=invalid compare_archive 1 dx-tools.tar.gz.sha256
  grep -Fq 'Invalid release checksum' check.err
  FAULT=offline compare_archive 1 dx-tools.tar.gz.sha256
  DX_TEST_ROUTE="download/$version" compare_archive 1 dx-tools.tar.gz.sha256 --release "$version" --sha256 "$expected"
  grep -Fq 'does not match the supplied SHA-256' check.err
  echo >> "${current%/*}/archive.sha256"
  compare_archive 1 ''
  grep -Fq 'Invalid installed archive checksum' check.err
  printf '%s\n' "$archive" >| "${current%/*}/archive.sha256"
  : >| "$HOME/downloads"
  if alternate_upgrade --sha256 "$archive" 2> bad-digest.log; then exit 1; fi
  grep -Fq 'does not match the supplied SHA-256' bad-digest.log
  [[ $(readlink "$bin") == "$current" && $(cat "$HOME/downloads") == dx-tools.tar.gz.sha256 ]] || exit 1
  : >| "$HOME/downloads"
  alternate_upgrade --sha256 "$expected"
  changed=$(readlink "$bin")
  [[ $changed != "$current" && -x $current && $(dx --version) == "dX v1.2.3 sha256:$selected" ]] || exit 1
  [[ $(cat "$HOME/downloads") == $'dx-tools.tar.gz.sha256\ndx-tools.tar.gz' ]] || exit 1
  : >| "$HOME/downloads"
  alternate_upgrade
  [[ $(readlink "$bin") == "$changed" && $(cat "$HOME/downloads") == dx-tools.tar.gz.sha256 ]] || exit 1
  dx upgrade
  [[ $(readlink "$bin") != "$changed" && -x $changed && ! -s $HOME/node.log ]] || exit 1
  [[ $(dx --version) == "dX $version sha256:$selected" ]] || exit 1
)
check_selected_release

# Pin a separate launcher and exercise it from outside the project.
check_project_prefix() (
  local prefix="$HOME/Pat's project/.local"
  local standalone=$prefix/bin/dx
  mkdir "$HOME/prefix checks"
  cd "$HOME/prefix checks"
  local pinned=v1.2.3 hash=$other input=$work/alternate/dx-tools.tar.gz target status=0
  if [[ -n $previous ]]; then
    local pin
    read -r pinned pin < "$repo/tools/seed.txt"
    hash=$(awk -v tag="$pinned" -v pin="$pin" '$1 == tag && $5 == pin {print $3}' "$repo/releases/downloads.txt")
    input=$previous
  fi
  local -a args=(--release "$pinned" --sha256 "$hash" --archive "$input")
  "$bin" example tasks "${prefix%/.local}"
  mkdir -p "${standalone%/*}"
  echo other > "$standalone"
  if bash "$repo/install.sh" --prefix "$prefix" "${args[@]}" 2> collision; then exit 1; fi
  grep -Fxq "Refusing to overwrite $standalone" collision
  [[ $(<"$standalone") == other ]] || exit 1
  rm "$standalone"
  bash -s -- --prefix "$prefix/" "${args[@]}" < "$repo/install.sh" > project.out 2> project.err
  grep -Fxq "Installed dX at $standalone" project.out
  grep -Fq "Another dx comes first on PATH: $bin" project.err
  printf 'To update dX, run %q upgrade.\n' "$standalone" | grep -Fxq -f - project.out
  if grep -Fq 'export PATH=' project.err; then exit 1; fi
  target=$(readlink "$standalone")
  [[ $target == "$prefix"/share/dx/toolchains/release.??????????/launch ]] || exit 1
  bash "$repo/install.sh" --prefix "$prefix" "${args[@]}" > repeat.out 2> repeat.err
  grep -Fxq "dX is up to date at $standalone" repeat.out
  [[ $(readlink "$standalone") == "$target" ]] || exit 1
  mkdir 'elsewhere'
  cd 'elsewhere'
  export HOME=$PWD
  "$standalone" upgrade --check "${args[@]}" | grep -Fxq "Installed dX archive matches $pinned (sha256:$hash)"
  args=(--release "$version" --sha256 "$digest" --archive "$RELEASE/dx-tools.tar.gz")
  "$standalone" update --check "${args[@]}" > comparison || status=$?
  [[ $status == 3 && $(readlink "$standalone") == "$target" ]] || exit 1
  "$standalone" update "${args[@]}" 2> update.err
  [[ $(readlink "$standalone") != "$target" && -x $target ]] || exit 1
  bash "$repo/install.sh" --check --prefix "$prefix" "${args[@]}" > expected
  "$standalone" upgrade --check "${args[@]}" | cmp - expected
  PATH="${standalone%/*}:$PATH" "$standalone" doctor > doctor.out 2> doctor.err
  grep -Fxq "Launcher    $standalone (managed)" doctor.out
  grep -Fxq "PATH        $standalone" doctor.out
  [[ ! -s doctor.err && ! -e $HOME/.local && ! -e downloads ]] || exit 1
  [[ $(readlink "$bin") == "$current" ]] || exit 1
  (
    cd "${prefix%/.local}"
    WASMTIME_C_API="$sdk" bash "$repo/tests/project-tasks.sh" "$standalone" "$project_mode"
  )
  [[ $(readlink "$bin") == "$current" && ! -e $HOME/.local && ! -e downloads ]] || exit 1
  echo 'Verified the project launcher and its pinned archive independently of the home installation'
)

# Install from a path with spaces, switch versions offline and then resume ordinary upgrades.
check_saved_archive() (
  export HOME="$work/offline installation" FAULT=offline RELEASE=$named
  export PATH="$HOME/.local/bin:$PATH"
  bin=$HOME/.local/bin/dx
  mkdir "$HOME"
  cd "$HOME"
  read -r digest _ < "$RELEASE/dx-tools.tar.gz.sha256"
  read -r other _ < "$work/alternate/dx-tools.tar.gz.sha256"
  cp "$RELEASE/dx-tools.tar.gz" 'saved tools.tar.gz'
  bash "$repo/install.sh" --release "$version" --sha256 "$digest" --archive 'saved tools.tar.gz'
  [[ $(dx eval '(+ 20 22)') == '42 : i32/T' ]] || exit 1
  current=$(readlink "$bin")
  check_project_prefix
  dx upgrade --check --release "$version" --sha256 "$digest" --archive 'saved tools.tar.gz' |
    grep -Fxq "Installed dX archive matches $version (sha256:$digest)"
  status=0
  dx update --check --release v1.2.3 --sha256 "$other" --archive "$work/alternate/dx-tools.tar.gz" > compare || status=$?
  [[ $status == 3 && $(readlink "$bin") == "$current" && ! -e downloads ]] || exit 1
  grep -Fxq "Installed dX archive differs from v1.2.3 (sha256:$other)" compare
  dx update --release "$version" --sha256 "$digest" --archive 'saved tools.tar.gz' > repeat.out 2> repeat.err
  if grep -Eq 'PATH|To update' repeat.out repeat.err; then exit 1; fi
  [[ $(readlink "$bin") == "$current" ]] || exit 1
  reject_local() {
    if dx upgrade --release "$1" --sha256 "$2" --archive "$3" >| out 2>| err; then exit 1; fi
    [[ -s err && $(readlink "$bin") == "$current" && -x $current && ! -e downloads ]] || exit 1
  }
  reject_local "$version" "$digest" missing
  reject_local "$version" "$digest" .
  reject_local "$version" "$other" 'saved tools.tar.gz'
  reject_local v1.2.3 "$digest" 'saved tools.tar.gz'
  grep -Fq 'Expected dX v1.2.3' err
  echo changed >> 'saved tools.tar.gz'
  status=0
  dx upgrade --check --release "$version" --sha256 "$digest" --archive 'saved tools.tar.gz' >| out 2>| err || status=$?
  [[ $status == 1 && -s err && ! -e downloads ]] || exit 1
  reject_local "$version" "$digest" 'saved tools.tar.gz'
  echo 'incomplete archive' > damaged
  if [[ $(uname -s) == Darwin ]]; then bad=$(shasum -a 256 damaged)
  else bad=$(sha256sum damaged)
  fi
  reject_local "$version" "${bad%% *}" damaged
  [[ $(find .local/share/dx/toolchains -mindepth 1 -maxdepth 1 | wc -l) -eq 1 ]] || exit 1
  echo '(import std/cli) (fn main [] unit/T (cli/println "ready"))' > example.dx
  [[ $(dx run example.dx) == ready ]] || exit 1
  echo '(fn main [] unit/T 1)' >| example.dx
  if dx check example.dx >| out 2>| err; then exit 1; fi
  grep -Fq 'example.dx:' err
  # Keep the original checker reading edits while the launcher switches to a different archive.
  mkfifo responses
  {
    printf 'check\n'
    IFS= read -r -t 30 reply <&3 && [[ $reply == '{"ok":false,"diagnostic":'* ]] || exit 1
    dx upgrade --release v1.2.3 --sha256 "$other" --archive "$work/alternate/dx-tools.tar.gz" > switch.log || exit 1
    [[ $(readlink "$bin") != "$current" ]] || exit 1
    echo '(import std/cli) (fn main [] unit/T (cli/println "repaired"))' >| example.dx
    printf 'check\n'
    IFS= read -r -t 30 reply <&3 && [[ $reply == '{"ok":true}' ]] || exit 1
  } 3< responses | dx check --stdio example.dx > responses
  rm responses
  echo 'A running dX checker observed a repair across an offline upgrade'
  [[ $(readlink "$bin") != "$current" && -x $current && $(dx --version) == "dX v1.2.3 "* ]] || exit 1
  [[ $(dx run example.dx) == repaired && $("$current" run example.dx) == repaired ]] || exit 1
  [[ ! -e downloads && ! -s node.log ]] || exit 1
  unset FAULT
  dx upgrade
  [[ $(dx --version) == "dX $version "* && -s downloads && ! -s node.log ]] || exit 1
)
check_saved_archive
bash < "$repo/install.sh"
current=$(readlink "$bin")
dx help --sexp std/array/map | grep -F '(member "std/array/map"'
dx upgrade --help > upgrade-help
grep -Fq 'dx upgrade' upgrade-help
dx update --help | cmp - upgrade-help
mkdir 'agent project'
dx skill install 'agent project'
cmp "$repo/plugins/dx-language/skills/dx/SKILL.md" 'agent project/.agents/skills/dx/SKILL.md'
dx skill install --claude --global
cmp "$repo/plugins/dx-language/skills/dx/SKILL.md" "$HOME/.claude/skills/dx/SKILL.md"
dx skill install --copilot 'agent project'
dx skill install --copilot --global
cmp "$repo/plugins/dx-language/skills/dx/SKILL.md" 'agent project/.github/skills/dx/SKILL.md'
cmp "$repo/plugins/dx-language/skills/dx/SKILL.md" "$HOME/.copilot/skills/dx/SKILL.md"
dx upgrade
[[ $(readlink "$bin") == "$current" ]] || exit 1
mkdir caller
for fault in offline invalid extra mismatch; do
  if env FAULT="$fault" work="$PWD/caller" stage="$PWD/caller" link="$PWD/caller" dx upgrade; then exit 1; fi
  [[ -d caller && $(readlink "$bin") == "$current" ]] || exit 1
done
# A valid archive checksum cannot establish that the packaged compiler works.
mkdir broken
tar -xzf "$RELEASE/dx-tools.tar.gz" -C broken
printf invalid >| broken/dx-tools/lib/dx.wasm
pack_fixture broken
if RELEASE="$work/broken" dx upgrade 2> broken.log; then exit 1; fi
[[ -s broken.log && $(readlink "$bin") == "$current" ]] || exit 1
[[ $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -maxdepth 1 -type d | wc -l) -eq 1 ]] || exit 1
# The toolchain must also run the smoke program before replacing the old launcher.
mkdir rejected
mv broken/dx-tools rejected/
cp "$RELEASE/dx.wasm" rejected/dx-tools/lib/dx.wasm
mv rejected/dx-tools/dx rejected/dx-tools/original
cat > rejected/dx-tools/dx <<'FAIL'
#!/usr/bin/env bash
if [[ $1 == run && $2 == smoke.dx ]]; then
  echo 'Simulated smoke failure' >&2
  exit 1
fi
exec "${0%/*}/original" "$@"
FAIL
chmod +x rejected/dx-tools/dx
printf '%s\n' "$version" >| rejected/dx-tools/tools/version.txt
pack_fixture rejected
if RELEASE="$work/rejected" dx upgrade 2> rejected.log; then exit 1; fi
grep -Fxq 'Simulated smoke failure' rejected.log
grep -Fxq 'The installed dX launcher failed to run the smoke program.' rejected.log
[[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
[[ $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -maxdepth 1 -type d | wc -l) -eq 1 ]] || exit 1
# Keep one live checker while rejecting each named installation.
check_running_session() (
  export DX_TEST_ROUTE="download/$version"
  printf '%s\n' '(import value)' '(fn answer [] i32/T (value/read))' > active.dx
  mkfifo responses
  check_edit() {
    local reply
    printf '(export/fn read [] i32/T %s)\n' "$1" >| value.dx
    printf 'check\n'
    IFS= read -r -t 30 reply <&3 || exit 1
    [[ $reply == "$2"* && $(readlink "$bin") == "$current" && -x $current ]] ||
      { printf 'Unexpected checker reply or launcher after edit %s: %s\n' "$1" "$reply" >&2; exit 1; }
  }
  # Only checker requests go down this pipe.
  {
    check_edit 41 '{"ok":true}'
    if FAULT=offline bash "$repo/install.sh" --release "$version" > offline.out; then exit 1; fi
    check_edit xx '{"ok":false,"diagnostic":'
    if bash "$repo/install.sh" --release "$version" --sha256 "$(printf '%064d' 0)" > wrong.out 2> wrong.err; then exit 1; fi
    grep -Fq 'does not match the supplied SHA-256' wrong.err || exit 1
    check_edit 42 '{"ok":true}'
    if RELEASE="$work/rejected" bash "$repo/install.sh" --release "$version" > sample.out 2> sample.err; then exit 1; fi
    grep -Fxq 'Simulated smoke failure' sample.err || exit 1
    check_edit yy '{"ok":false,"diagnostic":'
    check_edit 43 '{"ok":true}'
  } 3< responses | dx check --stdio active.dx > responses
  rm responses active.dx value.dx
  echo 'A running dX checker observed edits across rejected installations'
)
check_running_session
dx help run >/dev/null
# Make the installed checksum stale while keeping a running process on the old tree.
echo old >| "${current%/*}/archive.sha256"
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  # Fail only the final rename, after the new smoke test has succeeded.
  export REAL_MV
  REAL_MV=$(command -v mv)
  cat > bin/mv <<'FAIL'
#!/usr/bin/env bash
if [[ $1 == -fT && $4 == "$HOME/.local/bin/dx" ]]; then
  echo 'Simulated launcher rename failure' >&2
  exit 1
fi
exec "$REAL_MV" "$@"
FAIL
  chmod +x bin/mv
  if dx upgrade 2> rename.log; then exit 1; fi
  grep -Fqx 'Simulated launcher rename failure' rename.log
  rm bin/mv
  [[ $(readlink "$bin") == "$current" && -x $current ]] || exit 1
  [[ $(find "$HOME/.local/share/dx/toolchains" -mindepth 1 -maxdepth 1 -type d | wc -l) -eq 1 ]] || exit 1
  [[ -z $(find "$HOME/.local/bin" -name '.dx.*' -print -quit) ]] || exit 1
  dx help run >/dev/null
fi
dx upgrade
updated=$(readlink "$bin")
[[ $updated != "$current" && -x $current ]] || exit 1
cmp "$RELEASE/dx.wasm" "${updated%/*}/dx-tools/lib/dx.wasm"
read -r selected _ < "$RELEASE/dx.wasm.sha256"
if [[ $package_version == unreleased ]]; then
  [[ $(dx --version) == "dX sha256:$selected" ]] || exit 1
else
  [[ $(dx --version) == "dX $package_version sha256:$selected" ]] || exit 1
fi
dx upgrade
[[ $(readlink "$bin") == "$updated" ]] || exit 1
printf '%s\n' '#!/usr/bin/env dx' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > sample.dx
chmod +x sample.dx
[[ $(./sample.dx) == 42 ]] || exit 1
[[ $(dx run sample.dx) == 42 ]] || exit 1
if [[ $OSTYPE == darwin* || ( $OSTYPE == linux* &&
    ( $HOSTTYPE == x86_64 || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 ) ) ]]; then
  # Check the managed launcher and then repeat the portable cases without the browser example modules.
  # Bash 3.2 propagates failure from a function call even when it would ignore a bare subshell.
  check_portable_install() (
    source "$repo/tests/release-loop.sh"
    if [[ -z $previous ]]; then check_greet_example; fi
    check_argument_example
    check_import_example
    check_portable_example
    work=$work/standalone
    mkdir "$work"
    cp -R "${updated%/*}/dx-tools" "$work/"
    rm -- "$work/dx-tools/host/gpu/web/"{frame,voyage}.mjs
    [[ -z $(find "$work/dx-tools" \( -name '*.js' -o -name '*.mjs' -o -name '*.cjs' \) -print -quit) ]] || exit 1
    export PATH="$work/dx-tools:$PATH"
    [[ $(command -v dx) == "$work/dx-tools/dx" ]] || exit 1
    check_package_example "$RELEASE/dx.wasm"
    check_archive_example "$work/dx-tools/lib/dx.wasm"
    check_interval_example "$RELEASE/dx.wasm"
    check_script_example
    check_factory_example
    check_mapping_example "$work/dx-tools/lib/dx.wasm"
    check_portable_example
    check_effect_example
    check_component_target "$work/dx-tools/lib/dx.wasm"
    check_git_fetch "$work/dx-tools/lib/dx.wasm"
    # Only the direct standard library path can select a loose toolchain session.
    standard=$(cd -P -- "$work/dx-tools/std" && pwd -P)
    ln -s "$standard" "$work/linked standard"
    [[ $(dx check --stdio "$standard/result.dx" <<<check) == '{"ok":true}' ]] || exit 1
    [[ $(dx check --stdio "$work/dx-tools/std/result.dx" <<<check) == '{"ok":true}' ]] || exit 1
    if dx check --stdio "$work/linked standard/result.dx" <<<check > linked.out 2> linked.err; then exit 1; fi
    [[ ! -s linked.out ]] || exit 1
    grep -Fq 'Cannot open native check session' linked.err
    cd "$work/linked standard"
    if dx build --module --stdio result.dx -o "$work/linked.wasm" <<<build > "$work/out" 2> "$work/error"; then exit 1; fi
    [[ ! -s $work/out && ! -e $work/linked.wasm ]] || exit 1
    grep -Fq 'Cannot open native build session' "$work/error"
  )
  check_portable_install
fi
if [[ $OSTYPE == darwin* ]]; then
  [[ $(dx eval --stdio <<<42) == '{"ok":true,"type":"i32/T","value":"42"}' ]] || exit 1
  printf '%s\n' '(test "answer" (= 42 42))' > answer.test.dx
  dx test answer.test.dx | grep -F '1 passed, 0 failed'
fi
if [[ ${2-} == --native && $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  # Request native sessions for an already installed archive.
  if WASMTIME_C_API="$work/missing" dx upgrade 2> sdk.log; then exit 1; fi
  grep -Fq WASMTIME_C_API sdk.log
  [[ $(readlink "$bin") == "$updated" && $(dx run sample.dx) == 42 ]] || false
  prior_tools=${updated%/*}/dx-tools/tools
  portable_modules=$(find "$prior_tools" -type f | sort)
  [[ -f $prior_tools/eval-command.sh && ! -e $prior_tools/eval.mjs ]] || exit 1
  export WASMTIME_C_API=$sdk
  dx upgrade
  active=$(readlink "$bin")
  [[ $active != "$updated" && -x $updated ]] || false
  [[ -z $(find "${active%/*}/dx-tools/tools" -name '*.mjs' -print -quit) ]] || false
  [[ $(find "$prior_tools" -type f | sort) == "$portable_modules" ]] || exit 1
  [[ $(dx eval --stdio <<<42) == '{"ok":true,"type":"i32/T","value":"42"}' ]] || false
  CC=false dx upgrade
  [[ $(readlink "$bin") == "$active" ]] || false
  WASMTIME_C_API= CC=false dx upgrade --check > native-check.out
  grep -Fq 'archive matches latest' native-check.out
  [[ $(readlink "$bin") == "$active" ]] || exit 1
  printf '%s\n' '(test "answer" (= 42 42))' > answer.test.dx
  # Repeat the packaged workflows through the upgraded symlink in an external project.
  (
    # The native checks compare absolute diagnostics with the physical paths reported by the host.
    work=$(cd -P -- "$work" && pwd -P)
    cd -P -- "$work"
    mkdir "managed project"
    cd "managed project"
    [[ $(command -v dx) == "$bin" ]] || false
    source "$repo/tests/release-loop.sh"
    check_component_example
    check_reader_example
    check_effect_example --native
    check_package_example "$RELEASE/dx.wasm"
    check_archive_example "${active%/*}/dx-tools/lib/dx.wasm"
    check_interval_example "$RELEASE/dx.wasm"
    check_script_example
    check_factory_example
    release_project
    dx build main.dx -o main.wasm
    expect 42 wasmtime main.wasm
    dx build --module answer.dx -o answer.wasm
    export DX_CACHE_DIR="$work/managed cache"
    check_release_loop "${active%/*}/dx-tools/lib/dx.wasm"
  )
  echo old >| "${active%/*}/archive.sha256"
  if WASMTIME_C_API= dx upgrade 2> missing.log; then exit 1; fi
  grep -Fq WASMTIME_C_API missing.log
  if CC=false dx upgrade; then exit 1; fi
  [[ $(readlink "$bin") == "$active" ]] || false
  dx test answer.test.dx | grep -F '1 passed, 0 failed'
  # Exercise the quick installer with the SDK present from the start.
  (
    export HOME="$work/fresh home"
    mkdir -p "$HOME"
    bash < "$repo/install.sh"
    "$HOME/.local/bin/dx" test answer.test.dx | grep -F '1 passed, 0 failed'
    [[ ! -s $HOME/node.log ]] || exit 1
  )
fi
[[ ! -s $HOME/node.log ]] || { cat "$HOME/node.log" >&2; exit 1; }
echo 'Managed dX installation, upgrade and failed downloads passed'
