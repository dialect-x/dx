---
name: orchestration
description: Always use this skill for dX repository work to decide when to delegate, verify contributions and sample model quality. Update it when new evidence changes the guidance.
---

# Orchestrating dX development

Keep a small task local when a handoff and independent verification would cost more than doing it directly.
For independent work, follow the session's delegation permissions and check which models and reasoning efforts are available.
The primary agent owns design decisions, review, integration and publication.

## Choose a worker

| Task | Model | Reasoning effort | Verification |
| --- | --- | --- | --- |
| Locate callers or list explicit fixture cases | `gpt-6-luna` | `medium` | Check tracked references and indices mechanically. Exclude inferred signatures and execution counts. |
| Test one pure call against a fixed example | `gpt-6-luna` | `low` | Start with one request and no tools. Break the targeted case and check the failing label. |
| Implement a bounded fast path with existing helpers | `gpt-6.1-terra` | `medium` | Run model checks and time both the shortcut and the path that still does all the work. |
| Design independent tests for boundary behavior | `gpt-6.2-sol` | `medium` | Remove duplicate coverage and break each new case independently. |
| Check an invariant across updates | `gpt-6.2-sol` | `medium` | Give a small model including deletion and reinsertion. Check the claim after mixed updates and break it in a disposable copy. |
| Port a bounded fixture with a known baseline | `gpt-6.2-sol` | `medium` | Compare old and new outputs and run a negative control. |
| Audit a bounded test migration against the original | `gpt-6.2-sol` | `medium` | Replay the old and new sequences and verify reported gaps independently. |
| Find an unknown failure sequence for a dependency or cache rule | `gpt-6.2-sol` | `medium` | Reproduce the sequence in the real tool and show which wrong result the case detects. |
| Port interacting fixtures with traps and shared state | `gpt-6.2-sol` | `high` | Check every observable effect, trap and byte comparison. |
| Independently review a sample or resolve ambiguous semantics | `gpt-6.3-astra` | `medium` | Check conclusions against source and executable evidence. |

Treat these as starting points for the tasks shown.
If a model is unavailable, use the primary agent or another permitted worker with the same checks.

## Choose checks for the change

Before implementing or assigning a change, open the relevant section below.
Search the selected reference for the affected command or data type and include the focused check in the acceptance criteria.

| Change | Where to start |
| --- | --- |
| Thin task or test selection | [Import roots, locked packages and measurement](references/thin.md) |
| Test migration | [Behavior, independent cases and negative controls](references/test-migrations.md) |
| Standard library | [Collections, ranges and sharing](references/libraries.md) or [malformed UTF-16](references/libraries.md#text-builders-and-malformed-utf-16), then [check the compiled help reader](references/compiler.md#command-help-and-self-hosting) |
| Compiler or command | [Command help and self-hosting](references/compiler.md#command-help-and-self-hosting), [host imports](references/compiler.md#branch-elimination-and-host-imports) or [module inputs](references/compiler.md#module-names-inputs-and-entry-points) |
| Declaration visibility | [Private records, public signatures and Wasm exports](references/compiler.md#declaration-visibility) |
| Proposed manifest or lock | [Paths and grants](references/launcher.md#paths-and-grants) and [test isolation](references/sessions.md) |
| Git snapshot transfer | [Pin and digest changes](references/launcher.md#checking-repeat-transfers) |
| Native WIT bindings | [Package roots, retained methods and resource lifetimes](references/libraries.md#wit-interfaces) |
| Provider transfer | [Inventory selection and delivery checks](references/launcher.md#reviewing-provider-transfers) |
| Launcher | [Bash, macOS and native runners](references/launcher.md) or [paths and grants](references/launcher.md#paths-and-grants) |
| Editor or language server | [Overlapping requests](references/sessions.md#overlapping-editor-requests), [installed clients](references/sessions.md#installed-editor-clients) and [Marketplace verification](references/releases.md#marketplace-verification) |
| Sessions or test execution | [Unsaved input and caches](references/sessions.md) or [timeouts](references/sessions.md#timeouts-and-shutdown) |
| Performance | [Paired comparisons, compiler costs and command timings](references/performance.md) |
| Release | [Milestone, downloads and upgrades](references/releases.md) or [runner availability](references/releases.md#hosted-jobs-and-runner-availability) |

## Bound the handoff

Give each worker the relevant revision, input paths, exact output boundary, acceptance checks and exclusions.
Provide only the context needed for that assignment.
For a test of a new output format, give the worker the exact expected bytes and an example in that format.
When a definition has several uses, specify which lines produce diagnostics and check the exact row count.
Check the empty output and the final separator independently.

For a small finite set of boundary cases, try local enumeration before requesting a minimal example.
When a worker supplies a sequence, replay it against each changed rule independently and check the original implementation.
Check all shorter sequences within the stated bounds before claiming a minimum.

For a short iterator helper with a known signature, a tools-off request can include a working example and a precise pull sequence.
[Check the returned form locally](references/thin.md#check-the-result) and count any repair in the review cost.
For shared limits, interleave two cursors and inspect the next unread item in each source.

For a review of several declarations, try a single structural query in the assigned copy and give the worker the working query.
Confirm the returned page includes the last declaration the worker needs.
Before assigning an API review, [verify checker availability](references/thin.md#check-the-result) and compare the result pages with the same installation’s [structured help](references/thin.md#compare-standard-interfaces).

### Prepare a thin assignment

Before a [thin assignment](references/thin.md), check the selected paths and run the named test by filename.
Check `thin dx` before overriding `DX` because the launcher path affects whether thin can reuse its cached engine.
For a [named session](references/thin.md#measure-a-handoff), check the `flock` result from `thin doctor --json` even when the command succeeds.
For a nested loose test, set the [import root](references/thin.md#check-the-import-root) explicitly when two directories supply the same module.
When reusing a plan, [compare the original selection](references/thin.md#check-the-assigned-copy) with both the Git index and working files.
For a bounded edit, [check the sandbox](references/thin.md#check-the-assigned-copy) and the selected files with the compiler the worker will use.

When a worker runs a test through a task, check the job state, exit code and discovered tests.
Inspect uncovered files in the affected test list.
For a bug fix with a changed test, [run the proposed assertions on both revisions](references/thin.md#check-a-regression-before-approval) and verify which assertion catches the bug.
With Node blocked, [select loose tests with `thin affected`](references/thin.md#find-callers-of-a-standard-module) and run them directly with dX.
Check the [size of selected compiler files](references/thin.md#select-compiler-tests) and their total before staging them.
For a focused regression, select the test and its imports for the worker and check callers of the implementation in the full checkout.

When [selecting libraries from a registry](references/thin.md#select-libraries-by-subject), compare the selected test files with the requested directories because the manifest list also includes dependencies.
For [installed Git packages](references/thin.md#check-a-locked-project), check that the host can list locked tests before assigning a suite.
Verify the lock with the dX executable selected by thin and check whether any root nicknames share a target.
If an installed library explicitly pins another commit, check the affected listing before assigning the test.
For a standalone locked assignment, check the staged pins during preparation and test a proposal with `--destination` in the original project.
For a [package with a native adapter](references/libraries.md#packages-with-native-adapters), run the host checks separately even when `thin affected` covers every changed dX file.
For [loose tests beside the standard library](references/thin.md#find-callers-of-a-standard-module), pass both `--std-root std` and `--loose-root tests` during discovery.
When a [package and loose tests share a module](references/thin.md#check-a-module-shared-with-a-package), include the package manifest and check both sets of callers.
Verify a caller reached through a sibling even if `uncovered` is empty because a direct caller can hide a missing import.
Run the selected suites with the intended dX installation and check callers outside the scanned directories separately.

When comparing an affected run with full discovery, check each file’s ordered test names and outcomes.
For a helper that runs as a separate program, exercise its [launcher](../../../tests/markdown-discovery.sh) because an import graph can miss that dependency.
If the selection lacks a needed form, [verify a short example](references/thin.md#check-the-assigned-copy) with the worker’s compiler before sending it.
For a public function, include the [summary above its declaration](../../../tests/wasm/text/trie.dx) in the example and check [comment placement](../dx/references/language/syntax.md#documentation-comments) in the returned diff.
For a tools-off helper with a fixed public signature, supply the checked `(export/fn ...)` declaration and request only the body.
Compile a caller before testing the algorithm.
For a `match` arm that needs the original value, include a [catch-all binding](../dx/references/language/control.md) such as `((:as _ c) (+ c 1))`.

### Choose a regression and agree on the result

When changing a traversal, give the worker both visit orders and one syntax example.
Ask for the smallest input with [different first errors](../../../compiler/program.test.dx) and check both predictions with separate builds.
For a self-contained dependency graph, give the worker the edge order and propagation rule with file access and tools disabled.
Ask for the first result that changes if propagation stops after one edge.
Replay the existing tests and the [new case](../../../tests/wasm/calls/callback.dx) on the original implementation and a copy that stops early.
Keep short tests that combine mutations and nested ranges local.
For a proposed sequence of mutations, check each call’s return type and trace the expected state after each write.
For range writes, vary the destination offset independently and check untouched bytes on both sides.

When reviewing a change to [two files](../../../compiler/update.test.dx), include the case where one disappears.
Fail the second operation after the first succeeds, compare both original files and retry the same update without the fault.
Check the [real command](../../../tests/commands/git-update.sh) alongside the simulated failures.
Write a short regression locally when the failing case is known and a neighboring test already gives the pattern.
For a tools-off property test, keep the nested generators in a checked local test and request only the predicate for one generated case.
Run the named test on the implementation and on a copy with one guard removed.
When assigning a test for an absent option, show the constructor pattern `(None)` because bare `None` binds a name.
Change only that field to a present value in a disposable fixture and require the test to fail.

When assigning a [process cleanup test](../../../tests/pipeline-deadline.sh), tell the worker which descriptors and signal dispositions survive the launch.
Ask for an observable sign of a surviving child and a bounded way to stop it even if cleanup fails.
Disable cleanup for one stage in a disposable build and verify that the test detects that specific survivor.

For a longer assignment, identify the relevant example and check how many calls the worker spends finding it.
Reserve a call for a checked proposal and count a returned answer without the requested edit as unaccepted.
For a read-only review, ask for a specific counterexample and verify it against the real code and a deliberately incorrect alternative.
For a cache review, include how each mode derives its effective directory grant and entry path.
Alternate modes with distinct visible results and compare each reply with an independent fresh run before accepting a reported collision.
When a shortcut discards candidates, give Sol the exact rule and what counts as a distinct solution.
Ask for a proof or counterexample in one request without tools.
Check the surviving choices against an independent exhaustive reference on small inputs and include ties at the cutoff.
Use a private checkout and cache for each writer and share verified compiler artifacts read-only.
Run negative controls in a separate copy while a worker still owns its checkout, even after it reports a file ready for review.
Use the [test migration checklist](references/test-migrations.md) for checkout isolation, command traces, resident sessions and Node removal.
Have workers return their changes, verification results and unresolved assumptions to the primary agent.

## Review and integrate

Review each change against the original behavior and correct omissions before integration.

For generated test matrices, trace assertion calls by kind in the original runner before assigning a port.
When batching requests, compare successful and failing calls in one ordered trace.
Check side effects separately from return values, including memory that must remain untouched.

When changing how a lazy iterator holds callbacks, compare `./dx effects` for a local function and a host import before timing the change.
Moving a captured input into mutable state can leave a call unresolved even when the iterator returns the same values.
Run `verify/effect.sh --model nestedPulls --mutate` for the [nested pull checks](../../../verify/traversals.md#lazy-and-saved-iterator-pulls).

Check the original cases separately from new coverage and use a negative control to show the checks detect a regression.
When a regression test should return false on an earlier implementation, run the unchanged test with the same [test session](../dx/references/commands/tests.md#test-sessions) tools on both revisions.
Send `results` and require `false` on the intended label and `pass` after the fix.
A trap can produce the same exit status and failure count.

Review each new library suite with `./dx test FILE.test.dx` before integration.
When checking a package, compare the public modules in its [declaration](../dx/references/commands/dependencies.md) with the imports reached by its tests.
A passing suite can omit a public module, while standalone tools can legitimately fall outside both sets.
When replaying a package suite as a pinned consumer, qualify every public sibling import and preserve its alias.
Compare the selected names and results with the original suite.
Check `dx fetch --locked` with Git available, then [restore offline](../../../docs/spec/dependencies.md#exporting-reviewed-snapshots) in a separate project using `--locked --from` with Git blocked.
Compare both locks with the original.

Run the [affected groups and integration checks](../../../AGENTS.md) in the primary checkout.
Read the selection from `tests/commands.sh --list --changed` before scheduling the run.
For changes under `plugins/vscode`, run the [editor checks](../../../plugins/vscode/README.md#build-from-source) separately even if the CLI and Wasm selections are empty.
Verify host behavior with the packaged VSIX in both the desktop and web extension hosts.
If a shared input selects the full suite, name the groups for the affected behavior during iteration and keep the full run for integration.

## Sample quality

Occasionally pick a completed task at random from a batch of comparable tasks, before looking at which ones needed fixes.
Give an independent `gpt-6.3-astra` reviewer at `medium` effort the same inputs and acceptance criteria without revealing the worker's conclusions.
For a large implementation, sample one self-contained behavior.
Compare both answers against the same evidence, including missing cases, incorrect assumptions, rework and verification time.
Record the revision, host, sampled behavior, full model identifiers, reasoning efforts and verified discrepancies in `.local`.
Track accepted results, retries, requests, tool calls and the primary agent’s review and correction effort.
Before removing thin jobs, [record the timing samples](references/thin.md#measure-a-handoff) and count failed checks separately.
Record how many replies supplied usage and leave missing costs unknown.
If a provider reports all requests together on the final answer, count that total once and record which requests it covers.
A matching result alone establishes no cost saving.

At the [retrospective](../../../AGENTS.md#periodic-retrospective), narrow a role when errors recur or checking costs outweigh the savings.
Before repeating a handoff, check whether a local test already answers the question.
Compare accepted findings and edits with the effort of assigning, verifying and correcting the work.
Expand a role after repeated verified successes.
Update this skill when a lesson transfers to other tasks and recheck the affected advice when model versions change.
