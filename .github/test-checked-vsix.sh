#!/usr/bin/env bash
# Exercises the same publication checks with a local artifact and synthetic workflow replies.
set -euCo pipefail
unset CDPATH GH_TOKEN GITHUB_TOKEN
cd -P -- "${BASH_SOURCE[0]%/*}/.."
source tools/scratch.sh
fixture=$(scratch_directory check-vsix)
export fixture
trap 'rm -rf -- "$fixture"' EXIT
check=$PWD/.github/checked-vsix.sh
manifest=$PWD/plugins/vscode/package.json
version=$(jq -r .version "$manifest")
cd "$fixture"
mkdir extension bin
cp "$manifest" extension/package.json
zip -q dx.vsix extension/package.json
hash=$(sha256sum dx.vsix | cut -d' ' -f1)
export GITHUB_REPOSITORY=sample/project
jq -n --arg digest "sha256:$hash" '
  {id: 5, full_name: "sample/project"} as $repo |
  {id: 17, head_sha: "abc", head_branch: "main"} as $source |
  {run: ($source + {event: "workflow_dispatch", path: ".github/workflows/vscode.yml",
    repository: $repo, head_repository: $repo, status: "completed", conclusion: "success"}),
   reply: {total_count: 1, artifacts: [{id: 42, name: "dx.vsix", digest: $digest, expired: false,
    workflow_run: ($source + {repository_id: 5, head_repository_id: 5})}]}}' >original
cat >bin/gh <<'SH'
#!/usr/bin/env bash
set -euo pipefail
cd "$fixture"
[[ $1 == api ]] || exit 1
case $2 in
  repos/sample/project/actions/runs/17) jq .run scenario ;;
  repos/sample/project/actions/runs/17/artifacts\?name=dx.vsix) jq .reply scenario ;;
  repos/sample/project/actions/artifacts/42/zip) cat dx.vsix ;;
  *) exit 1 ;;
esac
SH
chmod 700 bin/gh
export PATH="$fixture/bin:$PATH"
cp original scenario
for digest in '' "$hash"; do
  [[ $(bash "$check" 17 "$version" "$digest") == 'artifact=42' ]]
done

reject() {
  jq "$1" original >|scenario
  if bash "$check" 17 "${2-$version}" "${3-}" >|out 2>|err || [[ -s out ]]; then
    echo "Unexpected artifact selection for $*" >&2
    exit 1
  fi
}
reject '.run.conclusion = "failure"'
reject '.run.head_branch = "topic"'
reject '.run.head_repository.full_name = "other/project"'
reject '.run.path = ".github/workflows/other.yml"'
reject '.reply.artifacts[0].expired = true'
reject '.reply.artifacts[0].workflow_run.head_sha = "different"'
reject '.reply.total_count = 2 | .reply.artifacts += .reply.artifacts'
reject '.' "$version" "$(printf '%064d' 0)"
reject '.' "$version.1"
reject '.' "1$version"
printf 'changed' >>dx.vsix
reject '.'
printf '{}\n' >|extension/package.json
zip -q other.vsix extension/package.json
mv other.vsix dx.vsix
reject ".reply.artifacts[0].digest = \"sha256:$(sha256sum dx.vsix | cut -d' ' -f1)\""
echo 'Verified editor run, artifact selection, manifest and digest checks.'
