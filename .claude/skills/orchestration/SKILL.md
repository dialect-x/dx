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
| Find references or inventory straightforward cases | `gpt-6-luna` | `medium` | Search tracked files and verify counts and indices mechanically. |
| Port a bounded fixture with a known baseline | `gpt-6.2-sol` | `medium` | Compare old and new outputs and run a negative control. |
| Audit a bounded test migration against the original | `gpt-6.2-sol` | `medium` | Replay the old and new sequences and verify reported gaps independently. |
| Port interacting fixtures with traps and shared state | `gpt-6.2-sol` | `high` | Check every observable effect, trap and byte comparison. |
| Independently review a sample or resolve ambiguous semantics | `gpt-6.3-astra` | `medium` | Check conclusions against source and executable evidence. |

Treat these as starting points for the tasks shown.
If a model is unavailable, use the primary agent or another permitted worker with the same checks.

## Bound the handoff

Give each worker the relevant revision, input paths, exact output boundary, acceptance checks and exclusions.
Provide only the context needed for that assignment.
Use a private checkout and cache for each writer and share verified compiler artifacts read-only.
Before running Git in a [disposable repository](../../../tests/script-runner.sh), clear inherited repository variables listed by `git rev-parse --local-env-vars`.
Verify isolation with a temporary `GIT_INDEX_FILE` and compare its bytes before and after the fixture runs.
For Node-free resident builds on Linux amd64, copy the matching `lib/build-host` executable into the private checkout as a regular file.
The launcher skips symlinks on this path, so run a command companion with Node blocked to verify the setup.
For Node-free groups that invoke `./dx test` on Linux amd64, run `tools/test-host.sh` in the private checkout to build the test host and its Wasm helpers.
Check a named test with Node blocked because an absent `lib/test-output.wasm` can trigger the JavaScript fallback.
Have workers return their changes, verification results and unresolved assumptions to the primary agent.

Review each change against the original behavior and correct omissions before integration.
For command test migrations, capture each invocation’s arguments, input bytes, exit status, stdout and stderr before removing the old runner.
Compare the number and order of invocations as well as their contents.
For [affected test selection](../../../docs/spec/compiler-tests.md), commit the candidate runner in a disposable checkout before replaying a real change.
Compare the exact group list and run it because editing the runner itself triggers full coverage.
For [position queries](../../../tests/fixtures/local-definitions.dx), compare the requested line and column even when answers agree.
Two uses of the same type can resolve to the same declaration.
For [resident checkers](../../../tests/commands/local-definitions.sh), preserve file paths, edit order, process reuse and whether the client waits for each reply.
Trace the process ID and input bytes at each request to verify that a fresh process cannot hide stale state.
For [callback traces](../../../tests/commands/callback-results.sh), check host calls after each invocation, including calls that discard a callback.
Move an expected event across an invocation boundary and confirm the check fails even though the combined trace stays the same.
For [line ending tests](../../../tests/commands/comment-examples.sh), capture fixture bytes before each invocation because text readers can silently normalize CRLF and CR to LF.
When deleting migrated tests by script, require a unique start and end in the same function before writing.
Review the size and boundaries of every deletion and run the remaining suite as well as the replacement.
Check the original cases separately from any added coverage so a new case cannot mask an omission.
Match the original stream types because seekable files can hide bugs in pipe handling.
When checking child failures, distinguish signal termination from an ordinary exit with the same shell status.
The [mapped run fixture](../../../tests/commands/run-map.sh) exercises both pipes and legitimate high exit codes.
For editing commands, compare file bytes after each preview, rejection and write.
For closed pipes, make the reader exit before the writer starts and check status and stderr with a [shared fixture](../../../tests/commands/edit-fixture.sh).
When rejection must preserve stdin, let the command and a subsequent byte comparison inherit the same open file descriptor.
Check that consuming a byte before the comparison makes the test fail.
For Node removal, run the original command cases with a failing `node` first on `PATH` inside the test driver.
Record which launcher calls still invoke it after installing matching native helpers and check those cases again after migration.
When replacing a reference library, check the generated inputs too, since a different encoder can change the cases under test.
When comparing builds of [rewritten fixtures](../../../tests/commands/callback-parameters.sh), check that the intended rewrite occurred before comparing the bytes.
Disable one rewrite and verify that the test rejects the unchanged input.
Probe differences in what the decoders accept, such as whether an escaped slash in a source URL can become a path separator.
Deliberately perturb one result to confirm the new check detects the error.
For example, add a byte to the output of a rejected command and check that the comparison fails even when its exit status and diagnostic match.
Run the [affected groups and integration checks](../../../AGENTS.md) in the primary checkout.

## Sample quality

Occasionally pick a completed task at random from a batch of comparable tasks, before looking at which ones needed fixes.
Give an independent `gpt-6.3-astra` reviewer at `medium` effort the same inputs and acceptance criteria without revealing the worker's conclusions.
For a large implementation, sample one self-contained behavior.
Compare both answers against the same evidence, including missing cases, incorrect assumptions, rework and verification time.
Include actual usage when available and keep exploratory comparisons in `.local`.

At the [retrospective](../../../AGENTS.md#periodic-retrospective), narrow a role when errors recur or checking costs outweigh the savings.
Expand it after repeated verified successes.
Update this skill when a lesson transfers to other tasks and recheck the affected advice when model versions change.
