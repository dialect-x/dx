#!/usr/bin/env bash
# Selects the tested VSIX by run ID and checks its identity before granting publication.
set -euCo pipefail
unset CDPATH
cd -P -- "${BASH_SOURCE[0]%/*}/.."
source tools/scratch.sh
run=${1:?Expected the editor run ID}
version=${2:?Expected an extension version}
digest=${3-}
repo=${GITHUB_REPOSITORY:?}
api=repos/$repo/actions
[[ $run =~ ^[1-9][0-9]*$ && $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
[[ -z $digest || $digest =~ ^[0-9a-f]{64}$ ]] || exit 1
manifest=plugins/vscode/package.json
jq -e --arg version "$version" '
  .publisher == "dialect-x" and .name == "dialect-x" and .version == $version' "$manifest" >/dev/null || {
  echo "Expected dialect-x.dialect-x $version in the checkout." >&2
  exit 1
}
work=$(scratch_directory vsix)
trap 'rm -rf -- "$work"' EXIT
gh api "$api/runs/$run" >"$work/run"
jq -e --arg repo "$repo" --argjson id "$run" '
  .id == $id and .path == ".github/workflows/vscode.yml" and .event == "workflow_dispatch" and
  .repository.full_name == $repo and .head_repository.full_name == $repo and .head_branch == "main" and
  .status == "completed" and .conclusion == "success"' "$work/run" >/dev/null || {
  echo 'Expected a successful VS Code and LSP run on main.' >&2
  exit 1
}

# The editor workflow uploads the VSIX directly, so the API returns the original bytes.
gh api "$api/runs/$run/artifacts?name=dx.vsix" >"$work/artifacts"
record=$(jq -er --slurpfile run "$work/run" '
  $run[0] as $r | select(.total_count == 1 and (.artifacts | length) == 1) | .artifacts[0] |
  select(.name == "dx.vsix" and .expired == false) |
  select(.workflow_run | .id == $r.id and .head_branch == "main" and .head_sha == $r.head_sha and
    .repository_id == $r.repository.id and .head_repository_id == $r.repository.id) |
  [.id, .digest] | @tsv' "$work/artifacts") || {
  echo 'Expected one unexpired dx.vsix from the requested run.' >&2
  exit 1
}
IFS=$'\t' read -r artifact hash <<<"$record"
[[ $artifact =~ ^[1-9][0-9]*$ && $hash =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
if [[ -n $digest && $hash != "sha256:$digest" ]]; then
  echo 'The GitHub artifact digest differs from the reviewed digest.' >&2
  exit 1
fi
gh api "$api/artifacts/$artifact/zip" >"$work/dx.vsix"
printf '%s  %s\n' "${hash#sha256:}" "$work/dx.vsix" | sha256sum --check --quiet - >&2
unzip -p "$work/dx.vsix" extension/package.json | cmp - "$manifest" >&2
printf 'Verified dialect-x.dialect-x %s from run %s at %s\n%s  dx.vsix\n' \
  "$version" "$run" "$(jq -r .head_sha "$work/run")" "${hash#sha256:}" >&2
printf 'artifact=%s\n' "$artifact"
