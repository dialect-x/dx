#!/usr/bin/env bash
# Checks the workflow's selection, fallback and rejection paths without GitHub access.
set -euCo pipefail
unset CDPATH GH_TOKEN GITHUB_TOKEN
source "${BASH_SOURCE[0]%/*}/../tools/scratch.sh"
work=$(scratch_directory check-candidate)
trap 'rm -rf -- "$work"' EXIT
check=$(cd -P -- "${BASH_SOURCE[0]%/*}" && pwd)/checked-candidate.sh
cd "$work"
export GITHUB_REPOSITORY=sample/project GITHUB_REF_NAME=v1.2.3
export GITHUB_SHA=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
export LINUX_MATRIX=${LINUX_MATRIX:?}
mkdir bin release
for file in dx-tools.tar.gz dx-tools.tar.gz.sha256 dx.wasm dx.wasm.sha256 \
  dx-lsp.tar.gz dx-lsp.tar.gz.sha256 dx.vsix dx.vsix.sha256; do
  printf '%s\n' "$file" >"release/$file"
done
zip -q -j compiler.zip release/*
jq -n --arg sha "$GITHUB_SHA" --argjson matrix "$LINUX_MATRIX" \
  --arg digest "sha256:$(sha256sum compiler.zip | cut -d' ' -f1)" '
  {id: 44, head_sha: $sha, head_branch: "v1.2.3-rc.2"} as $run |
  {id: 7, full_name: "sample/project"} as $repo |
  (["verify", "apple-silicon", "linux-arm64", "publish"] + [$matrix.include[] | "bootstrap (" + .suite + ")"]) as $jobs |
  {runs: {workflow_runs: [$run + {event: "push", path: ".github/workflows/compiler-release.yml",
    status: "completed", conclusion: "success", run_number: 9, repository: $repo, head_repository: $repo}]},
   jobs: {total_count: ($jobs | length), jobs: [$jobs[] | $run + {name: ., run_id: 44,
     status: "completed", conclusion: (if . == "publish" then "skipped" else "success" end),
     runner_name: "runner", steps: [{conclusion: "success"}]}]},
   artifacts: {artifacts: [{name: "compiler", id: 6, expired: false, digest: $digest,
     workflow_run: ($run + {repository_id: 7, head_repository_id: 7})}]}}' >original
cat >bin/gh <<'SH'
#!/usr/bin/env bash
set -euCo pipefail
[[ $1 == api ]] || exit 1
case $2 in
  repos/sample/project/actions/workflows/compiler-release.yml/runs\?*) jq .runs reply ;;
  repos/sample/project/commits/refs/tags/v1.2.3-rc.2) echo "$GITHUB_SHA" ;;
  repos/sample/project/actions/runs/44/jobs\?*) jq .jobs reply ;;
  repos/sample/project/actions/runs/44/artifacts\?*) jq .artifacts reply ;;
  repos/sample/project/actions/artifacts/6/zip) cat compiler.zip ;;
  *) exit 1 ;;
esac
SH
chmod 700 bin/gh
export PATH="$PWD/bin:$PATH"

trial() {
  local status=0
  jq "$2" original >|reply
  bash "$check" release >|out 2>|diagnostic || status=$?
  case $1 in
    match) [[ $status == 0 && $(cat out) == 44 ]] ;;
    fresh) [[ $status == 0 && ! -s out ]] ;;
    reject) [[ $status != 0 && ! -s out ]] ;;
  esac || { echo "Unexpected $1 result for $2" >&2; cat diagnostic >&2; exit 1; }
}
trial match .
trial fresh '.runs.workflow_runs[0].head_sha = "different"'
trial fresh '.runs.workflow_runs[0].event = "workflow_dispatch"'
trial fresh '.artifacts.artifacts[0].expired = true'
trial reject '.jobs.jobs[1].conclusion = "skipped"'
trial reject '.jobs.jobs[2].name = "verify"'
trial reject '.jobs.jobs[0].run_id = 45'
trial reject '.artifacts.artifacts[0].digest = "sha256:" + ("0" * 64)'
for file in dx.wasm dx-tools.tar.gz dx.vsix dx.vsix.sha256 dx-lsp.tar.gz dx-lsp.tar.gz.sha256; do
  printf 'different\n' >>"release/$file"
  trial reject .
  printf '%s\n' "$file" >|"release/$file"
done
# A valid ZIP digest with only the legacy downloads cannot prove the editor build.
zip -q -d compiler.zip dx-lsp.tar.gz dx-lsp.tar.gz.sha256 dx.vsix dx.vsix.sha256
digest=$(sha256sum compiler.zip | cut -d' ' -f1)
trial reject ".artifacts.artifacts[0].digest = \"sha256:$digest\""
echo "Candidate archive checks passed"
