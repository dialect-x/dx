#!/usr/bin/env bash
# Supplies GitHub's version tags, public releases and milestones to the dX roadmap check.
set -euCo pipefail
unset CDPATH
source "${BASH_SOURCE[0]%/*}/scratch.sh"
cd -P -- "${BASH_SOURCE[0]%/*}/.."
api=repos/dialect-x/dx
work=$(scratch_directory milestones)
trap 'rm -rf -- "$work"' EXIT
{
  gh api "$api/tags?per_page=100" --paginate --jq '.[] | ([.name, "tag"], [.name, "commit", .commit.sha]) | @tsv'
  gh api "$api/releases?per_page=100" --paginate --jq '
    .[] | select(.draft == false) |
    ([.assets[] | select(.state == "uploaded")] | sort_by(.name)) as $files |
    ([.tag_name, (if .prerelease then "prerelease" else "release" end),
      ($files | map(.name) | join(","))],
     [.tag_name, "digests", ($files[] | (.digest // "") |
      if startswith("sha256:") then ltrimstr("sha256:") else "" end)]) | @tsv'
  gh api "$api/releases/latest" --jq '[.tag_name, "latest"] | @tsv'
  gh api "$api/milestones?state=all&per_page=100" --paginate --jq '
    .[] | [.title, "milestone", .state, .html_url] | @tsv'
} > "$work/inventory"
# The release runner checks the roadmap before installing the native host SDK.
./dx build tools/release-plan.dx -o "$work/plan.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . "$work/plan.wasm" "$@" < "$work/inventory"
