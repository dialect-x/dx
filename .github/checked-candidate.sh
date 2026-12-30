#!/usr/bin/env bash
# Prints a candidate run ID only after its native checks and all eight release files match.
set -euCo pipefail
unset CDPATH
source "${BASH_SOURCE[0]%/*}/../tools/scratch.sh"
work=$(scratch_directory candidate)
trap 'rm -rf -- "$work"' EXIT
repo=${GITHUB_REPOSITORY:?}
tag=${GITHUB_REF_NAME:?}
sha=${GITHUB_SHA:?}
linux=${LINUX_MATRIX:?}
package=${1:?Expected a release directory}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && $sha =~ ^[0-9a-f]{64}$ ]] || exit 1
api=repos/$repo/actions

# Only a numbered tag on this exact repository, workflow and commit can supply the results.
gh api "$api/workflows/compiler-release.yml/runs?event=push&head_sha=$sha&per_page=100" >"$work/runs"
candidate=$(jq -r --arg repo "$repo" --arg sha "$sha" --arg prefix "$tag-rc." '
  [.workflow_runs[] |
    select(.event == "push" and .path == ".github/workflows/compiler-release.yml" and
      .repository.full_name == $repo and .head_repository.full_name == $repo and
      .head_sha == $sha and (.head_branch | startswith($prefix)) and
      (.head_branch | ltrimstr($prefix) | test("^[1-9][0-9]*$")))] |
  max_by(.run_number) | select(.status == "completed" and .conclusion == "success") |
  [.id, .head_branch, .repository.id] | @tsv' "$work/runs")
# Leave the output empty to schedule a complete native run when no proof is available.
if [[ -z $candidate ]]; then exit 0; fi
IFS=$'\t' read -r run branch owner <<<"$candidate"
[[ $run =~ ^[1-9][0-9]*$ && $owner =~ ^[1-9][0-9]*$ ]] || exit 1
printf 'Checking %s at %s (run %s).\n' "$branch" "$sha" "$run" >&2
[[ $(gh api "repos/$repo/commits/refs/tags/$branch" --jq .sha) == "$sha" ]] || {
  echo "Candidate tag does not resolve to the release commit." >&2
  exit 1
}
gh api "$api/runs/$run/jobs?filter=latest&per_page=100" >"$work/jobs"
jq -e --argjson run "$run" --arg branch "$branch" --arg sha "$sha" --argjson matrix "$linux" '
  (["verify", "apple-silicon", "linux-arm64"] + [$matrix.include[] | "bootstrap (" + .suite + ")"]) as $required |
  (.total_count == ($required | length) + 1) and
  (.total_count == (.jobs | length)) and
  (([.jobs[].name] | sort) == ($required + ["publish"] | sort)) and
  all(.jobs[];
    .run_id == $run and .head_branch == $branch and .head_sha == $sha and .status == "completed" and
    (if .name == "publish" then .conclusion == "skipped"
     else .conclusion == "success" and (.runner_name | length) > 0 and
       any(.steps[]; .conclusion == "success") end))' "$work/jobs" >/dev/null || {
  echo "Candidate jobs do not match the required native checks." >&2
  exit 1
}

# Read the immutable artifact by ID and verify its archive before comparing individual members.
gh api "$api/runs/$run/artifacts?name=compiler&per_page=100" >"$work/artifacts"
record=$(jq -r --argjson run "$run" --argjson owner "$owner" --arg branch "$branch" --arg sha "$sha" '
  [.artifacts[] | select(.name == "compiler" and .expired == false)] |
  select(length == 1) | .[0] |
  select(.workflow_run | .id == $run and .head_sha == $sha and .head_branch == $branch and
     .repository_id == $owner and .head_repository_id == $owner) |
  [.id, .digest] | @tsv' "$work/artifacts")
if [[ -z $record ]]; then exit 0; fi
IFS=$'\t' read -r artifact digest <<<"$record"
[[ $artifact =~ ^[1-9][0-9]*$ && $digest =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
gh api "$api/artifacts/$artifact/zip" >"$work/compiler.zip"
printf '%s  %s\n' "${digest#sha256:}" "$work/compiler.zip" | sha256sum --check --quiet - >&2
files=(dx-lsp.tar.gz dx-lsp.tar.gz.sha256 dx-tools.tar.gz dx-tools.tar.gz.sha256
  dx.vsix dx.vsix.sha256 dx.wasm dx.wasm.sha256)
unzip -Z1 "$work/compiler.zip" | LC_ALL=C sort | cmp - <(printf '%s\n' "${files[@]}") >&2
for file in "${files[@]}"; do
  unzip -p "$work/compiler.zip" "$file" | cmp - "$package/$file" >&2
done
printf 'Verified all native checks and eight identical files from %s (run %s).\n' "$branch" "$run" >&2
printf '%s\n' "$run"
