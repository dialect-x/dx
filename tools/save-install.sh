#!/usr/bin/env bash
# Packages an already verified dX release with unopened host archives.
set -euCo pipefail
unset CDPATH
export LC_ALL=C COPYFILE_DISABLE=1
tools=$(cd -P -- "$(dirname -- "$0")" && pwd)
mode=$1 target=$2 output=$3 archive=$4 digest=$5 cache=$6
shift 6
version=$(<"$tools/version.txt")
[[ $version =~ ^v[0-9]+[.][0-9]+[.][0-9]+$ && $digest =~ ^[0-9a-f]{64}$ ]] ||
  { echo 'Expected a numbered dX release and its SHA-256.' >&2; exit 1; }
[[ $output == /* && ! -e $output && ! -L $output ]] || exit 1
work=$(mktemp -d "${output%/*}/.dx-save.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
bundle=$work/dx-offline
mkdir "$bundle"
bash "$tools/install-host.sh" "$mode" "$bundle/host" "$cache" --collect "$target" "$@"
platform=$(<"$bundle/host/dx-target")
cp "$archive" "$bundle/dx-tools.tar.gz"

# Only the destination prefix comes from the offline user.
# Pass the pinned selection to the release's own installer, including when it runs from a different directory.
{
  cat <<'ENTRY'
#!/usr/bin/env bash
set -eu
unset CDPATH
if (( $# )) && [[ $# != 2 || $1 != --prefix ]]; then
  echo 'Usage: bash dx-offline/install.sh [--prefix DIR]' >&2
  exit 2
fi
bundle=$(cd -P -- "$(dirname -- "$0")" && pwd)
ENTRY
  printf 'set -- "$@" --tools %s --tools-from "$bundle/host" --release %s --sha256 %s --archive "$bundle/dx-tools.tar.gz"\n' "$mode" "$version" "$digest"
  cat "$tools/../install.sh"
} > "$bundle/install.sh"
bash -n "$bundle/install.sh"
tar -cf "$work/kit.tar" -C "$work" dx-offline
# Publish a completed file beside the destination without overwriting another writer.
if [[ $(uname -s) == Darwin ]]; then
  hash=$(shasum -a 256 < "$work/kit.tar")
  perl -e 'link $ARGV[0], $ARGV[1] or die "Cannot publish offline installer: $!\n"' -- "$work/kit.tar" "$output"
else
  hash=$(sha256sum < "$work/kit.tar")
  ln -T -- "$work/kit.tar" "$output"
fi
echo "Saved dX $version with $mode tools for $platform at $output"
echo "SHA-256  ${hash%% *}"
echo 'For the VS Code workspace compiler, keep this selection separately from the tar file.'
echo "--release $version --sha256 $digest"
echo 'After checking the digest, extract the tar file and run bash dx-offline/install.sh.'
