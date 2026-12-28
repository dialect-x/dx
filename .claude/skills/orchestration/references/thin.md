# Checking a thin assignment

Use [thin](https://github.com/mirek/thin) locally to check the inputs and test selection before spending a model request.
Keep the goal, acceptance decision and integration in the primary session.

## Check the import root

For a loose test, start in the directory from which the file resolves its imports.
A [nested loose test](https://github.com/mirek/thin/issues/18) can pass against a different module if the workspace root and the test directory both contain a file with the imported name.
Inspect the selected paths and run the test by filename with the same dX installation.
Compare a distinguishing value from the intended module when the names overlap.
For a library, start at the workspace root and check the paths against its manifest.

The [pin age suite](../../../../app/pin-age.test.dx) imports its sibling [pin-age](../../../../app/pin-age.dx).
This example takes only those two files from the Git index.
It avoids scanning unrelated application manifests.
Run it with Bash from the dX checkout root with `thin` on your path.
The commands run offline without a worker.

```bash
(
  set -euCo pipefail
  job=$(mktemp -d)
  printf 'Review files in %s\n' "$job"
  export DX="$PWD/dx" DX_CACHE_DIR="$job/cache"
  cd app
  export THIN_READ="$PWD"
  thin dx
  thin snapshot --entry pin-age.test.dx --list --json
  thin snapshot --entry pin-age.test.dx "$job/work"
  cmp pin-age.dx "$job/work/pin-age.dx"
  cmp pin-age.test.dx "$job/work/pin-age.test.dx"
  thin dx test --workspace . pin-age.test.dx > "$job/direct"
  cd "$job/work"
  export THIN_READ="$PWD"
  thin test --list --json --affected pin-age.dx
  thin test --affected pin-age.dx > "$job/affected"
  sed '1d' "$job/affected" | cmp - "$job/direct"
  cat "$job/direct"
)
```

Check that the preview and affected list contain both files and only the named suite.
The comparison removes the one selection header and checks every test name, outcome and the summary in order.
The printed temporary directory holds the inspected copy, cache and two reports.
Remove it when the review ends.

## Check the assigned copy

Use the same import root, dX executable and file selection when preparing the assignment.
Review the model, fallback, request and tool limits, file list and actual bytes before starting it.
Run `thin assign check DIR` to type-check the selected sources.
Run `THIN_READ="$PWD" thin assign diff DIR --json` from the original selection root before reusing a plan.
Require a successful exit and `same` equal to `total`.
The comparison covers the original paths in the Git index.
Check unstaged edits and newly required imports separately.

A named skill must be a regular staged file at `.agents/skills/NAME/SKILL.md`.
This checkout links the skills directory.
For an isolated assignment that needs guidance, stage the [portable dX skill](../../../../plugins/dx-language/skills/dx/SKILL.md) as a regular file under the private root and select `--skill dx`.
Compare every copied source and the complete skill with the intended revision.
Linked references stay outside the selection.
Review any changes against the original checkout again before adoption.

## Check the result

Inspect the answer, summary and actual diff even when the worker reports success.
A `thin query` can succeed when its task failed or timed out.
For a required test task, check `job.state` for `passed`, `job.code` for zero and the output handle for the expected names and totals.
If a failed `thin test --affected` omits the counts, get the suites with `thin test --list --json --affected FILE` and rerun them by filename.
Investigate uncovered files separately.
A standalone helper can have callers outside the import graph.

For a complete review of a standard module, save its API once and read its pages in the same `thin query --json` invocation.
Inline pages can report `next`, but pages read by handle omit it, so check the row total against the original `count`.
Compare names and signatures in order with `dx help` from the same installation, including built-ins such as `text/format`.
