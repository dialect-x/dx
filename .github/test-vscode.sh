#!/usr/bin/env bash
# Exercises the packaged extension in both hosts on a native Linux ARM64 runner.
set -euCo pipefail
unset CDPATH
[[ $(uname -sm) == 'Linux aarch64' ]]
root=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
source "$root/tools/scratch.sh"
job=$(scratch_directory vscode)
trap 'rm -rf -- "$job"' EXIT
cd "$root/plugins/vscode"
mkdir "$job/editor"
curl -fsSL --retry 2 https://update.code.visualstudio.com/1.110.0/linux-arm64/stable -o "$job/editor.tar.gz"
echo "c50066e334b10c67800aaf3fc6422f25b16b5b4bc8060223fd357854487494ef  $job/editor.tar.gz" | sha256sum -c -
tar -xzf "$job/editor.tar.gz" -C "$job/editor" --strip-components=1
export CODE_BIN="$job/editor/code" DX_VSIX="$PWD/dx.vsix"
# Manual rehearsals use the seed fixture because development builds have no release version.
if [[ ${GITHUB_EVENT_NAME-} == push ]]; then
  export DX_VSCODE_ARCHIVE="$root/release/dx-tools.tar.gz"
fi
# The temporary distribution has no system-installed Electron sandbox helper.
for host in desktop web; do
  xvfb-run -a dbus-run-session -- bash tests/editor.sh "$host" --no-sandbox
  xvfb-run -a dbus-run-session -- bash tests/editor.sh "$host" --testing --no-sandbox
done
