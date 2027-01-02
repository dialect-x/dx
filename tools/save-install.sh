#!/usr/bin/env bash
# Packages an already verified dX release with unopened host archives.
set -euCo pipefail
unset CDPATH TAR_OPTIONS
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
# Omit the sender's account, group and timestamps from the kit.
# List the staged copies explicitly so directory traversal order cannot change the digest.
case $(tar --version) in
  bsdtar*) owners=(--uid 0 --gid 0 --uname '' --gname '') ;;
  *) owners=(--owner=0 --group=0 --numeric-owner) ;;
esac
(
  cd -- "$work" || exit 1
  files=(dx-offline/install.sh dx-offline/dx-tools.tar.gz dx-offline/host/dx-target dx-offline/host/*.tar.*)
  chmod 644 "${files[@]}" || exit 1
  TZ=UTC0 touch -t 197001010000.00 "${files[@]}" || exit 1
  tar --format=ustar "${owners[@]}" -cf kit.tar "${files[@]}"
) || exit 1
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
