#!/usr/bin/env bash
# Keep the installation transaction self-contained so upgrades can run it locally.
install_dx() (
  # Keep release tags and checksum digits case-sensitive even with inherited Bash options.
  shopt -u nocasematch
  local LC_ALL=C
  set -euC -o pipefail
  unset CDPATH
  umask 022
  local selection='--release vX.Y.Z [--sha256 HEX [--archive FILE]]'
  local options="[--check | --tools {system|runtime|native} [--tools-from DIR]] [$selection]"
  local save_options='--save FILE [--target {linux-amd64|linux-arm64|darwin-arm64}] [--tools {runtime|native} [--tools-from DIR]]'
  local usage="Usage: bash install.sh [--prefix DIR] $options
       dx upgrade $options
       bash install.sh [--prefix DIR] $save_options [--installed | $selection]
       dx upgrade $save_options [--installed | $selection]"
  local release=https://github.com/dialect-x/dx/releases/latest/download
  local version='' digest='' archive='' check=false from_installed=false prefix='' requested='' source_dir='' save='' target=''
  if [[ $# == 1 && ( $1 == --help || $1 == -h ) ]]; then
    printf '%s\n' "$usage"
    echo 'Use --prefix with an absolute directory for a separate installation under DIR/bin and DIR/share/dx.'
    echo 'Use --tools runtime for a private Wasmtime or --tools native to add wasm-tools, the C API and native runners.'
    echo 'Use --tools system to require Wasmtime on PATH. Upgrades remember the choice.'
    echo 'Use --tools-from DIR to read the pinned host archives locally. With --archive the entire install stays offline.'
    echo 'Use --save FILE to create an offline tar file without installing. It includes a private runtime by default.'
    echo 'Add --installed to reuse the exact installed archive and cached host tools offline. A private native install keeps native tools.'
    echo 'Add --target to prepare the file for a different host without running its programs.'
    echo 'Select one release for this installation and optionally verify its archive against a saved SHA-256.'
    echo 'Add --archive FILE after the saved digest to install a local copy without downloading it.'
    echo 'Use --check first to compare archive digests without installing (0 for a match, 3 for a difference).'
    echo 'With no arguments, install the latest release. A new online install supplies Wasmtime if it is missing.'
    exit 0
  fi
  while (( $# )); do
    case $1 in
      --prefix)
        if [[ -n $prefix || ${2-} != /* || $2 == *[$'\r\n']* || $2 == *::* ]]; then
          echo 'Expected one absolute installation prefix without line breaks or ::.' >&2
          printf '%s\n' "$usage" >&2
          exit 2
        fi
        prefix=$2
        while [[ $prefix != / && $prefix == */ ]]; do prefix=${prefix%/}; done
        shift 2 ;;
      --tools)
        case ${2-} in system|runtime|native) ;; *) printf '%s\n' "$usage" >&2; exit 2 ;; esac
        if [[ -n $requested ]]; then printf '%s\n' "$usage" >&2; exit 2; fi
        requested=$2
        shift 2 ;;
      --tools-from)
        if [[ -n $source_dir || -z ${2-} || ! -d $2 ]]; then
          echo 'Expected one directory of saved host archives after --tools-from.' >&2
          printf '%s\n' "$usage" >&2
          exit 2
        fi
        source_dir=$2
        shift 2 ;;
      --save)
        if [[ -n $save || -z ${2-} || $2 == --* || $2 == */ || $2 == *[$'\r\n']* ]]; then printf '%s\n' "$usage" >&2; exit 2; fi
        save=$2
        if [[ $save != /* ]]; then save=$PWD/$save; fi
        shift 2 ;;
      --target)
        case ${2-} in linux-amd64|linux-arm64|darwin-arm64) ;; *) printf '%s\n' "$usage" >&2; exit 2 ;; esac
        if [[ -n $target ]]; then printf '%s\n' "$usage" >&2; exit 2; fi
        target=$2
        shift 2 ;;
      --check)
        if $check; then printf '%s\n' "$usage" >&2; exit 2; fi
        check=true
        shift ;;
      *) break ;;
    esac
  done
  if { $check && [[ -n $requested$source_dir$save ]]; } ||
     [[ -n $target && -z $save || -n $save && $requested == system ]] ||
     { [[ -n $source_dir ]] && [[ $requested != native && $requested != runtime ]]; }; then
    printf '%s\n' "$usage" >&2
    exit 2
  fi
  if [[ -n $save ]]; then
    if [[ $# == 1 && ${1-} == --installed ]]; then
      from_installed=true
      shift
    fi
    if [[ -e $save || -L $save ]]; then echo "Output already exists: $save" >&2; exit 1; fi
    if [[ ! -d ${save%/*}/ ]]; then echo "Missing output directory: ${save%/*}" >&2; exit 1; fi
  fi
  if (( $# )); then
    local tag='^v(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$'
    if [[ $1 != --release || ! ${2-} =~ $tag ]] ||
      [[ $# != 2 && ( ${3-} != --sha256 || ! ${4-} =~ ^[0-9a-f]{64}$ ) ]] ||
      [[ $# != 2 && $# != 4 && ( $# != 6 || ${5-} != --archive || -z ${6-} ) ]]; then
      printf '%s\n' "$usage" >&2
      exit 2
    fi
    version=$2
    digest=${4-}
    archive=${6-}
    release=https://github.com/dialect-x/dx/releases/download/$version
  fi
  if { [[ -z $save ]] || $from_installed; } && [[ -z $prefix && ${HOME-} != /* ]]; then
    echo 'Expected an absolute HOME.' >&2
    exit 1
  fi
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
  for tool in cmp "${verify[0]}" "$lock"; do
    command -v "$tool" >/dev/null || { echo "Missing required command: $tool" >&2; exit 1; }
  done
  if [[ -n $archive ]]; then
    [[ -f $archive && -r $archive ]] || { echo "Expected a readable archive file: $archive" >&2; exit 1; }
  elif ! $from_installed; then
    command -v curl >/dev/null || { echo 'Missing required command: curl' >&2; exit 1; }
  fi
  require_wasmtime() {
    if ! type -P wasmtime >/dev/null; then
      echo 'Missing required command: wasmtime' >&2
      echo 'Run the dX installer with --tools runtime for a private copy.' >&2
      if [[ $system == Darwin ]]; then
        echo 'On macOS with Homebrew, install it with the following command.' >&2
        echo '  brew install wasmtime' >&2
      fi
      exit 1
    fi
  }
  if ! $check; then
    type -P tar >/dev/null || { echo 'Missing required command: tar' >&2; exit 1; }
    if [[ $requested == system ]]; then require_wasmtime; fi
    if [[ $system == Linux ]]; then
      command -v mv >/dev/null || { echo 'Missing required command: mv' >&2; exit 1; }
    fi
  fi
  local destination=${prefix:-${HOME-}/.local}
  local base=${destination%/}/share/dx/toolchains
  local previous='' retained='' checksum hash tools
  # Bash 3.2 can unwind function locals before the exit trap runs on failure.
  # Keep cleanup paths in this subshell and discard any inherited names.
  unset work stage link bin
  bin=${destination%/}/bin/dx
  stage='' link=''
  if [[ -z $save ]]; then
    if $check; then
      [[ -d $base && -L $bin ]] || { echo "No managed dX installation at $bin" >&2; exit 1; }
    else
      mkdir -p -- "$base" "${bin%/*}"
    fi
    exec 9< "$base"
    if [[ $system == Darwin ]]; then
      # The lock stays with the open directory descriptor in this shell.
      perl -MFcntl=:flock -e 'open my $dir, "<&=9" or die $!; flock $dir, LOCK_EX or die $!'
    else
      flock -x 9
    fi
  fi
  # Report a name collision without running or modifying the other program.
  dx_conflict() {
    echo 'Use type -a dx to see which command your shell finds.' >&2
    echo 'For the Deno shortcut, use deno x or add an alias if denox is free.' >&2
    echo '  deno x --install-alias=denox' >&2
    echo 'Creating an alias leaves the original shortcut in place.' >&2
  }
  dx_path_hint() {
    local selected command
    if [[ $destination != "${HOME-}/.local" ]]; then
      printf -v command '%q' "$bin"
      if selected=$(type -P dx) && [[ ! $selected -ef $bin ]]; then
        echo "Another dx comes first on PATH: $selected" >&2
      fi
      echo "Run $command directly from any directory." >&2
      if [[ -z $previous ]]; then echo "To update dX, run $command upgrade."; fi
      return 0
    fi
    if ! selected=$(type -P dx); then
      echo 'Add "$HOME/.local/bin" to PATH in your shell.' >&2
      echo '  export PATH="$HOME/.local/bin:$PATH"' >&2
      echo 'For future terminals, add that line to your shell startup file.' >&2
    elif [[ ! $selected -ef $bin ]]; then
      echo "Another dx comes first on PATH: $selected" >&2
      echo 'Run "$HOME/.local/bin/dx" or put "$HOME/.local/bin" first on PATH.' >&2
      dx_conflict
      if [[ -z $previous ]]; then echo 'To update dX, run "$HOME/.local/bin/dx" upgrade.'; fi
      return 0
    fi
    if [[ -z $previous ]]; then echo 'To update dX, run dx upgrade.'; fi
  }
  # Read the link once so a concurrent upgrade cannot mix two releases in a saved kit.
  if { [[ -z $save ]] || $from_installed; } && [[ -L $bin ]]; then
    previous=$(readlink -- "$bin")
    [[ $previous == "$base"/release.??????????/launch && -f ${previous%/*}/archive.sha256 ]] ||
      { echo "Refusing to replace unrelated link $bin" >&2; dx_conflict; exit 1; }
    retained=${previous%/*}/dx-tools.tar.gz
  elif [[ -z $save && -e $bin ]]; then
    echo "Refusing to overwrite $bin" >&2
    dx_conflict
    exit 1
  fi
  local recorded
  if $check || $from_installed; then
    [[ -n $previous && -x $previous ]] || { echo "No managed dX installation at $bin" >&2; exit 1; }
    recorded=$(cat "${previous%/*}/archive.sha256")
    if [[ ! $recorded =~ ^[0-9a-f]{64}$ ]] ||
      ! printf '%s\n' "$recorded" | cmp -s - "${previous%/*}/archive.sha256"; then
      echo 'Invalid installed archive checksum.' >&2
      exit 1
    fi
  fi
  if $from_installed; then
    [[ -f $retained && ! -L $retained ]] ||
      { echo 'No saved dX archive. Reinstall the same release with dx upgrade --release vX.Y.Z.' >&2; exit 1; }
    archive=$retained
    digest=$recorded
  fi
  # Keep a relative scratch directory valid when the smoke test changes directories.
  local TMPDIR=${TMPDIR:-/tmp}
  if [[ $TMPDIR != /* ]]; then TMPDIR=$PWD/$TMPDIR; fi
  work=$(mktemp -d "${TMPDIR%/}/dx-install-XXXXXXXX")
  trap 'rm -rf -- "$work"; if [[ -n $stage && ! $bin -ef $stage/launch ]]; then rm -rf -- "$stage"; fi; if [[ -n $link ]]; then rm -rf -- "$link"; fi' EXIT
  fetch_dx() {
    curl -q --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --retry 2 "$1" -o "$2"
  }
  if [[ -n $archive ]]; then
    # Check a private copy before trusting even an up-to-date installation.
    cat < "$archive" > "$work/dx-tools.tar.gz"
    hash=$digest
    if ! (cd "$work" && "${verify[@]}" <<<"$digest  dx-tools.tar.gz") >/dev/null; then
      if $from_installed; then echo 'Saved dX archive changed. Reinstall the same release with dx upgrade --release vX.Y.Z.' >&2; fi
      exit 1
    fi
  else
    fetch_dx "$release/dx-tools.tar.gz.sha256" "$work/checksum" || exit 1
    checksum=$(cat "$work/checksum")
    local pattern='^([0-9a-f]{64})  dx-tools[.]tar[.]gz$'
    [[ $checksum =~ $pattern ]] || { echo 'Invalid release checksum.' >&2; exit 1; }
    hash=${BASH_REMATCH[1]}
    printf '%s\n' "$checksum" | cmp -s - "$work/checksum" || { echo 'Invalid release checksum.' >&2; exit 1; }
    if [[ -n $digest && $digest != "$hash" ]]; then
      echo "The archive for $version does not match the supplied SHA-256." >&2
      exit 1
    fi
  fi
  verify_version() {
    [[ -n $version ]] || return 0
    local marker=$1/tools/version.txt
    # Releases before v0.9.0 have no embedded version.
    case $version in
      v0.[0-8].*) [[ -e $marker ]] || return 0 ;;
    esac
    if [[ ! -f $marker ]] || ! printf '%s\n' "$version" | cmp -s - "$marker"; then
      echo "Expected dX $version in the selected archive." >&2
      exit 1
    fi
  }
  if $check; then
    if [[ $recorded == "$hash" ]]; then
      verify_version "${previous%/*}/dx-tools"
      echo "Installed dX archive matches ${version:-latest} (sha256:$hash)"
      exit 0
    fi
    echo "Installed dX archive differs from ${version:-latest} (sha256:$hash)"
    exit 3
  fi
  local prior=system mode prior_host='' sessions=false installed=false
  if [[ -n $previous ]]; then
    prior_host=${previous%/*}/dx-tools/lib/managed
    if [[ -d $prior_host ]]; then
      prior=''
      if [[ -f $prior_host/mode ]]; then prior=$(<"$prior_host/mode"); fi
      case $prior in
        runtime|native) ;;
        *)
          [[ -n $requested ]] || { echo 'Invalid installed host mode. Select the tools again with --tools.' >&2; exit 1; }
          prior='' ;;
      esac
    fi
    if [[ -x ${previous%/*}/dx-tools/lib/build-host ]]; then installed=true; fi
  fi
  if [[ -n $save && -z $requested ]]; then
    requested=runtime
    if [[ $prior == native ]]; then requested=native; fi
  fi
  mode=${requested:-$prior}
  # A fresh online installation can provide its own runtime without changing the user's shell.
  if [[ -z $previous$requested$archive ]] && ! type -P wasmtime >/dev/null; then mode=runtime; fi
  if [[ $mode == system && -z $requested ]]; then require_wasmtime; fi
  if [[ $system == Linux && $(uname -m) == x86_64 ]] && { [[ $mode == native ]] || type -P wasm-tools >/dev/null; }; then
    native=true
  elif [[ $system == Linux && ${BASH_VERSINFO[0]} -lt 5 ]]; then
    echo 'Install Bash 5 or later for portable dX on Linux.' >&2
    exit 1
  fi
  if $native && [[ $mode == native || ( $mode == system && -n ${WASMTIME_C_API-} ) ]]; then sessions=true; fi
  retained_archive_ok() {
    [[ -f ${previous%/*}/dx-tools/tools/save-install.sh ]] || return 0
    [[ -f $retained && ! -L $retained ]] &&
      (cd "${previous%/*}" && "${verify[@]}" <<<"$hash  dx-tools.tar.gz") >/dev/null 2>&1
  }
  if [[ -z $save && -n $previous && -x $previous && $mode == "$prior" && $(<"${previous%/*}/archive.sha256") == "$hash" ]] &&
    retained_archive_ok &&
    { ! $sessions || $installed || [[ ! -f ${previous%/*}/dx-tools/tools/compile-host.sh ]]; } &&
    { [[ $mode == system ]] || bash "${previous%/*}/dx-tools/tools/host-inventory.sh" --check; }; then
    verify_version "${previous%/*}/dx-tools"
    if [[ -n $source_dir ]]; then
      bash "${previous%/*}/dx-tools/tools/install-host.sh" "$mode" "$work/checked" "$work/cache" --collect current --from "$source_dir" || exit 1
    fi
    echo "dX is up to date at $bin"
    dx_path_hint
    exit 0
  fi
  if $installed && ! $sessions && [[ -z $requested ]]; then
    echo 'Upgrading native sessions requires wasm-tools and WASMTIME_C_API.' >&2
    exit 1
  fi
  if [[ -z $archive ]]; then
    fetch_dx "$release/dx-tools.tar.gz" "$work/dx-tools.tar.gz"
    # Older Bash can continue after a failed subshell even with errexit enabled.
    (cd "$work" && "${verify[@]}" <<<"$checksum") || exit 1
  fi
  if [[ -n $save ]]; then
    stage=$work/package
    mkdir "$stage"
  else
    stage=$(mktemp -d "$base/release.XXXXXXXXXX")
  fi
  tar --no-same-owner -xzf "$work/dx-tools.tar.gz" -C "$stage"
  tools=$stage/dx-tools
  verify_version "$tools"
  [[ -x $tools/dx && -s $tools/lib/dx.wasm && -f $tools/std/array.dx ]] ||
    { echo 'Incomplete dX toolchain.' >&2; exit 1; }

  if [[ -n $save ]]; then
    [[ -f $tools/tools/save-install.sh ]] || { echo 'This release cannot save an offline installation.' >&2; exit 1; }
    local -a bundle=(bash "$tools/tools/save-install.sh" "$mode" "${target:-current}" "$save" "$work/dx-tools.tar.gz" "$hash"
      "${destination%/}/share/dx/archives")
    if [[ -n $source_dir ]]; then bundle+=(--from "$source_dir")
    elif [[ -n $archive ]]; then bundle+=(--offline)
    fi
    "${bundle[@]}" </dev/null || exit 1
    exit 0
  fi
  local managed=$tools/lib/managed validator=wasm-tools
  if [[ $mode != system ]]; then
    if [[ ! -f $tools/tools/install-host.sh ]]; then
      echo 'This release has no managed host tools. Install Wasmtime and use --tools system.' >&2
      if [[ $system == Darwin ]]; then echo 'On macOS with Homebrew, use brew install wasmtime.' >&2; fi
      exit 1
    fi
    if [[ $(cd -P -- "$tools" && pwd) == *:* ]]; then
      echo 'Choose an installation path without a colon for private tools.' >&2
      exit 1
    fi
    local -a setup=(bash "$tools/tools/install-host.sh" "$mode" "$managed" "${destination%/}/share/dx/archives")
    if [[ -n $source_dir ]]; then setup+=(--from "$source_dir")
    elif [[ -n $archive ]]; then setup+=(--offline)
    fi
    if ! DX_PREVIOUS_HOST="$prior_host" "${setup[@]}" </dev/null; then
      if [[ $system == Darwin ]]; then echo 'For a system runtime, try brew install wasmtime.' >&2; fi
      exit 1
    fi
    if [[ $mode == native ]]; then validator=$managed/bin/wasm-tools; fi
  fi
  # Catch a damaged compiler before the launcher can try a different host.
  if $native || [[ $mode == native ]]; then
    "$validator" validate --features stack-switching,custom-descriptors,custom-page-sizes,wide-arithmetic "$tools/lib/dx.wasm"
  fi
  # Keep the SDK and private tools out of the caller's environment and the staged smoke tests.
  if [[ $mode == native ]] || { $sessions && { $installed || [[ -f $tools/tools/compile-host.sh ]]; }; }; then
    (
      if [[ $mode == native ]]; then
        export WASMTIME_C_API="$managed/sdk" PATH="$managed/bin:$PATH"
        for tool in "${CC:-cc}" xxd; do
          type -P "$tool" >/dev/null || { echo "Native builds require $tool." >&2; exit 1; }
        done
      fi
      bash "$tools/tools/build-host.sh" </dev/null || exit 1
      if $sessions; then
        bash "$tools/tools/test-host.sh" --install </dev/null || exit 1
        [[ -x $tools/lib/build-host && -x $tools/lib/test-host ]] ||
          { echo 'Missing native session executable.' >&2; exit 1; }
      fi
    ) || exit 1
  fi
  if [[ $mode != system ]]; then
    bash "$tools/tools/host-inventory.sh" > "$managed/files.sha256" || exit 1
  fi
  printf '%s\n' "$hash" > "$stage/archive.sha256"
  # Keep the original compressed bytes with this release for offline copies and rollbacks.
  if [[ -f $tools/tools/save-install.sh ]]; then
    if [[ -z $retained || ! -f $retained || -L $retained ]] || ! cmp -s "$retained" "$work/dx-tools.tar.gz" ||
       ! ln "$retained" "$stage/dx-tools.tar.gz"; then
      cp "$work/dx-tools.tar.gz" "$stage/dx-tools.tar.gz"
    fi
  fi
  [[ -f $tools/install.sh ]] || { echo 'Missing dX updater.' >&2; exit 1; }
  # Keep the archive's own updater for a traditional home install of an older release.
  if [[ $(<"$tools/install.sh") == *'--prefix '* ]]; then
    prefix=$destination
  elif [[ -n $prefix ]]; then
    # A piped installation has no script file to copy for the next upgrade.
    { declare -f install_dx; echo 'install_dx "$@"'; } > "$stage/upgrade.sh"
    bash -n "$stage/upgrade.sh"
  fi
  printf '%s\n' "$prefix" > "$stage/install-prefix"
  cat > "$stage/launch" <<'LAUNCH'
#!/usr/bin/env bash
set -eu -o pipefail
root=$(dirname -- "$(readlink -f -- "$0")")
if [[ ${1-} == upgrade || ${1-} == update ]]; then
  shift
  if [[ $# == 1 && ( $1 == -h || $1 == --help ) ]]; then
    set -- help upgrade
  else
    updater=$root/dx-tools/install.sh
    if [[ -f $root/upgrade.sh ]]; then updater=$root/upgrade.sh; fi
    IFS= read -r prefix < "$root/install-prefix"
    if [[ -n $prefix ]]; then set -- --prefix "$prefix" "$@"; fi
    exec bash "$updater" "$@"
  fi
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
    if [[ $system == Linux ]]; then
      # The temporary link lives beside the destination on the same filesystem.
      mv -fT -- "$link/dx" "$bin"
    else
      perl -e 'rename $ARGV[0], $ARGV[1] or die "Cannot replace dX launcher: $!\n"' -- "$link/dx" "$bin"
    fi
  else
    ln -s -- "$stage/launch" "$bin"
  fi
  stage=''
  echo "Installed dX at $bin"
  dx_path_hint
)
install_dx "$@"
